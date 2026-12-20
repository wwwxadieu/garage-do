import type { BikeStyle, NoteStatus, PartStatus } from './types';

/** 18450000 -> "18.450.000" */
export function thousands(v: number): string {
  const neg = v < 0;
  const s = Math.abs(Math.round(v)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return neg ? '-' + s : s;
}

/** 18450000 -> "18.450.000đ" */
export const money = (v: number) => thousands(v) + 'đ';

/** 1250000 -> "1,25tr", 350000 -> "350k" */
export function moneyShort(v: number): string {
  if (v >= 1_000_000) {
    const tr = v / 1_000_000;
    const s = tr >= 100 ? tr.toFixed(0) : tr.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return s.replace('.', ',') + 'tr';
  }
  if (v >= 1000) return Math.floor(v / 1000) + 'k';
  return money(v);
}

const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dateStr = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

/** "vừa xong", "5 phút trước", "hôm nay 14:20", "hôm qua 09:10", "12/11/2026" */
export function relative(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const t = new Date(iso);
  if (isNaN(t.getTime())) return '';
  const secs = (now.getTime() - t.getTime()) / 1000;
  if (secs < 45) return 'vừa xong';
  if (secs < 3600) return `${Math.max(1, Math.floor(secs / 60))} phút trước`;
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t.getTime() >= startToday) return 'hôm nay ' + clock(t);
  if (t.getTime() >= startToday - 86400000) return 'hôm qua ' + clock(t);
  return dateStr(t);
}

export const CATEGORIES: { key: string; label: string }[] = [
  { key: 'exhaust', label: 'Pô & hút gió' },
  { key: 'suspension', label: 'Phuộc & khung' },
  { key: 'brakes', label: 'Phanh' },
  { key: 'wheels', label: 'Lốp & mâm' },
  { key: 'controls', label: 'Điều khiển' },
  { key: 'electrical', label: 'Đèn & điện' },
  { key: 'body', label: 'Ngoại hình' },
  { key: 'engine', label: 'Động cơ' },
  { key: 'other', label: 'Khác' },
];

export const categoryLabel = (k: string | null | undefined) =>
  CATEGORIES.find((c) => c.key === k)?.label ?? 'Khác';

export const PART_STATUS_LABEL: Record<PartStatus, string> = {
  planned: 'Dự định',
  ordered: 'Hàng đang về',
  bought: 'Đã mua',
  installed: 'Đã lắp',
  sold: 'Đã bán',
};

/** Picker / filter order. */
export const PART_STATUSES: PartStatus[] = ['planned', 'ordered', 'bought', 'installed', 'sold'];

/** Unknown status from a newer server → shown as planned. */
export const statusOf = (s: string | null | undefined): PartStatus =>
  s && Object.prototype.hasOwnProperty.call(PART_STATUS_LABEL, s) ? (s as PartStatus) : 'planned';

/**
 * Tap-to-cycle on the status chip: planned → ordered → bought → installed → planned.
 * "Đã bán" is never reached by tapping (it needs a price/date) — set it in the editor; a sold part returns null
 * (the caller opens the editor instead).
 */
export const nextStatus = (s: PartStatus): PartStatus | null =>
  s === 'planned' ? 'ordered' : s === 'ordered' ? 'bought' : s === 'bought' ? 'installed' : s === 'installed' ? 'planned' : null;

export const NOTE_STATUS_LABEL: Record<NoteStatus, string> = {
  planning: 'Lên kế hoạch',
  in_progress: 'Đang lắp',
  done: 'Hoàn thành',
};

export function progressText(n: {
  installedCount: number; boughtCount: number; plannedCount: number; orderedCount?: number; soldCount?: number;
}): string {
  const parts: string[] = [];
  if (n.installedCount) parts.push(`${n.installedCount} đã lắp`);
  if (n.boughtCount) parts.push(`${n.boughtCount} đã mua`);
  if (n.orderedCount) parts.push(`${n.orderedCount} đang về`);
  if (n.plannedCount) parts.push(`${n.plannedCount} dự định`);
  if (n.soldCount) parts.push(`${n.soldCount} đã bán`);
  return parts.length ? parts.join(' · ') : 'Chưa có món nào';
}

export function bikeLabel(b: { brandName: string; modelName: string }) {
  return `${b.brandName} ${b.modelName}`.trim();
}

/** Parses user input like "3.200.000", "3200000", "350k", "1,5tr" into VND. Returns null when invalid. */
export function parsePrice(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, '').replace(/đ|vnd$/g, '');
  if (!s) return 0;
  const m = s.match(/^(\d+(?:[.,]\d+)?)(k|tr|triệu)(\d*)$/);
  if (m) {
    const base = parseFloat(m[1].replace(',', '.'));
    if (m[2] === 'k') return Math.round(base * 1000);
    let v = base * 1_000_000;
    if (m[3]) v += parseInt(m[3].padEnd(3, '0').slice(0, 3), 10) * 1000;
    return Math.round(v);
  }
  const digits = s.replace(/[.,]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  return parseInt(digits, 10);
}

/** Bike styles in API enum order, with Vietnamese labels. */
export const STYLES: { key: BikeStyle; label: string }[] = [
  { key: 'sport', label: 'Sport' },
  { key: 'naked', label: 'Naked' },
  { key: 'scooter', label: 'Tay ga' },
  { key: 'underbone', label: 'Xe số / Côn tay' },
  { key: 'adventure', label: 'Adventure' },
  { key: 'touring', label: 'Touring' },
  { key: 'cruiser', label: 'Cruiser' },
  { key: 'classic', label: 'Classic / Cafe racer' },
  { key: 'offroad', label: 'Cào cào / Offroad' },
  { key: 'other', label: 'Khác' },
];

export const STYLE_LABEL = Object.fromEntries(STYLES.map((s) => [s.key, s.label])) as Record<BikeStyle, string>;

export const styleLabel = (k: string | null | undefined) => STYLE_LABEL[styleOf(k)];

/** Normalises an unknown/missing style (older server) to 'other'. */
export const styleOf = (k: string | null | undefined): BikeStyle => (k && Object.prototype.hasOwnProperty.call(STYLE_LABEL, k) ? (k as BikeStyle) : 'other');
