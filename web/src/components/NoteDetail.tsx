import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errMsg } from '../lib/api';
import { FEATURES } from '../lib/features';
import { useGarage } from '../lib/garage';
import { laborOf, RISK_LABEL, STOCK_LABEL, useLegalRules } from '../lib/legal';
import { categoryLabel, clock, money, moneyShort, nextStatus, NOTE_STATUS_LABEL, PART_STATUS_LABEL, statusOf } from '../lib/format';
import { isOverdue, stockLine } from '../lib/parts';
import { downscaleImage, forgetPhoto } from '../lib/photos';
import type { Note, Part, PartStatus, Photo } from '../lib/types';
import {
  IconBack, IconCamera, IconCheck, IconCopy, IconDownload, IconEdit, IconExternal, IconMore, IconPlus, IconShop, IconTrash,
} from './Icons';
import { LegalCard, PartBadges, StockCard } from './Legal';
import { PartEditor } from './PartEditor';
import { useToast } from './Toast';
import { AuthImage, ConfirmDialog, ErrorBox, Menu, ProgressBar, Spinner, StatusChip, useIsDesktop } from './ui';

type SaveState =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: Date }
  | { kind: 'failed'; message: string };

type Filter = 'all' | PartStatus;
/** v1.7: Hàng đang về and Đã bán get their own chips (with counts); chips of empty statuses are hidden. */
const FILTERS: [Filter, string][] = [
  ['all', 'Tất cả'], ['ordered', 'Hàng đang về'], ['installed', 'Đã lắp'], ['bought', 'Đã mua'], ['planned', 'Dự định'], ['sold', 'Đã bán'],
];
const lineCost = (p: Part) => p.price * p.quantity + (p.laborCost ?? 0);
const UNDO_MS = 4500;

function safeHref(link: string | null): string | null {
  if (!link) return null;
  return /^https?:\/\//i.test(link) ? link : `https://${link}`;
}

