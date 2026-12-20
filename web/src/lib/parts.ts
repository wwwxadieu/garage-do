/**
 * v1.7 pure helpers for parts (no imports with runtime code, so web/tests can run them under plain Node).
 *  - stock part name ("đồ zin"): suggestion from the new part's name / category, display line for StockCard + CSV
 *  - "Hàng đang về" expected date: overdue check
 */
import type { Part } from './types';

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const words = (s: string) => s.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Same rule as the legal matcher: a word typed with diacritics must match exactly ("đen" ≠ "đèn"),
 *  a word typed without diacritics matches the folded keyword ("po" = "pô"). */
const wordEq = (w: string, k: string) => w === k || (fold(w) === w && w === fold(k));

/**
 * Name keywords (whole words) → stock name. Checked in order, first match wins, so the more specific
 * entries ("lọc gió", "tay thắng", "xi nhan", "đèn hậu") come before the generic ones ("pô", "đèn", "đĩa").
 */
const NAME_RULES: [string[], string][] = [
  [['lọc gió'], 'Lọc gió zin'],
  [['pô', 'ống xả', 'lon pô', 'cổ pô'], 'Pô zin'],
  [['phuộc', 'giảm xóc'], 'Phuộc zin'],
  [['mâm', 'vành'], 'Mâm zin'],
  [['lốp', 'vỏ'], 'Lốp zin'],
  [['đĩa phanh', 'đĩa thắng'], 'Đĩa phanh zin'],
  [['heo', 'cùm phanh'], 'Heo zin'],
  [['bố thắng', 'má phanh'], 'Bố thắng zin'],
  [['tay thắng', 'tay phanh'], 'Tay thắng zin'],
  [['tay côn'], 'Tay côn zin'],
  [['gương', 'kiếng'], 'Gương zin'],
  [['bao tay'], 'Bao tay zin'],
  [['gác chân'], 'Gác chân zin'],
  [['xi nhan', 'xinhan'], 'Xi nhan zin'],
  [['còi', 'kèn'], 'Còi zin'],
  [['đèn hậu', 'stop'], 'Đèn hậu zin'],
  [['đèn', 'pha'], 'Đèn zin'],
  [['yên'], 'Yên zin'],
  [['dàn áo', 'ốp'], 'Dàn áo zin'],
  [['dè', 'chắn bùn'], 'Dè zin'],
  [['nhông', 'sên', 'xích'], 'Nhông sên dĩa zin'],
  [['nồi', 'côn'], 'Nồi zin'],
  [['bugi'], 'Bugi zin'],
  [['ecu'], 'ECU zin'],
  [['xy lanh', 'xilanh'], 'Xy lanh zin'],
  [['đĩa'], 'Đĩa zin'],
];

/** Category → stock name when the part name says nothing more specific. */
export const STOCK_NAME_BY_CATEGORY: Record<string, string> = {
  exhaust: 'Pô zin',
  suspension: 'Phuộc zin',
  brakes: 'Phanh zin',
  wheels: 'Mâm zin',
  controls: 'Đồ điều khiển zin',
  electrical: 'Đèn zin',
  body: 'Dàn áo zin',
  engine: 'Đồ máy zin',
  other: 'Đồ zin',
};

function hasPhrase(nameWords: string[], phrase: string): boolean {
  const kw = words(phrase);
  outer: for (let i = 0; i + kw.length <= nameWords.length; i++) {
    for (let j = 0; j < kw.length; j++) if (!wordEq(nameWords[i + j], kw[j])) continue outer;
    return true;
  }
  return false;
}

/** Suggested name of the stock part replaced by a part called `name` in `category`, e.g. "Pô Akrapovic" → "Pô zin". */
export function suggestStockName(name: string | null | undefined, category: string | null | undefined): string {
  const w = words(name ?? '');
  for (const [phrases, label] of NAME_RULES) if (phrases.some((p) => hasPhrase(w, p))) return label;
  return (category && STOCK_NAME_BY_CATEGORY[category]) || 'Đồ zin';
}

/** The stock part's name: what the user typed, else the suggestion (rows from before v1.7 have none). */
export const stockNameOf = (p: Pick<Part, 'name' | 'category' | 'stockName'>): string =>
  p.stockName?.trim() || suggestStockName(p.name, p.category);

/** "Pô zin · thay bằng Pô Akrapovic" — StockCard and CSV. */
export const stockLine = (p: Pick<Part, 'name' | 'category' | 'stockName'>): string =>
  `${stockNameOf(p)} · thay bằng ${p.name}`;

/** Today's date in Việt Nam (Asia/Ho_Chi_Minh, UTC+7, no DST) as "YYYY-MM-DD", whatever the device's time zone. */
export function todayVN(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

/** Whole days from today (Việt Nam day boundaries) to a "YYYY-MM-DD" date; null when missing/invalid. Negative = past. */
export function daysUntil(ymd: string | null | undefined, now = new Date()): number | null {
  const m = ymd?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const [ty, tm, td] = todayVN(now).split('-').map(Number);
  return Math.round((d - Date.UTC(ty, tm - 1, td)) / 86400000);
}

/** "Hàng đang về" whose expected date has passed (today is not overdue yet). */
export const isOverdue = (p: Pick<Part, 'status' | 'expectedAt'>, now = new Date()): boolean => {
  if (p.status !== 'ordered') return false;
  const d = daysUntil(p.expectedAt, now);
  return d !== null && d < 0;
};
