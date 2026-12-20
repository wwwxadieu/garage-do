import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { usePhotoUrl } from '../lib/photos';
import { money, NOTE_STATUS_LABEL, PART_STATUS_LABEL, progressText, relative, statusOf } from '../lib/format';
import type { NoteSummary, PartStatus } from '../lib/types';
import { IconAlert, IconClose } from './Icons';

export function useMediaQuery(query: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = () => setM(mq.matches);
    fn();
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [query]);
  return m;
}

export const useIsDesktop = () => useMediaQuery('(min-width: 1024px)');
export const useIsWide = () => useMediaQuery('(min-width: 1280px)');

export function Spinner({ label = 'Đang tải…' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <IconAlert size={18} />
      <span className="grow">{message}</span>
      {onRetry && (
        <button type="button" className="btn-link" onClick={onRetry}>
          Thử lại
        </button>
      )}
    </div>
  );
}

export function EmptyBox({ children }: { children: ReactNode }) {
  return <div className="empty-box">{children}</div>;
}

export function StatusChip({
  status: raw, onClick, busy, warn, hint,
}: { status: PartStatus; onClick?: () => void; busy?: boolean; warn?: boolean; hint?: string }) {
  const status = statusOf(raw);
  const label = PART_STATUS_LABEL[status];
  const cls = `chip-status s-${status}${warn ? ' warn' : ''}`;
  if (!onClick) return <span className={cls}>{label}</span>;
  return (
    <button
      type="button"
      className={`${cls} is-button`}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={`Trạng thái: ${label}. ${hint ?? 'Bấm để đổi'}`}
      title={hint ?? 'Bấm để đổi trạng thái'}
      disabled={busy}
    >
      {label}
    </button>
  );
}

export function ProgressBar({
  installed, bought, ordered = 0, total, thick,
}: { installed: number; bought: number; ordered?: number; total: number; thick?: boolean }) {
  const pct = (n: number) => (total > 0 ? `${(n / total) * 100}%` : '0%');
  return (
    <div className={`progress${thick ? ' thick' : ''}`} aria-hidden="true">
      <div className="seg-installed" style={{ width: pct(installed) }} />
      <div className="seg-bought" style={{ width: pct(bought) }} />
      <div className="seg-ordered" style={{ width: pct(ordered) }} />
    </div>
  );
}

export function Legend() {
  return (
    <div className="legend" aria-hidden="true">
      <span><i className="sw-installed" />Đã lắp</span>
      <span><i className="sw-bought" />Đã mua</span>
      <span><i className="sw-ordered" />Đang về</span>
      <span><i className="sw-planned" />Dự định</span>
    </div>
  );
}

export function NoteCard({
  note, to, onSelect, selected, bikeName,
}: { note: NoteSummary; to: string; onSelect?: () => void; selected?: boolean; bikeName?: string }) {
  const sub = [bikeName, `${note.partCount} món`, `cập nhật ${relative(note.updatedAt)}`].filter(Boolean).join(' · ');
  return (
    <Link
      to={to}
      className={`note-card${selected ? ' selected' : ''}`}
      aria-current={selected ? 'true' : undefined}
      onClick={(e) => {
        if (onSelect) {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <div className="note-card-head">
        <div className="min0">
          <div className="note-card-title">{note.title}</div>
          <div className="muted small">{sub}</div>
        </div>
        <span className={`chip-note n-${note.status}`}>{NOTE_STATUS_LABEL[note.status]}</span>
      </div>
      {note.snippet && <p className="note-card-snippet">{note.snippet}</p>}
      {/* Sold parts are no longer on the bike: the bar shows progress of what is (or will be) on it. */}
      <ProgressBar installed={note.installedCount} bought={note.boughtCount} ordered={note.orderedCount ?? 0} total={note.partCount - (note.soldCount ?? 0)} />
      <div className="note-card-foot">
        <span>{progressText(note)}</span>
        <span className="mono strong">{money(note.total)}</span>
      </div>
    </Link>
  );
}

export function AuthImage({ id, alt, className }: { id: string; alt: string; className?: string }) {
  const { url, failed } = usePhotoUrl(id);
  if (failed) return <div className={`img-fallback ${className ?? ''}`}>Không tải được ảnh</div>;
  if (!url) return <div className={`img-loading ${className ?? ''}`} aria-label="Đang tải ảnh" />;
  return <img src={url} alt={alt} className={className} />;
}

export function Avatar({ name, size = 56 }: { name: string; size?: number }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">
      {initials || '?'}
    </div>
  );
}

/** Open modals, innermost last: only the top one handles Escape/Tab, and body scroll unlocks when all are closed. */
const modalStack: object[] = [];

/** Bottom sheet on phones, centered dialog on larger screens. Can be nested (e.g. a sheet opened from an editor). */
export function Modal({
  open, onClose, title, subtitle, children, footer, labelledBy, className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  labelledBy?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const autoId = useId();
  const titleId = labelledBy ?? autoId;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const token = {};
    modalStack.push(token);
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== token) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key === 'Tab' && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    const t = window.setTimeout(() => {
      const el = ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current;
      el?.focus();
    }, 30);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      const i = modalStack.indexOf(token);
      if (i >= 0) modalStack.splice(i, 1);
      if (modalStack.length === 0) document.body.classList.remove('no-scroll');
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${className ? ' ' + className : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} tabIndex={-1}>
        <header className="modal-head">
          <button type="button" className="icon-btn" aria-label="Đóng" onClick={onClose}>
            <IconClose />
          </button>
          <div className="min0">
            {subtitle && <div className="muted small ellipsis">{subtitle}</div>}
            <h2 id={titleId} className="modal-title">{title}</h2>
          </div>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open, title, message, confirmLabel, danger, busy, onConfirm, onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <div className="row gap-s end">
          <button type="button" className="btn btn-ghost" onClick={onCancel} data-autofocus>
            Huỷ
          </button>
          <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </button>
        </div>
      }
    >
      <p className="confirm-text">{message}</p>
    </Modal>
  );
}

/** Small popover menu anchored to a button. */
export function Menu({
  label, icon, items, buttonClass = 'icon-btn', fixed,
}: {
  label: string;
  icon: ReactNode;
  items: { label: string; onClick: () => void; danger?: boolean; icon?: ReactNode }[];
  buttonClass?: string;
  /** Position the popover against the viewport, so a scrolling/clipping parent (e.g. the bike row) cannot cut it. */
  fixed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right?: number; left?: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    const close = () => setOpen(false);
    if (fixed) {
      window.addEventListener('scroll', close, true);
      window.addEventListener('resize', close);
    }
    window.setTimeout(() => wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open, fixed]);
  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        className={buttonClass}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (!open && fixed) {
            const r = wrap.current?.getBoundingClientRect();
            // Anchor to the button's right edge, or to the screen's left edge when there is no room for the menu.
            if (r) setPos(r.right < 300 ? { top: r.bottom + 6, left: 8 } : { top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
          }
          setOpen((o) => !o);
        }}
      >
        {icon}
      </button>
      {open && (
        <div
          className="menu"
          role="menu"
          id={menuId}
          style={
            fixed && pos
              ? { position: 'fixed', top: pos.top, right: pos.right ?? 'auto', left: pos.left ?? 'auto', zIndex: 60, maxWidth: 'calc(100vw - 16px)' }
              : undefined
          }
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={`menu-item${it.danger ? ' danger' : ''}`}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
            >
              {it.icon}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
