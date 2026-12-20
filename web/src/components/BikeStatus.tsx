/** v1.8 — status of the bike itself: badge on the garage card + "Trạng thái xe…" dialog. */
import { useEffect, useState } from 'react';
import { BIKE_STATUSES, BIKE_STATUS_LABEL, bikeBadge, bikeStatusOf } from '../lib/bikes';
import { parsePrice, thousands } from '../lib/format';
import { daysUntil, todayVN } from '../lib/parts';
import type { Bike, BikeInput, BikeStatus } from '../lib/types';
import { ErrorBox, Modal } from './ui';

/** Badge for incoming / sold bikes; nothing for "Đang dùng". */
export function BikeStatusBadge({ bike }: { bike: Pick<Bike, 'status' | 'expectedAt' | 'soldPrice' | 'soldAt'> }) {
  const b = bikeBadge(bike);
  if (!b) return null;
  return (
    <span className={`bike-badge b-${b.status}${b.late ? ' late' : ''}`}>
      <span className="bike-badge-label">{b.label}</span>
      {b.detail && <span className="bike-badge-detail">{b.detail}</span>}
    </span>
  );
}

export type BikeStatusPatch = Required<Pick<BikeInput, 'status' | 'expectedAt' | 'soldPrice' | 'soldAt'>>;

const HINT: Record<BikeStatus, string> = {
  owned: 'Xe đang ở trong garage của bạn.',
  incoming: 'Đã đặt / đã cọc, xe chưa về. Ghi chú độ vẫn lên kế hoạch được trước.',
  sold: 'Xe vẫn nằm trong garage (mờ đi, xếp cuối). Ghi chú và món đồ được giữ nguyên, vẫn tính vào lịch sử chi tiêu.',
};

/** Status picker + date/price fields. Shared by the dialog and AddBikePage. */
export function BikeStatusFields({
  status, expectedAt, soldPrice, soldAt, onStatus, onExpectedAt, onSoldPrice, onSoldAt, options = BIKE_STATUSES, labels = BIKE_STATUS_LABEL,
}: {
  status: BikeStatus;
  expectedAt: string;
  soldPrice: string;
  soldAt: string;
  onStatus: (s: BikeStatus) => void;
  onExpectedAt: (v: string) => void;
  onSoldPrice: (v: string) => void;
  onSoldAt: (v: string) => void;
  options?: BikeStatus[];
  labels?: Record<BikeStatus, string>;
}) {
  const days = status === 'incoming' ? daysUntil(expectedAt) : null;
  return (
    <div className="stack gap-s">
      <div className={`segmented${options.length === 2 ? '' : ' three'} bike-status-seg`} role="group" aria-label="Trạng thái xe">
        {options.map((s) => (
          <button key={s} type="button" className={`${status === s ? 'on ' : ''}bs-${s}`} aria-pressed={status === s} onClick={() => onStatus(s)}>
            {labels[s]}
          </button>
        ))}
      </div>
      {status === 'incoming' && (
        <label className="field">
          Ngày xe về
          <input type="date" value={expectedAt} onChange={(e) => onExpectedAt(e.target.value)} className="date-input" />
        </label>
      )}
      {status === 'sold' && (
        <div className="status-extra">
          <label className="field">
            Giá bán (đ)
            <input
              type="text"
              inputMode="numeric"
              className="mono-input"
              value={soldPrice}
              onChange={(e) => onSoldPrice(e.target.value)}
              onBlur={() => {
                const v = parsePrice(soldPrice);
                if (v !== null && v > 0) onSoldPrice(thousands(v));
              }}
              placeholder="Không bắt buộc"
            />
          </label>
          <label className="field">
            Ngày bán
            <input type="date" value={soldAt} onChange={(e) => onSoldAt(e.target.value)} className="date-input" />
          </label>
        </div>
      )}
      <p className={`status-hint${days !== null && days < 0 ? ' warn' : ''}`}>
        {status === 'incoming' && days !== null
          ? days < 0
            ? `Đã quá ngày hẹn ${-days} ngày — nên hỏi lại cửa hàng.`
            : days === 0
              ? 'Xe hẹn về hôm nay.'
              : `Còn ${days} ngày nữa xe về.`
          : HINT[status]}
      </p>
    </div>
  );
}

/** Validates the form values → API patch (expectedAt only for incoming, sold fields only for sold), or an error. */
export function toStatusPatch(status: BikeStatus, expectedAt: string, soldPrice: string, soldAt: string): BikeStatusPatch | string {
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  if (status === 'incoming' && expectedAt && !ymd.test(expectedAt)) return 'Ngày xe về không hợp lệ.';
  if (status === 'sold' && soldAt && !ymd.test(soldAt)) return 'Ngày bán không hợp lệ.';
  const sp = status === 'sold' && soldPrice.trim() ? parsePrice(soldPrice) : null;
  if (status === 'sold' && soldPrice.trim() && sp === null) return 'Giá bán không hợp lệ. VD: 38tr, 38000000.';
  return {
    status,
    expectedAt: status === 'incoming' ? expectedAt || null : null,
    soldPrice: status === 'sold' ? sp : null,
    soldAt: status === 'sold' ? soldAt || null : null,
  };
}

export function BikeStatusModal({
  bike, bikeName, busy, onSave, onClose,
}: {
  bike: Bike | null;
  bikeName: string;
  busy?: boolean;
  onSave: (patch: BikeStatusPatch) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<BikeStatus>('owned');
  const [expectedAt, setExpectedAt] = useState('');
  const [soldPrice, setSoldPrice] = useState('');
  const [soldAt, setSoldAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!bike) return;
    setStatus(bikeStatusOf(bike.status));
    setExpectedAt(bike.expectedAt ?? '');
    setSoldPrice(bike.soldPrice ? thousands(bike.soldPrice) : '');
    setSoldAt(bike.soldAt ?? '');
    setError(null);
  }, [bike]);
  const pick = (s: BikeStatus) => {
    setStatus(s);
    setError(null);
    if (s === 'sold' && !soldAt) setSoldAt(todayVN());
  };
  const save = () => {
    const r = toStatusPatch(status, expectedAt, soldPrice, soldAt);
    if (typeof r === 'string') return setError(r);
    onSave(r);
  };
  return (
    <Modal
      open={!!bike}
      onClose={onClose}
      title="Trạng thái xe"
      subtitle={bikeName}
      footer={
        <div className="row gap-s end">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Huỷ</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lưu'}
          </button>
        </div>
      }
    >
      <BikeStatusFields
        status={status}
        expectedAt={expectedAt}
        soldPrice={soldPrice}
        soldAt={soldAt}
        onStatus={pick}
        onExpectedAt={setExpectedAt}
        onSoldPrice={setSoldPrice}
        onSoldAt={setSoldAt}
      />
      {error && <ErrorBox message={error} />}
    </Modal>
  );
}