function exportCsv(note: Note, parts: Part[]) {
  const esc = (v: string | number | null) => {
    let s = v == null ? '' : String(v);
    // Neutralise spreadsheet formula injection (=, +, -, @, tab, CR) in user text.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [
    ['Hạng mục', 'Món đồ', 'Số lượng', 'Đơn giá', 'Thành tiền', 'Tiền công', 'Shop', 'Link', 'Trạng thái',
      'Ngày dự kiến về', 'Giá bán lại', 'Ngày bán', 'Hết bảo hành', 'Đồ zin', 'Tình trạng đồ zin', 'Rủi ro pháp lý', 'Ghi chú'],
    ...parts.map((p) => [
      categoryLabel(p.category), p.name, p.quantity, p.price, p.price * p.quantity, laborOf(p), p.shop, p.link, PART_STATUS_LABEL[statusOf(p.status)],
      p.status === 'ordered' ? p.expectedAt ?? null : null,
      p.status === 'sold' ? p.soldPrice ?? null : null,
      p.status === 'sold' ? p.soldAt ?? null : null,
      p.warrantyUntil ?? null,
      // v1.7: "Pô zin · thay bằng Pô Akrapovic" — the stock part's own name, not the new part's
      p.stockPart ? stockLine(p) : null,
      p.stockPart ? STOCK_LABEL[p.stockPart] + (p.stockNote ? ` (${p.stockNote})` : '') : null,
      p.status === 'sold' ? null : p.legalRisk ? RISK_LABEL[p.legalRisk] : null,
      p.note,
    ]),
  ];
  const csv = '\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  const slug = note.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
  a.href = url;
  a.download = `${slug || 'ghi-chu'}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function NoteDetail({
  noteId, embedded, onDeleted, onDuplicated,
}: {
  noteId: string;
  embedded?: boolean;
  onDeleted?: () => void;
  onDuplicated?: (id: string) => void;
}) {
  const isDesktop = useIsDesktop();
  const toast = useToast();
  const navigate = useNavigate();
  const { bumpNotes, reloadBikes, bikes } = useGarage();

  const [note, setNote] = useState<Note | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const [params] = useSearchParams();
  // "?loc=ordered|sold" (from the Notes list chips) opens the note already filtered.
  const [filter, setFilter] = useState<Filter>(() => {
    const l = params.get('loc');
    return FILTERS.some(([k]) => k === l) ? (l as Filter) : 'all';
  });
  const [view, setView] = useState<'before' | 'after'>('before');
  const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<{ open: boolean; part: Part | null }>({ open: false, part: null });
  const [quick, setQuick] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [shops, setShops] = useState<string[]>([]);
  const [uploading, setUploading] = useState<'before' | 'after' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  // v1.8: title shows as text + pencil; tap either to rename inline (Enter/blur save, Esc cancels).
  const [editingTitle, setEditingTitle] = useState(false);
  const titleBefore = useRef('');
  const titleRef = useRef<HTMLInputElement>(null);
  // Guards against a second end (Enter/✓ then blur while the input unmounts) → no double save.
  const titleEditing = useRef(false);

  const latest = useRef({ title: '', body: '' });
  const dirty = useRef(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const loadedOnce = useRef(false);
  const pendingRef = useRef<Set<string>>(new Set());
  const alive = useRef(true);

  const applyNote = useCallback((n: Note) => {
    setNote(n);
    setLoadError(null);
    if (!dirty.current) {
      setTitle(n.title);
      setBody(n.body);
      latest.current = { title: n.title, body: n.body };
    }
    if (!loadedOnce.current) {
      loadedOnce.current = true;
      const hasBefore = n.photos.some((p) => p.kind === 'before');
      const hasAfter = n.photos.some((p) => p.kind === 'after');
      setView(!hasBefore && hasAfter ? 'after' : 'before');
      setSave({ kind: 'saved', at: new Date(n.updatedAt) });
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const n = await api.note(noteId);
      if (alive.current) applyNote(n);
    } catch (e) {
      if (alive.current && !loadedOnce.current) setLoadError(errMsg(e));
    }
  }, [noteId, applyNote]);

  const loadShops = useCallback(() => {
    api.shops().then((s) => alive.current && setShops(s)).catch(() => undefined);
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();
    loadShops();
    return () => {
      alive.current = false;
    };
  }, [refresh, loadShops]);

  // ---------- autosave ----------
  const saveNow = useCallback(async () => {
    const { title: t, body: b } = latest.current;
    setSave({ kind: 'saving' });
    try {
      const patch: { title?: string; body: string } = { body: b };
      if (t.trim()) patch.title = t.trim();
      const n = await api.updateNote(noteId, patch);
      if (latest.current.title === t && latest.current.body === b) dirty.current = false;
      if (!alive.current) return;
      setNote(n);
      setSave({ kind: 'saved', at: new Date() });
      bumpNotes();
    } catch (e) {
      if (alive.current) setSave({ kind: 'failed', message: errMsg(e) });
    }
  }, [noteId, bumpNotes]);

  const scheduleSave = useCallback(() => {
    dirty.current = true;
    setSave({ kind: 'pending' });
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(saveNow, 800);
  }, [saveNow]);

  // Flush pending edits when leaving the note / page.
  useEffect(() => {
    const flush = () => {
      if (!dirty.current) return;
      window.clearTimeout(saveTimer.current);
      const { title: t, body: b } = latest.current;
      const patch: { title?: string; body: string } = { body: b };
      if (t.trim()) patch.title = t.trim();
      dirty.current = false;
      // keepalive so the request survives tab close / navigation away.
      api.updateNote(noteId, patch, true).then(() => bumpNotes()).catch(() => undefined);
    };
    // Tab hidden / app switched on mobile: save right away (updates the indicator too).
    const onVis = () => {
      if (document.visibilityState !== 'hidden' || !dirty.current) return;
      window.clearTimeout(saveTimer.current);
      saveNow();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
      flush();
    };
  }, [noteId, bumpNotes, saveNow]);

  const onTitle = (v: string) => {
    setTitle(v);
    latest.current.title = v;
    scheduleSave();
  };
  const startTitleEdit = () => {
    titleBefore.current = latest.current.title;
    titleEditing.current = true;
    setEditingTitle(true);
  };
  useEffect(() => {
    if (!editingTitle) return;
    const el = titleRef.current;
    el?.focus();
    el?.select();
  }, [editingTitle]);
  /** Ends inline editing; `cancel` restores the title from before the edit. Saves right away (autosave kept). */
  const endTitleEdit = (cancel: boolean) => {
    if (!titleEditing.current) return;
    titleEditing.current = false;
    if (cancel || !latest.current.title.trim()) {
      if (latest.current.title !== titleBefore.current) onTitle(titleBefore.current);
    }
    setEditingTitle(false);
    if (dirty.current) {
      window.clearTimeout(saveTimer.current);
      void saveNow();
    }
  };
  const onBody = (v: string) => {
    setBody(v);
    latest.current.body = v;
    scheduleSave();
  };

  // ---------- parts ----------
  const afterPartChange = useCallback(() => {
    refresh();
    bumpNotes();
  }, [refresh, bumpNotes]);

  const cycle = async (p: Part) => {
    const next = nextStatus(statusOf(p.status));
    // "Đã bán" needs a price/date: the chip opens the editor instead of cycling.
    if (!next) return setEditor({ open: true, part: p });
    setNote((n) => (n ? { ...n, parts: n.parts.map((x) => (x.id === p.id ? { ...x, status: next } : x)) } : n));
    try {
      await api.setPartStatus(p.id, next);
    } catch (e) {
      toast(errMsg(e));
    }
    afterPartChange();
  };

  const deletePart = (p: Part) => {
    if (pendingRef.current.has(p.id)) return;
    pendingRef.current.add(p.id);
    setPendingDeletes(new Set(pendingRef.current));
    setEditor({ open: false, part: null });
    toast(`Đã xoá: ${p.name}`, {
      actionLabel: 'Hoàn tác',
      duration: UNDO_MS,
      onAction: () => {
        pendingRef.current.delete(p.id);
        setPendingDeletes(new Set(pendingRef.current));
      },
    });
    window.setTimeout(async () => {
      if (!pendingRef.current.has(p.id)) return;
      try {
        await api.deletePart(p.id);
      } catch (e) {
        toast(errMsg(e));
      }
      pendingRef.current.delete(p.id);
      if (alive.current) setPendingDeletes(new Set(pendingRef.current));
      afterPartChange();
    }, UNDO_MS);
  };

  const submitQuick = async (e: FormEvent) => {
    e.preventDefault();
    const t = quick.trim();
    if (!t || quickBusy) return;
    setQuickBusy(true);
    try {
      const p = await api.quickAdd(noteId, t);
      setQuick('');
      toast(`Đã thêm: ${p.name}`);
      afterPartChange();
      loadShops();
    } catch (err) {
      toast(errMsg(err));
    } finally {
      setQuickBusy(false);
    }
  };

  // ---------- photos ----------
  const photoOf = (kind: 'before' | 'after') => note?.photos.find((p) => p.kind === kind) ?? null;
  const photosOfPart = (partId: string): Photo[] => {
    const own = note?.parts.find((p) => p.id === partId)?.photos;
    const list = [...(own ?? []), ...(note?.photos.filter((p) => p.partId === partId) ?? [])];
    const seen = new Set<string>();
    return list.filter((p) => !seen.has(p.id) && !!seen.add(p.id));
  };
  const partPhoto = (partId: string): Photo | null => {
    const list = photosOfPart(partId).filter((p) => p.kind === 'part');
    return list.length ? list[list.length - 1] : null;
  };
  const receiptsOf = (partId: string): Photo[] => photosOfPart(partId).filter((p) => p.kind === 'receipt');

  const upload = async (kind: 'before' | 'after', file: File) => {
    setUploading(kind);
    try {
      const blob = await downscaleImage(file);
      const old = photoOf(kind);
      await api.uploadPhoto(blob, kind, { noteId });
      if (old) forgetPhoto(old.id);
      await refresh();
      bumpNotes();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setUploading(null);
    }
  };

  const removePhoto = async (photo: Photo) => {
    try {
      await api.deletePhoto(photo.id);
      forgetPhoto(photo.id);
      await refresh();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  // ---------- note actions ----------
  const duplicate = async () => {
    setBusyAction(true);
    try {
      const n = await api.duplicateNote(noteId);
      bumpNotes();
      reloadBikes();
      toast('Đã nhân bản ghi chú');
      if (onDuplicated) onDuplicated(n.id);
      else navigate(`/ghi-chu/${n.id}`);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusyAction(false);
    }
  };

  const doDelete = async () => {
    setBusyAction(true);
    try {
      dirty.current = false;
      window.clearTimeout(saveTimer.current);
      await api.deleteNote(noteId);
      setConfirmDelete(false);
      bumpNotes();
      reloadBikes();
      toast('Đã xoá ghi chú');
      if (onDeleted) onDeleted();
      else navigate('/', { replace: true });
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusyAction(false);
    }
  };

  const allParts = useMemo(() => (note?.parts ?? []).filter((p) => !pendingDeletes.has(p.id)), [note, pendingDeletes]);
  const parts = filter === 'all' ? allParts : allParts.filter((p) => statusOf(p.status) === filter);
  const counts = useMemo(() => {
    const c: Record<PartStatus, number> = { planned: 0, ordered: 0, bought: 0, installed: 0, sold: 0 };
    for (const p of allParts) c[statusOf(p.status)]++;
    return c;
  }, [allParts]);
  const overdueCount = allParts.filter((p) => isOverdue(p)).length;
  const legalSummary = useMemo(() => {
    if (note?.legal) return note.legal;
    const ps = (note?.parts ?? []).filter((p) => p.status !== 'sold');
    return { highCount: ps.filter((p) => p.legalRisk === 'high').length, lowCount: ps.filter((p) => p.legalRisk === 'low').length, maxFine: 0 };
  }, [note]);
  const hasLegal = legalSummary.highCount + legalSummary.lowCount > 0;
  const legalRules = useLegalRules(hasLegal);

  if (loadError) {
    return (
      <div className={embedded ? 'pane-pad' : 'page'}>
        {!embedded && <BackLink />}
        <ErrorBox message={loadError} onRetry={refresh} />
      </div>
    );
  }
  if (!note) {
    return (
      <div className={embedded ? 'pane-pad' : 'page'}>
        <Spinner />
      </div>
    );
  }

  const saveLine = (
    <SaveIndicator state={save} onRetry={saveNow} />
  );

  const deleteItem = { label: 'Xoá ghi chú', onClick: () => setConfirmDelete(true), danger: true, icon: <IconTrash size={18} /> };
  const menuItems = [
    ...(FEATURES.duplicateNote ? [{ label: 'Nhân bản gói', onClick: duplicate, icon: <IconCopy size={18} /> }] : []),
    { label: 'Xuất danh sách (CSV)', onClick: () => exportCsv(note, allParts), icon: <IconDownload size={18} /> },
    deleteItem,
  ];
  const laborTotal = note.laborTotal ?? note.parts.reduce((a, p) => a + laborOf(p), 0);
  const openPart = (p: Part) => setEditor({ open: true, part: p });

  const editorSubtitle = `${title || note.title} · ${note.bikeName}`;
  const titleInput = editingTitle ? (
    <div className="title-row editing">
      <input
        ref={titleRef}
        className="title-input"
        value={title}
        onChange={(e) => onTitle(e.target.value)}
        onBlur={() => endTitleEdit(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            endTitleEdit(false);
          } else if (e.key === 'Escape') {
            // Esc lưu giống Enter (theo yêu cầu người dùng)
            e.preventDefault();
            e.stopPropagation();
            endTitleEdit(false);
          }
        }}
        aria-label="Tên ghi chú"
        placeholder="TÊN GHI CHÚ"
        maxLength={120}
        enterKeyHint="done"
      />
      <button
        type="button"
        className="icon-btn title-edit on"
        aria-label="Lưu tên ghi chú"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => endTitleEdit(false)}
      >
        <IconCheck size={20} />
      </button>
    </div>
  ) : (
    <div className="title-row">
      <h1 className="title-text" onClick={startTitleEdit} title="Bấm để đổi tên">
        {title || note.title || 'Ghi chú'}
      </h1>
      <button type="button" className="icon-btn title-edit" aria-label="Đổi tên ghi chú" onClick={startTitleEdit}>
        <IconEdit size={18} />
      </button>
    </div>
  );
  const bodyBox = (
    <section className="card note-body">
      <label className="eyebrow muted" htmlFor={`body-${noteId}`}>GHI CHÚ</label>
      <textarea
        id={`body-${noteId}`}
        value={body}
        onChange={(e) => onBody(e.target.value)}
        rows={isDesktop ? 3 : 4}
        placeholder="Ý tưởng, dáng xe muốn độ, việc cần hỏi shop…"
        maxLength={20000}
        className="autogrow"
        style={{ height: 'auto' }}
        ref={(el) => {
          if (el) {
            el.style.height = 'auto';
            el.style.height = el.scrollHeight + 'px';
          }
        }}
      />
    </section>
  );

  // v1.7 totals (fallbacks keep an older server working): Đã chi includes ordered/sold; thu lại = giá bán lại.
  const orderedCount = note.orderedCount ?? counts.ordered;
  const soldCount = note.soldCount ?? counts.sold;
  const orderedTotal = note.orderedTotal ?? note.parts.filter((p) => p.status === 'ordered').reduce((a, p) => a + lineCost(p), 0);
  const soldTotal = note.soldTotal ?? note.parts.filter((p) => p.status === 'sold').reduce((a, p) => a + lineCost(p), 0);
  const recovered = note.recovered ?? note.parts.filter((p) => p.status === 'sold').reduce((a, p) => a + (p.soldPrice ?? 0), 0);
  const netSpent = note.netSpent ?? note.spent - recovered;
  const amt = (v: number) => (isDesktop ? money(v) : moneyShort(v));
  const cost = (
    <section className={`card cost${isDesktop ? ' cost-desktop' : ''}`} aria-label="Tổng chi phí">
      <div className="cost-top">
        <div>
          <div className="muted small">{isDesktop ? 'Tổng chi phí' : 'Tổng chi phí gói'}</div>
          <div className="mono cost-total">{money(note.total)}</div>
          {laborTotal > 0 && <div className="muted xsmall-plus cost-labor">gồm tiền công <span className="mono">{money(laborTotal)}</span></div>}
        </div>
        <div className="right">
          <div className="muted small">Đã chi</div>
          <div className="mono cost-spent">{money(note.spent)}</div>
        </div>
      </div>
      <ProgressBar installed={note.installedTotal} bought={note.boughtTotal} ordered={orderedTotal} total={note.total - soldTotal} thick />
      <div className={`grid-3 cost-breakdown${orderedCount || soldCount ? ' five' : ''}`}>
        <div><div className="c-installed strong">{note.installedCount} đã lắp</div><div className="muted mono xsmall-plus">{amt(note.installedTotal)}</div></div>
        <div><div className="c-bought strong">{note.boughtCount} đã mua</div><div className="muted mono xsmall-plus">{amt(note.boughtTotal)}</div></div>
        {orderedCount > 0 && (
          <div><div className="c-ordered strong">{orderedCount} đang về</div><div className="muted mono xsmall-plus">{amt(orderedTotal)}</div></div>
        )}
        <div><div className="strong">{note.plannedCount} dự định</div><div className="muted mono xsmall-plus">{amt(note.plannedTotal)}</div></div>
        {soldCount > 0 && (
          <div><div className="c-sold strong">{soldCount} đã bán</div><div className="muted mono xsmall-plus">{amt(soldTotal)}</div></div>
        )}
      </div>
      {(soldCount > 0 || recovered > 0) && (
        <div className="cost-net" aria-label="Chi phí sau khi bán lại">
          <div><div className="muted">Đã chi</div><div className="mono">{amt(note.spent)}</div></div>
          <div><div className="muted">Thu lại</div><div className="mono c-sold">−{amt(recovered)}</div></div>
          <div><div className="muted">Thực chi</div><div className="mono net">{amt(netSpent)}</div></div>
        </div>
      )}
    </section>
  );

  const visibleFilters = FILTERS.filter(([k]) => k === 'all' || k === filter || counts[k] > 0);
  const filters = (
    <div className="chips filter-chips" role="group" aria-label="Lọc theo trạng thái">
      {visibleFilters.map(([k, l]) => (
        <button key={k} type="button" className={`chip${filter === k ? ' on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
          {k !== 'all' && <i className={`dot d-${k}`} aria-hidden="true" />}
          {l}
          <span className="chip-count">{k === 'all' ? allParts.length : counts[k]}</span>
        </button>
      ))}
    </div>
  );

  /** One line under the chips for the current filter, e.g. "2 món · giá mua 9.000.000đ · thu lại 5.000.000đ". */
  const filterSummary = filter !== 'all' && parts.length > 0 && (
    <p className="muted small filter-sum">
      {parts.length} món · {filter === 'sold' ? 'giá mua' : 'tổng'} <span className="mono">{money(parts.reduce((a, p) => a + lineCost(p), 0))}</span>
      {filter === 'sold' && (
        <> · thu lại <span className="mono c-sold">{money(parts.reduce((a, p) => a + (p.soldPrice ?? 0), 0))}</span></>
      )}
      {filter === 'ordered' && overdueCount > 0 && <> · <span className="c-warn">{overdueCount} món trễ hẹn</span></>}
    </p>
  );

  const quickAdd = (
    <form className="quick-add" onSubmit={submitQuick}>
      <IconPlus size={18} className="c-accent" />
      <label className="sr-only" htmlFor={`quick-${noteId}`}>Thêm nhanh món đồ</label>
      <input
        id={`quick-${noteId}`}
        type="text"
        value={quick}
        onChange={(e) => setQuick(e.target.value)}
        placeholder="Gõ nhanh: Gương gù 350k shop ABC"
        maxLength={500}
        enterKeyHint="done"
        disabled={quickBusy}
      />
      {quick.trim() && (
        <button type="submit" className="btn btn-primary btn-sm" disabled={quickBusy}>
          {quickBusy ? '…' : 'Thêm'}
        </button>
      )}
    </form>
  );

  const emptyParts = allParts.length === 0
    ? <div className="empty-box">Chưa có món nào. Gõ nhanh bên dưới hoặc bấm “+ Thêm món”.</div>
    : parts.length === 0
      ? <div className="empty-box">Không có món nào ở trạng thái này.</div>
      : null;

  const infoCards = (hasLegal || allParts.some((p) => p.stockPart)) && (
    <div className={`info-cards${hasLegal && allParts.some((p) => p.stockPart) ? ' two' : ''}`}>
      {hasLegal && <LegalCard parts={allParts} summary={legalSummary} rules={legalRules} onOpenPart={openPart} />}
      <StockCard parts={allParts} onOpenPart={openPart} />
    </div>
  );

  const priceCell = (p: Part) => (
    <>
      {p.price > 0 ? money(p.price * p.quantity) : <span className="muted small">Chưa có giá</span>}
      {laborOf(p) > 0 && <div className="labor-line">+ công {money(laborOf(p))}</div>}
    </>
  );

  const editorEl = (
    <PartEditor
      open={editor.open}
      part={editor.part}
      onClose={() => setEditor({ open: false, part: null })}
      noteId={noteId}
      subtitle={editorSubtitle}
      shops={shops}
      existingPhoto={editor.part ? partPhoto(editor.part.id) : null}
      receipts={editor.part ? receiptsOf(editor.part.id) : []}
      onSaved={() => {
        afterPartChange();
        loadShops();
      }}
      onDelete={deletePart}
    />
  );

  const confirmEl = (
    <ConfirmDialog
      open={confirmDelete}
      title={`Xoá “${title || note.title}”?`}
      message="Toàn bộ món đồ và ảnh trong ghi chú này sẽ bị xoá vĩnh viễn, không khôi phục được."
      confirmLabel="Xoá ghi chú"
      danger
      busy={busyAction}
      onConfirm={doDelete}
      onCancel={() => setConfirmDelete(false)}
    />
  );

  // ================= DESKTOP =================
  // v1.8: the note's bike has been sold — notes stay readable/editable, just a subtle hint.
  const bikeSold = !!bikes?.some((b) => b.id === note.bikeId && b.status === 'sold');
  const soldTag = bikeSold ? <span className="bike-sold-tag" title="Ghi chú vẫn được giữ và sửa bình thường">Xe đã bán</span> : null;

  if (isDesktop) {
    return (
      <div className={embedded ? 'pane-pad note-desktop' : 'page page-wide note-desktop'}>
        {!embedded && <BackLink />}
        <header className="nd-head">
          <div className="min0 grow">
            <div className="eyebrow c-primary">
              {note.bikeName.toUpperCase()} {soldTag} <span className="muted plain">· {saveLine}</span>
            </div>
            {titleInput}
          </div>
          <div className="row gap-s wrap">
            <span className={`chip-note n-${note.status} self-center`}>{NOTE_STATUS_LABEL[note.status]}</span>
            {FEATURES.duplicateNote && (
              <button type="button" className="btn btn-secondary" onClick={duplicate} disabled={busyAction}>Nhân bản gói</button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => exportCsv(note, allParts)}>Xuất danh sách</button>
            <Menu label="Thêm thao tác" icon={<IconMore />} buttonClass="icon-btn bordered" items={[deleteItem]} />
            <button type="button" className="btn btn-primary" onClick={() => setEditor({ open: true, part: null })}>+ THÊM MÓN ĐỒ</button>
          </div>
        </header>

        <div className="nd-top">
          <div className="grid-2 nd-photos">
            {(['before', 'after'] as const).map((k) => (
              <PhotoSlot key={k} kind={k} photo={photoOf(k)} uploading={uploading === k} onUpload={(f) => upload(k, f)} onDelete={removePhoto} />
            ))}
          </div>
          {cost}
        </div>

        {bodyBox}

        <section className="stack gap-m">
          <div className="row between align-center wrap gap-s">
            <h2 className="h2">MÓN ĐỒ ({parts.length})</h2>
            {filters}
          </div>
          {filterSummary}
          {emptyParts}
          {parts.length > 0 && (
            <div className="table-wrap">
              <table className="parts-table">
                <thead>
                  <tr>
                    <th scope="col" className="col-cat" style={{ width: '15%' }}>HẠNG MỤC</th>
                    <th scope="col" className="col-name" style={{ width: '30%' }}>MÓN ĐỒ</th>
                    <th scope="col" style={{ width: '21%' }}>SHOP / LINK</th>
                    <th scope="col" className="num" style={{ width: '15%' }}>GIÁ</th>
                    <th scope="col" style={{ width: '11%' }}>TRẠNG THÁI</th>
                    <th scope="col" style={{ width: '8%' }}><span className="sr-only">Thao tác</span></th>
                  </tr>
                </thead>
                <tbody>
                  {parts.map((p) => {
                    const href = safeHref(p.link);
                    return (
                      <tr key={p.id} className={p.status === 'sold' ? 'is-sold' : undefined}>
                        <td className="muted col-cat">{categoryLabel(p.category)}</td>
                        <th scope="row">
                          <span className="cat-inline part-cat">{categoryLabel(p.category).toUpperCase()}</span>
                          <button type="button" className="cell-btn" onClick={() => setEditor({ open: true, part: p })}>
                            {p.name}
                            {p.quantity > 1 && <span className="muted mono xsmall"> ×{p.quantity}</span>}
                          </button>
                          {p.note && <div className="muted xsmall ellipsis-2">{p.note}</div>}
                          <PartBadges part={p} />
                        </th>
                        <td>
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer" className="link">
                              {p.shop || 'Link mua'}{'\u00a0↗'}
                            </a>
                          ) : (
                            <span className={p.shop ? '' : 'muted'}>{p.shop || '—'}</span>
                          )}
                        </td>
                        <td className="num mono">{priceCell(p)}</td>
                        <td><StatusChip status={p.status} onClick={() => cycle(p)} warn={isOverdue(p)} hint={p.status === 'sold' ? 'Bấm để sửa' : undefined} /></td>
                        <td className="actions">
                          <button type="button" className="icon-btn ghost" aria-label={`Sửa ${p.name}`} onClick={() => setEditor({ open: true, part: p })}>
                            <IconEdit size={18} />
                          </button>
                          <button type="button" className="icon-btn ghost" aria-label={`Xoá ${p.name}`} onClick={() => deletePart(p)}>
                            <IconTrash size={18} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {quickAdd}
        </section>
        {infoCards}
        {editorEl}
        {confirmEl}
      </div>
    );
  }

  // ================= MOBILE =================
  const current = photoOf(view);
  return (
    <div className="page note-mobile">
      <header className="row between align-center">
        {embedded ? <span /> : <BackLink iconOnly />}
        <div className="row gap-s">
          {FEATURES.duplicateNote && (
            <button type="button" className="icon-btn" aria-label="Nhân bản gói" onClick={duplicate} disabled={busyAction}>
              <IconCopy />
            </button>
          )}
          <Menu label="Thêm thao tác" icon={<IconMore />} items={menuItems} />
        </div>
      </header>

      <div>
        <div className="eyebrow c-primary">{note.bikeName.toUpperCase()} {soldTag}</div>
        {titleInput}
        <div className="save-line">{saveLine}</div>
      </div>

      {bodyBox}

      <section className="stack gap-s">
        <div className="segmented small" role="tablist" aria-label="Ảnh trước và sau">
          <button type="button" role="tab" aria-selected={view === 'before'} className={view === 'before' ? 'on' : ''} onClick={() => setView('before')}>Trước khi độ</button>
          <button type="button" role="tab" aria-selected={view === 'after'} className={view === 'after' ? 'on' : ''} onClick={() => setView('after')}>Sau khi độ</button>
        </div>
        <PhotoSlot kind={view} photo={current} uploading={uploading === view} onUpload={(f) => upload(view, f)} onDelete={removePhoto} />
      </section>

      {cost}

      <section className="stack gap-m">
        <div className="row between baseline">
          <h2 className="h2">MÓN ĐỒ ({parts.length})</h2>
          <button type="button" className="btn-link strong" onClick={() => setEditor({ open: true, part: null })}>+ Thêm món</button>
        </div>
        {filters}
        {filterSummary}
        {emptyParts}
        {parts.map((p) => {
          const href = safeHref(p.link);
          const ph = partPhoto(p.id);
          return (
            <div key={p.id} className={`part-card${p.status === 'sold' ? ' is-sold' : ''}`}>
              {ph && <AuthImage id={ph.id} alt="" className="part-thumb" />}
              <div className="part-info">
                <button type="button" className="part-main" onClick={() => setEditor({ open: true, part: p })} aria-label={`${p.name} — sửa món`}>
                  <span className="part-cat">{categoryLabel(p.category).toUpperCase()}</span>
                  <span className="part-name">
                    {p.name}
                    {p.quantity > 1 && <span className="muted mono xsmall"> ×{p.quantity}</span>}
                  </span>
                </button>
                {(p.shop || href) && (
                  <div className="part-shop">
                    <IconShop size={14} />
                    <span className="ellipsis">{p.shop || 'Link mua'}</span>
                    {href && (
                      <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Mở link mua ${p.name}`} className="part-link">
                        <IconExternal size={14} />
                      </a>
                    )}
                  </div>
                )}
                <PartBadges part={p} />
              </div>
              <div className="part-side">
                <div className="mono price">{priceCell(p)}</div>
                <StatusChip status={p.status} onClick={() => cycle(p)} warn={isOverdue(p)} hint={p.status === 'sold' ? 'Bấm để sửa' : undefined} />
              </div>
            </div>
          );
        })}
        {quickAdd}
      </section>
      {infoCards}
      {editorEl}
      {confirmEl}
    </div>
  );
}

function BackLink({ iconOnly }: { iconOnly?: boolean }) {
  const navigate = useNavigate();
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));
  if (iconOnly)
    return (
      <button type="button" className="icon-btn" aria-label="Quay lại" onClick={goBack}>
        <IconBack />
      </button>
    );
  return (
    <Link to="/" className="back-link" onClick={(e) => { e.preventDefault(); goBack(); }}>
      <IconBack size={18} /> Quay lại
    </Link>
  );
}

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state.kind === 'failed')
    return (
      <span className="save-ind failed" role="status">
        Chưa lưu được — {state.message}{' '}
        <button type="button" className="btn-link" onClick={onRetry}>Thử lại</button>
      </span>
    );
  if (state.kind === 'pending' || state.kind === 'saving')
    return <span className="save-ind" role="status">Đang lưu…</span>;
  if (state.kind === 'saved')
    return (
      <span className="save-ind" role="status">
        <IconCheck size={14} /> Đã lưu tự động · {clock(state.at)}
      </span>
    );
  return <span className="save-ind">Tự động lưu khi bạn gõ</span>;
}

function PhotoSlot({
  kind, photo, uploading, onUpload, onDelete,
}: {
  kind: 'before' | 'after';
  photo: Photo | null;
  uploading: boolean;
  onUpload: (f: File) => void;
  onDelete: (p: Photo) => void;
}) {
  const label = kind === 'before' ? 'Trước khi độ' : 'Sau khi độ';
  const input = (
    <input
      type="file"
      accept="image/*"
      className="sr-only"
      disabled={uploading}
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) onUpload(f);
        e.target.value = '';
      }}
    />
  );
  if (!photo) {
    return (
      <label className={`photo-slot empty k-${kind}${uploading ? ' busy' : ''}`}>
        {input}
        <IconCamera size={26} />
        <span>{uploading ? 'Đang tải ảnh lên…' : `Thêm ảnh ${label.toLowerCase()}`}</span>
      </label>
    );
  }
  return (
    <figure className={`photo-slot k-${kind}${uploading ? ' busy' : ''}`}>
      <AuthImage id={photo.id} alt={`Ảnh xe ${label.toLowerCase()}`} className="photo-img" />
      <figcaption className="photo-cap">{label}</figcaption>
      <div className="photo-actions">
        <label className="photo-act">
          {input}
          <IconCamera size={16} /> {uploading ? 'Đang tải…' : 'Đổi ảnh'}
        </label>
        <button type="button" className="photo-act" onClick={() => onDelete(photo)} aria-label={`Xoá ảnh ${label.toLowerCase()}`}>
          <IconTrash size={16} />
        </button>
      </div>
    </figure>
  );
}
