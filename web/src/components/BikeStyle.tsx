import { useEffect, useState, type ReactNode } from 'react';
import { STYLES, styleLabel } from '../lib/format';
import type { BikeStyle } from '../lib/types';
import { API_BASE } from '../lib/api';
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

/** v1.5 widths served by GET /catalog/models/:id/image. */
const THUMB_WIDTHS = [320, 640, 960] as const;

/**
 * Catalog image. Prefers the server's compressed WebP (`apiSrc` = "/catalog/models/:id/image?v=…",
 * srcset 320/640/960); if that fails, falls back to the original external URL (`src`), then to
 * `fallback`. No auth headers, no referrer, lazy + async decoding, fixed aspect box (no layout shift).
 */
export function ExtImage({
  src, apiSrc, alt, className, fallback, eager, sizes = '(max-width: 600px) 100vw, 480px', width = 640, height = 427,
}: {
  src: string | null | undefined;
  apiSrc?: string | null;
  alt: string;
  className?: string;
  fallback: ReactNode;
  eager?: boolean;
  sizes?: string;
  width?: number;
  height?: number;
}) {
  const [stage, setStage] = useState<'api' | 'external' | 'failed'>(apiSrc ? 'api' : 'external');
  useEffect(() => setStage(apiSrc ? 'api' : 'external'), [src, apiSrc]);
  const common = {
    alt,
    className,
    width,
    height,
    loading: eager ? ('eager' as const) : ('lazy' as const),
    decoding: 'async' as const,
    referrerPolicy: 'no-referrer' as const,
  };
  if (stage === 'api' && apiSrc) {
    const at = (w: number) => `${API_BASE}${apiSrc}&w=${w}`;
    return (
      <img
        {...common}
        src={at(640)}
        srcSet={THUMB_WIDTHS.map((w) => `${at(w)} ${w}w`).join(', ')}
        sizes={sizes}
        onError={() => setStage(src ? 'external' : 'failed')}
      />
    );
  }
  if (!src || stage === 'failed') return <>{fallback}</>;
  return <img {...common} src={src} onError={() => setStage('failed')} />;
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
