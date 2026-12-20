/**
 * v1.8 pure helpers for the status of the BIKE itself (Đang dùng · Hàng đang về · Đã bán).
 * Only imports pure modules (with .ts extensions) so web/tests can run them under plain Node.
 */
import type { Bike, BikeStatus } from './types';
import { moneyShort } from './format.ts';
import { daysUntil } from './parts.ts';

export const BIKE_STATUSES: BikeStatus[] = ['owned', 'incoming', 'sold'];
export const BIKE_STATUS_LABEL: Record<BikeStatus, string> = {
  owned: 'Đang dùng',
  incoming: 'Hàng đang về',
  sold: 'Đã bán',
};
/** Short labels for the garage filter chips. */
export const BIKE_FILTER_LABEL: Record<BikeStatus, string> = { owned: 'Đang dùng', incoming: 'Đang về', sold: 'Đã bán' };

/** Old servers / unknown values → owned. */
export const bikeStatusOf = (s: string | null | undefined): BikeStatus => (s === 'incoming' || s === 'sold' ? s : 'owned');

const RANK: Record<BikeStatus, number> = { owned: 0, incoming: 1, sold: 2 };
/** Garage order: owned → incoming → sold; stable inside a group (keeps the server's newest-first order). */
export function sortBikesByStatus<T extends Pick<Bike, 'status'>>(bikes: T[]): T[] {
  return bikes
    .map((b, i) => [b, i] as const)
    .sort((a, b) => RANK[bikeStatusOf(a[0].status)] - RANK[bikeStatusOf(b[0].status)] || a[1] - b[1])
    .map(([b]) => b);
}

export function countBikeStatuses(bikes: Pick<Bike, 'status'>[]): Record<BikeStatus, number> {
  const c: Record<BikeStatus, number> = { owned: 0, incoming: 0, sold: 0 };
  for (const b of bikes) c[bikeStatusOf(b.status)]++;
  return c;
}

/** "2026-12-28" → "28/12" (adds "/yyyy" when not the current VN year). */
export function dayMonth(ymd: string | null | undefined, now = new Date()): string | null {
  const m = ymd?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const thisYear = new Date(now.getTime() + 7 * 3600000).getUTCFullYear();
  return `${m[3]}/${m[2]}${+m[1] === thisYear ? '' : '/' + m[1]}`;
}

export interface BikeBadge {
  status: Exclude<BikeStatus, 'owned'>;
  label: string;
  /** Second line: "Về 28/12", "Về hôm nay", "Trễ 3 ngày", "15/12 · 38tr". */
  detail: string | null;
  late: boolean;
}

/** Badge for the garage card; null for "Đang dùng" (default: keep the card clean). */
export function bikeBadge(b: Pick<Bike, 'status' | 'expectedAt' | 'soldPrice' | 'soldAt'>, now = new Date()): BikeBadge | null {
  const s = bikeStatusOf(b.status);
  if (s === 'owned') return null;
  if (s === 'incoming') {
    const d = daysUntil(b.expectedAt, now);
    const detail = d === null ? null : d < 0 ? `Trễ ${-d} ngày` : d === 0 ? 'Về hôm nay' : `Về ${dayMonth(b.expectedAt, now)}`;
    return { status: s, label: BIKE_STATUS_LABEL.incoming, detail, late: d !== null && d < 0 };
  }
  const parts = [b.soldAt ? dayMonth(b.soldAt, now) : null, b.soldPrice != null && b.soldPrice > 0 ? moneyShort(b.soldPrice) : null].filter(Boolean);
  return { status: s, label: BIKE_STATUS_LABEL.sold, detail: parts.length ? parts.join(' · ') : null, late: false };
}
