import { useEffect, useState, type ReactNode } from 'react';
import { STYLES, styleLabel } from '../lib/format';
import type { BikeStyle } from '../lib/types';
import { Modal } from './ui';

export interface StyleOption {
  key: BikeStyle;
  label: string;
  count?: number;
}

/** Row of style filter chips: "Tất cả" + one chip per style. */
export function StyleChips({
  options, value, onChange, label, allLabel = 'Tất cả', className = '', showAll = true,
}: {
  options: StyleOption[];
  value: BikeStyle | null;
  onChange: (v: BikeStyle | null) => void;
  label: string;
  allLabel?: string;
  className?: string;
  showAll?: boolean;
}) {
  return (
    <div className={`chips style-chips ${className}`} role="group" aria-label={label}>
      {showAll && (
        <button type="button" className={`chip${value === null ? ' on' : ''}`} aria-pressed={value === null} onClick={() => onChange(null)}>
          {allLabel}
        </button>
      )}
      {options.map((o) => {
        const on = value === o.key;
        return (
          <button key={o.key} type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onChange(on && showAll ? null : o.key)}>
            {o.label}
            {o.count != null && <span className="chip-count">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function StyleTag({ style, className = '' }: { style: string | null | undefined; className?: string }) {
  return <span className={`style-tag ${className}`}>{styleLabel(style)}</span>;
}

/** External (Wikimedia) image: no auth headers, no referrer, lazy, falls back on null/error. */
export function ExtImage({
  src, alt, className, fallback, eager,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallback: ReactNode;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

/** Small dialog to change a bike's style. */
export function StyleModal({
  open, bikeName, current, busy, onSave, onClose,
}: {
  open: boolean;
  bikeName: string;
  current: BikeStyle;
  busy?: boolean;
  onSave: (s: BikeStyle) => void;
  onClose: () => void;
}) {
  const [val, setVal] = useState<BikeStyle>(current);
  useEffect(() => {
    if (open) setVal(current);
  }, [open, current]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Đổi kiểu xe"
      subtitle={bikeName}
      footer={
        <div className="row gap-s end">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Huỷ</button>
          <button type="button" className="btn btn-primary" onClick={() => onSave(val)} disabled={busy || val === current}>
            {busy ? 'Đang lưu…' : 'Lưu'}
          </button>
        </div>
      }
    >
      <StyleChips options={STYLES} value={val} onChange={(v) => v && setVal(v)} label="Kiểu xe" showAll={false} />
    </Modal>
  );
}
