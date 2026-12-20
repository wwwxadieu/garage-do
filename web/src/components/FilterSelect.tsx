/**
 * v1.8 — compact filter: a dropdown-style button "Kiểu xe: Tất cả ▾" that opens the options as a bottom sheet
 * (phones) or a popover (≥ 768 px). Options are a tidy grid with counts; the selected one is checked.
 * Keyboard: Enter/Space opens, arrows move between options, Esc closes and returns focus to the button.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { IconCheck, IconChevron, IconClose } from './Icons';
import { Modal, useMediaQuery } from './ui';

export interface FilterOption<K extends string> {
  key: K;
  label: string;
  count?: number;
}

export function FilterSelect<K extends string>({
  label, options, value, onChange, allLabel = 'Tất cả', allCount, columns = 2,
}: {
  /** "Kiểu xe", "Hãng" … */
  label: string;
  options: FilterOption<K>[];
  value: K | null;
  onChange: (v: K | null) => void;
  allLabel?: string;
  allCount?: number;
  columns?: 1 | 2 | 3;
}) {
  const [open, setOpen] = useState(false);
  const popover = useMediaQuery('(min-width: 768px)');
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const current = options.find((o) => o.key === value);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) window.setTimeout(() => btn.current?.focus(), 0);
  };
  const pick = (k: K | null) => {
    onChange(k);
    close();
  };

  // Popover: outside click / Esc closes; focus the selected option on open.
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      const root = popover ? wrap.current : document.querySelector(`[data-filter-list="${CSS.escape(listId)}"]`);
      (root?.querySelector<HTMLElement>('.fs-opt.on') ?? root?.querySelector<HTMLElement>('.fs-opt'))?.focus();
    }, 40);
    if (!popover) return () => window.clearTimeout(t);
    const onDoc = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, popover, listId]);

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('.fs-opt'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowDown: columns, ArrowUp: -columns, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step !== undefined) {
      e.preventDefault();
      items[Math.min(items.length - 1, Math.max(0, (i < 0 ? 0 : i) + step))]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    }
  };

  const list = (
    <div
      className={`fs-list cols-${columns}`}
      role="listbox"
      aria-label={label}
      id={listId}
      data-filter-list={listId}
      onKeyDown={onListKey}
    >
      {[{ key: null as K | null, label: allLabel, count: allCount }, ...options].map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key ?? '__all'}
            type="button"
            role="option"
            aria-selected={on}
            className={`fs-opt${on ? ' on' : ''}`}
            onClick={() => pick(o.key)}
          >
            <span className="fs-opt-label">{o.label}</span>
            {o.count != null && <span className="fs-opt-count">{o.count}</span>}
            <span className="fs-opt-check" aria-hidden="true">{on && <IconCheck size={16} />}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="fs-wrap" ref={wrap}>
      <button
        ref={btn}
        type="button"
        className={`fs-btn${value !== null ? ' active' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="fs-btn-label">{label}:</span>
        <span className="fs-btn-value">{current?.label ?? allLabel}</span>
        <IconChevron size={16} className="fs-btn-chev" />
      </button>
      {open && popover && (
        <div
          className="fs-pop"
          onBlur={(e) => {
            // Tab out of the popover closes it (outside click / Esc already do).
            if (!wrap.current?.contains(e.relatedTarget as Node | null) && e.relatedTarget) close(false);
          }}
        >
          {list}
        </div>
      )}
      {!popover && (
        <Modal open={open} onClose={() => close()} title={label} className="fs-sheet">
          {list}
        </Modal>
      )}
    </div>
  );
}

/** Active filters as small removable chips + "Xoá lọc". */
export function ActiveFilters({ items, onClearAll }: { items: { key: string; label: string; onRemove: () => void }[]; onClearAll: () => void }) {
  if (!items.length) return null;
  return (
    <div className="fs-active" role="group" aria-label="Bộ lọc đang dùng">
      {items.map((it) => (
        <button key={it.key} type="button" className="fs-chip" onClick={it.onRemove} aria-label={`Bỏ lọc ${it.label}`}>
          {it.label}
          <IconClose size={13} />
        </button>
      ))}
      {items.length > 0 && (
        <button type="button" className="btn-link fs-clear" onClick={onClearAll}>Xoá lọc</button>
      )}
    </div>
  );
}
