import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, errMsg } from '../lib/api';
import { CATEGORIES, parsePrice, PART_STATUS_LABEL, PART_STATUSES, statusOf, thousands } from '../lib/format';
import { daysUntil, suggestStockName, todayVN } from '../lib/parts';
import { downscaleImage, forgetPhoto } from '../lib/photos';
import { RISK_LABEL, STOCK_OPTIONS, suggestRule, useLegalRules } from '../lib/legal';
import type { LegalRisk, Part, PartInput, PartStatus, Photo, StockPart } from '../lib/types';
import { IconCamera, IconChevron, IconTrash, IconWarn } from './Icons';
import { RuleSheet } from './Legal';
import { AuthImage, ErrorBox, Modal } from './ui';

type RiskMode = 'auto' | 'none' | 'low' | 'high';
const RISK_MODES: RiskMode[] = ['auto', 'none', 'low', 'high'];
const MAX_RECEIPTS = 10;

/** A risk the user picked by hand (server: legalAuto=false). */
const isManualRisk = (p: Part | null): boolean =>
  !!p && p.legalAuto === false && !!p.legalRisk && p.legalRisk !== 'unknown';

/** Downscaled receipt preview (object URL revoked on removal / close). */
interface NewFile { key: string; file: File; url: string }

export function PartEditor({
  open, onClose, part, noteId, subtitle, shops, existingPhoto, receipts = [], onSaved, onDelete,
}: {
  open: boolean;
  onClose: () => void;
  part: Part | null;
  noteId: string;
  subtitle: string;
  shops: string[];
  existingPhoto: Photo | null;
  /** Existing receipt / anti-fake tag / warranty photos of this part. */
  receipts?: Photo[];
  onSaved: (p: Part) => void;
  onDelete?: (p: Part) => void;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('other');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [shop, setShop] = useState('');
  const [link, setLink] = useState('');
  const [status, setStatus] = useState<PartStatus>('planned');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  // v1.2 details
  const [labor, setLabor] = useState('');
  const [installNote, setInstallNote] = useState('');
  const [warranty, setWarranty] = useState('');
  const [stock, setStock] = useState<StockPart | null>(null);
  const [stockNote, setStockNote] = useState('');
  // v1.7
  const [expectedAt, setExpectedAt] = useState('');
  const [soldPrice, setSoldPrice] = useState('');
  const [soldAt, setSoldAt] = useState('');
  /** Typed stock name; while untouched the input follows the suggestion from name/category. */
  const [stockName, setStockName] = useState('');
  const [stockNameEdited, setStockNameEdited] = useState(false);
  const [riskMode, setRiskMode] = useState<RiskMode>('auto');
  const [newReceipts, setNewReceipts] = useState<NewFile[]>([]);
  const [removedReceipts, setRemovedReceipts] = useState<Set<string>>(new Set());
  const [moreOpen, setMoreOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const moreId = useId();
  const legal = useLegalRules(open);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Part saved by an earlier attempt whose photo upload failed: a retry updates it instead of creating a duplicate. */
  const savedRef = useRef<Part | null>(null);

  useEffect(() => {
    if (!open) return;
    savedRef.current = null;
    setName(part?.name ?? '');
    setCategory(part?.category ?? 'other');
    setPrice(part && part.price > 0 ? thousands(part.price) : '');
    setQuantity(String(part?.quantity ?? 1));
    setShop(part?.shop ?? '');
    setLink(part?.link ?? '');
    setStatus(statusOf(part?.status));
    setExpectedAt(part?.expectedAt?.slice(0, 10) ?? '');
    setSoldPrice(part?.soldPrice ? thousands(part.soldPrice) : '');
    setSoldAt(part?.soldAt?.slice(0, 10) ?? '');
    setStockName(part?.stockName ?? '');
    setStockNameEdited(!!part?.stockName);
    setNote(part?.note ?? '');
    setFile(null);
    setRemovePhoto(false);
    setError(null);
    const lab = part?.laborCost ?? 0;
    setLabor(lab > 0 ? thousands(lab) : '');
    setInstallNote(part?.installNote ?? '');
    setWarranty(part?.warrantyUntil?.slice(0, 10) ?? '');
    setStock(part?.stockPart ?? null);
    setStockNote(part?.stockNote ?? '');
    const manual = isManualRisk(part);
    const mode: RiskMode = manual ? (part!.legalRisk as RiskMode) : 'auto';
    setRiskMode(mode);
    setNewReceipts([]);
    setRemovedReceipts(new Set());
    setSheetOpen(false);
    setMoreOpen(
      lab > 0 || !!part?.installNote || !!part?.warrantyUntil || !!part?.stockPart || mode !== 'auto' || receipts.length > 0,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, part]);

  // Revoke receipt preview URLs when the editor closes / unmounts.
  const previewUrls = useRef<string[]>([]);
  useEffect(() => {
    if (!open) return;
    return () => {
      previewUrls.current.forEach((u) => URL.revokeObjectURL(u));
      previewUrls.current = [];
    };
  }, [open]);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const shopSuggestions = useMemo(() => {
    const q = shop.trim().toLowerCase();
    return shops.filter((s) => s.toLowerCase() !== q && (!q || s.toLowerCase().includes(q))).slice(0, 6);
  }, [shops, shop]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    const n = name.trim();
    if (!n) return setError('Nhập tên món.');
    const p = parsePrice(price);
    if (p === null) return setError('Giá không hợp lệ. VD: 350000, 350k, 1tr2.');
    const q = parseInt(quantity, 10);
    if (!Number.isFinite(q) || q < 1 || q > 9999) return setError('Số lượng từ 1 đến 9999.');
    const lab = parsePrice(labor);
    if (lab === null) return setError('Tiền công không hợp lệ. VD: 200000, 200k.');
    if (warranty && !/^\d{4}-\d{2}-\d{2}$/.test(warranty)) return setError('Ngày hết bảo hành không hợp lệ.');
    if (status === 'ordered' && expectedAt && !/^\d{4}-\d{2}-\d{2}$/.test(expectedAt)) return setError('Ngày dự kiến về không hợp lệ.');
    const sp = status === 'sold' ? parsePrice(soldPrice) : 0;
    if (sp === null) return setError('Giá bán lại không hợp lệ. VD: 2tr5, 2500000.');
    if (status === 'sold' && soldAt && !/^\d{4}-\d{2}-\d{2}$/.test(soldAt)) return setError('Ngày bán không hợp lệ.');
    const stockNameValue = stock ? (stockNameEdited ? stockName.trim() : suggestedStockName) : '';
    const l = link.trim();
    const body: PartInput = {
      name: n,
      category,
      price: p,
      quantity: q,
      shop: shop.trim() || null,
      link: l ? (/^https?:\/\//i.test(l) ? l : `https://${l}`) : null,
      status,
      note: note.trim() || null,
      laborCost: lab,
      installNote: installNote.trim() || null,
      warrantyUntil: warranty || null,
      stockPart: stock,
      stockNote: stock ? stockNote.trim() || null : null,
      stockName: stockNameValue ? stockNameValue.slice(0, 120) : null,
      // v1.7: the extra fields only belong to their status (the server counts them only there).
      expectedAt: status === 'ordered' ? expectedAt || null : null,
      soldPrice: status === 'sold' && sp ? sp : null,
      soldAt: status === 'sold' ? soldAt || null : null,
      ...legalPatch(),
    };
    setBusy(true);
    try {
      const target = part ?? savedRef.current;
      const saved = target ? await api.updatePart(target.id, body) : await api.createPart(noteId, body);
      savedRef.current = saved;
      if (removePhoto && existingPhoto && !file) {
        await api.deletePhoto(existingPhoto.id).catch(() => undefined);
        forgetPhoto(existingPhoto.id);
      }
      for (const id of removedReceipts) {
        await api.deletePhoto(id).catch(() => undefined);
        forgetPhoto(id);
      }
      if (file || newReceipts.length) {
        let pending = newReceipts;
        try {
          if (file) {
            const blob = await downscaleImage(file);
            await api.uploadPhoto(blob, 'part', { partId: saved.id });
            setFile(null); // uploaded: a retry must not upload it again
            if (existingPhoto) {
              await api.deletePhoto(existingPhoto.id).catch(() => undefined);
              forgetPhoto(existingPhoto.id);
            }
          }
          for (const r of newReceipts) {
            const blob = await downscaleImage(r.file);
            await api.uploadPhoto(blob, 'receipt', { partId: saved.id });
            pending = pending.filter((x) => x.key !== r.key);
          }
        } catch (err) {
          setNewReceipts(pending); // keep only the receipts that still need uploading
          setError('Đã lưu món, nhưng tải ảnh lên lỗi: ' + errMsg(err));
          onSaved(saved);
          setBusy(false);
          return;
        }
      }
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  const showExisting = existingPhoto && !removePhoto && !file;
  const suggestedStockName = suggestStockName(name, category);
  const stockNameShown = stockNameEdited ? stockName : suggestedStockName;
  const expectedIn = status === 'ordered' ? daysUntil(expectedAt) : null;
  const pickStatus = (s: PartStatus) => {
    setStatus(s);
    // Selling: default the date to today (Việt Nam).
    if (s === 'sold' && !soldAt) setSoldAt(todayVN());
  };
  const keptReceipts = receipts.filter((r) => !removedReceipts.has(r.id));
  const receiptCount = keptReceipts.length + newReceipts.length;

  // Live preview of the server's automatic legal suggestion.
  const nameChanged = !part || part.name !== name.trim() || part.category !== category;
  const auto = useMemo(() => {
    if (part && !nameChanged && part.legalAuto !== false) {
      const rule = legal?.rules.find((r) => r.key === part.legalRuleKey) ?? null;
      return { rule, risk: (part.legalRisk ?? 'none') as LegalRisk };
    }
    return legal ? suggestRule(legal.rules, name, category) : null;
  }, [legal, part, nameChanged, name, category]);

  /** Legal fields for the request body (see API v1.2: omit = keep server suggestion). */
  function legalPatch(): Pick<PartInput, 'legalRuleKey' | 'legalRisk' | 'legalAuto'> {
    if (riskMode !== 'auto') return { legalRuleKey: null, legalRisk: riskMode };
    // New part, or already automatic: omit → server suggests (and re-suggests when name/category change).
    if (!part || part.legalAuto !== false) return {};
    // Was manual, user picked "Tự động" again → ask the server to re-suggest.
    return { legalAuto: true };
  }

  const autoLabel = auto && auto.risk !== 'none' && auto.risk !== 'unknown' ? `Tự động · ${RISK_LABEL[auto.risk]}` : 'Tự động';
  const shownRisk: LegalRisk | null = riskMode === 'auto' ? auto?.risk ?? null : riskMode;
  const summaryBits = [
    parsePrice(labor) ? 'tiền công' : null,
    warranty ? 'bảo hành' : null,
    stock ? 'đồ zin' : null,
    receiptCount ? `${receiptCount} ảnh hoá đơn` : null,
  ].filter(Boolean);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={part ? 'SỬA MÓN ĐỒ' : 'THÊM MÓN VÀO GHI CHÚ'}
      subtitle={subtitle}
      footer={
        <div className="editor-foot">
          {part && onDelete && (
            <button type="button" className="btn btn-ghost danger-text" onClick={() => onDelete(part)}>
              <IconTrash size={18} />
              Xoá món
            </button>
          )}
          <button type="submit" form="part-form" className="btn btn-primary btn-xl grow" disabled={busy}>
            {busy ? 'ĐANG LƯU…' : 'LƯU MÓN ĐỒ'}
          </button>
        </div>
      }
    >
      <form id="part-form" className="stack gap-l" onSubmit={submit} noValidate>
        <label className="field">
          Tên món
          <input data-autofocus type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Đĩa trước 267mm + heo 4 piston" maxLength={200} />
        </label>

        <fieldset className="field-set">
          <legend>Hạng mục</legend>
          <div className="chips">
            {CATEGORIES.map((c) => (
              <button key={c.key} type="button" className={`chip${category === c.key ? ' on' : ''}`} aria-pressed={category === c.key} onClick={() => setCategory(c.key)}>
                {c.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid-2">
          <label className="field">
            Giá (đ)
            <input
              type="text"
              inputMode="numeric"
              className="mono-input"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              onBlur={() => {
                const v = parsePrice(price);
                if (v !== null && v > 0) setPrice(thousands(v));
              }}
              placeholder="Bạn tự nhập"
            />
          </label>
          <label className="field">
            Số lượng
            <input type="number" min={1} max={9999} className="mono-input" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </label>
        </div>

        <div className="stack gap-s">
          <label className="field">
            Shop
            <input type="text" value={shop} onChange={(e) => setShop(e.target.value)} placeholder="Tên shop, tiệm hoặc người bán" maxLength={120} />
          </label>
          {shopSuggestions.length > 0 && (
            <div className="row wrap gap-xs align-center">
              <span className="muted xsmall">Shop bạn đã ghi:</span>
              {shopSuggestions.map((s) => (
                <button key={s} type="button" className="chip-suggest" onClick={() => setShop(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="field">
          Link mua
          <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Dán link Shopee, Lazada, Facebook…" maxLength={2000} />
        </label>

        <fieldset className="field-set">
          <legend>Trạng thái</legend>
          <div className="status-grid" role="group" aria-label="Trạng thái món đồ">
            {PART_STATUSES.map((s) => (
              <button key={s} type="button" className={`status-opt s-${s}${status === s ? ' on' : ''}`} aria-pressed={status === s} onClick={() => pickStatus(s)}>
                {PART_STATUS_LABEL[s]}
              </button>
            ))}
          </div>
          {status === 'ordered' && (
            <>
              <div className="status-extra one">
                <label className="field">
                  Ngày dự kiến về
                  <input type="date" value={expectedAt} onChange={(e) => setExpectedAt(e.target.value)} className="date-input" />
                </label>
              </div>
              <p className={`status-hint${expectedIn !== null && expectedIn < 0 ? ' warn' : ''}`}>
                {expectedIn === null
                  ? 'Đã đặt / đã chuyển tiền, hàng chưa tới. Tiền đã tính vào “Đã chi”.'
                  : expectedIn < 0
                    ? `Đã quá ngày hẹn ${-expectedIn} ngày — nên hỏi lại shop.`
                    : expectedIn === 0
                      ? 'Hàng hẹn về hôm nay.'
                      : `Còn ${expectedIn} ngày nữa hàng về.`}
              </p>
            </>
          )}
          {status === 'sold' && (
            <>
              <div className="status-extra">
                <label className="field">
                  Giá bán lại (đ)
                  <input
                    type="text"
                    inputMode="numeric"
                    className="mono-input"
                    value={soldPrice}
                    onChange={(e) => setSoldPrice(e.target.value)}
                    onBlur={() => {
                      const v = parsePrice(soldPrice);
                      if (v !== null && v > 0) setSoldPrice(thousands(v));
                    }}
                    placeholder="Thu lại bao nhiêu"
                  />
                </label>
                <label className="field">
                  Ngày bán
                  <input type="date" value={soldAt} onChange={(e) => setSoldAt(e.target.value)} className="date-input" />
                </label>
              </div>
              <p className="status-hint">Món đã bán không còn trên xe: không tính vào cảnh báo pháp lý. Giá bán lại được trừ vào “Đã chi”.</p>
            </>
          )}
        </fieldset>

        <label className="field">
          Ghi chú thêm
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Size, mã hàng, màu…" maxLength={2000} />
        </label>

        <fieldset className="field-set">
          <legend>Ảnh món đồ</legend>
          <div className="row gap-s">
            {preview && (
              <div className="thumb">
                <img src={preview} alt="Ảnh mới chọn" />
                <button type="button" className="thumb-x" aria-label="Bỏ ảnh mới chọn" onClick={() => setFile(null)}>
                  <IconTrash size={16} />
                </button>
              </div>
            )}
            {showExisting && (
              <div className="thumb">
                <AuthImage id={existingPhoto.id} alt={`Ảnh ${name}`} />
                <button type="button" className="thumb-x" aria-label="Xoá ảnh món đồ" onClick={() => setRemovePhoto(true)}>
                  <IconTrash size={16} />
                </button>
              </div>
            )}
            <label className="thumb-add">
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setFile(f);
                  e.target.value = '';
                }}
              />
              <IconCamera size={24} />
              <span className="sr-only">{showExisting || preview ? 'Đổi ảnh' : 'Thêm ảnh'}</span>
            </label>
          </div>
        </fieldset>

        <section className="more">
          <button
            type="button"
            className="more-toggle"
            aria-expanded={moreOpen}
            aria-controls={moreId}
            onClick={() => setMoreOpen((o) => !o)}
          >
            <span className="grow">
              <span className="more-title">Thêm chi tiết</span>
              <span className="more-sub">
                {summaryBits.length ? summaryBits.join(' · ') : 'Tiền công, lắp đặt, bảo hành, đồ zin, pháp lý, hoá đơn'}
              </span>
            </span>
            {shownRisk === 'high' && !moreOpen && (
              <span className="badge b-high">
                <IconWarn size={12} />
                {RISK_LABEL.high}
              </span>
            )}
            <IconChevron size={20} className={`more-chev${moreOpen ? ' up' : ''}`} />
          </button>

          <div id={moreId} className="more-body stack gap-l" hidden={!moreOpen}>
            <label className="field">
              Tiền công (đ)
              <input
                type="text"
                inputMode="numeric"
                className="mono-input"
                value={labor}
                onChange={(e) => setLabor(e.target.value)}
                onBlur={() => {
                  const v = parsePrice(labor);
                  if (v !== null && v > 0) setLabor(thousands(v));
                }}
                placeholder="Công lắp, nếu có"
              />
            </label>

            <label className="field">
              Ghi chú lắp đặt
              <textarea
                rows={3}
                value={installNote}
                onChange={(e) => setInstallNote(e.target.value)}
                placeholder="Vừa đời xe nào, có chế pát không, ai lắp…"
                maxLength={2000}
              />
            </label>

            <label className="field">
              Hết bảo hành
              <input type="date" value={warranty} onChange={(e) => setWarranty(e.target.value)} className="date-input" />
            </label>

            <fieldset className="field-set">
              <legend>Đồ zin</legend>
              <div className="segmented four" role="group" aria-label="Đồ zin">
                {STOCK_OPTIONS.map((o) => (
                  <button key={o.label} type="button" className={stock === o.key ? 'on' : ''} aria-pressed={stock === o.key} onClick={() => setStock(o.key)}>
                    {o.label}
                  </button>
                ))}
              </div>
              {stock && (
                <label className="field">
                  Tên đồ zin
                  <input
                    type="text"
                    value={stockNameShown}
                    onChange={(e) => {
                      setStockNameEdited(true);
                      setStockName(e.target.value);
                    }}
                    onBlur={() => {
                      // Emptied → back to following the suggestion.
                      if (!stockName.trim()) setStockNameEdited(false);
                    }}
                    placeholder={suggestedStockName}
                    maxLength={120}
                  />
                  <span className="muted xsmall">Món zin bị thay ra, VD “{suggestedStockName}” — không phải món mới.</span>
                </label>
              )}
              {stock && (
                <label className="field">
                  <span className="sr-only">Ghi chú đồ zin</span>
                  <input
                    type="text"
                    value={stockNote}
                    onChange={(e) => setStockNote(e.target.value)}
                    placeholder={stock === 'sold' ? 'Bán cho ai, được bao nhiêu…' : stock === 'kept' ? 'Đồ zin để ở đâu…' : 'Ghi chú (không bắt buộc)'}
                    maxLength={500}
                  />
                </label>
              )}
            </fieldset>

            <fieldset className="field-set">
              <legend>Rủi ro pháp lý</legend>
              <div className="chips">
                {RISK_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`chip${riskMode === m ? ' on' : ''}${m === 'high' ? ' chip-high' : ''}`}
                    aria-pressed={riskMode === m}
                    onClick={() => setRiskMode(m)}
                  >
                    {m === 'auto' ? autoLabel : RISK_LABEL[m]}
                  </button>
                ))}
              </div>
              <div className="risk-hint">
                <span className="grow">
                  {riskMode === 'auto'
                    ? !legal
                      ? 'Đang tải danh sách lỗi…'
                      : auto?.rule
                        ? <>Gợi ý: <strong>{auto.rule.title}</strong>{auto.risk === 'unknown' && ' (chưa chắc, tuỳ món)'}</>
                        : 'Không thấy lỗi nào khớp với món này.'
                    : 'Bạn tự chọn mức rủi ro.'}
                </span>
                <button type="button" className="btn-link" onClick={() => setSheetOpen(true)}>
                  Xem mức phạt
                </button>
              </div>
            </fieldset>

            <fieldset className="field-set">
              <legend>Ảnh hoá đơn / tem chống giả / bảo hành</legend>
              <div className="photo-strip">
                {keptReceipts.map((r, i) => (
                  <div key={r.id} className="thumb">
                    <AuthImage id={r.id} alt={`Ảnh hoá đơn ${i + 1}`} />
                    <button
                      type="button"
                      className="thumb-x"
                      aria-label={`Xoá ảnh hoá đơn ${i + 1}`}
                      onClick={() => setRemovedReceipts((s) => new Set(s).add(r.id))}
                    >
                      <IconTrash size={16} />
                    </button>
                  </div>
                ))}
                {newReceipts.map((r, i) => (
                  <div key={r.key} className="thumb">
                    <img src={r.url} alt={`Ảnh hoá đơn mới ${i + 1}`} />
                    <button
                      type="button"
                      className="thumb-x"
                      aria-label={`Bỏ ảnh hoá đơn mới ${i + 1}`}
                      onClick={() => setNewReceipts((list) => list.filter((x) => x.key !== r.key))}
                    >
                      <IconTrash size={16} />
                    </button>
                  </div>
                ))}
                {receiptCount < MAX_RECEIPTS && (
                  <label className="thumb-add">
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        const files = Array.from(e.target.files ?? []).slice(0, MAX_RECEIPTS - receiptCount);
                        e.target.value = '';
                        if (!files.length) return;
                        setNewReceipts((list) => [
                          ...list,
                          ...files.map((f, i) => {
                            const url = URL.createObjectURL(f);
                            previewUrls.current.push(url);
                            return { key: `${Date.now()}-${i}-${f.name}`, file: f, url };
                          }),
                        ]);
                      }}
                    />
                    <IconCamera size={24} />
                    <span className="sr-only">Thêm ảnh hoá đơn, tem chống giả hoặc phiếu bảo hành</span>
                  </label>
                )}
              </div>
              <p className="muted xsmall">Chụp hoá đơn, tem chống giả, phiếu bảo hành để đối chiếu khi cần.</p>
            </fieldset>
          </div>
        </section>

        {error && <ErrorBox message={error} />}
      </form>
      <RuleSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        rules={legal}
        currentKey={riskMode === 'auto' ? auto?.rule?.key : part?.legalRuleKey}
      />
    </Modal>
  );
}
