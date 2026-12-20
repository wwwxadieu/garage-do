/**
 * Quick-add parser: turns one line of Vietnamese shorthand into a part draft.
 *
 *   "Gương gù 350k shop ABC"        → { name: "Gương gù", price: 350000, shop: "ABC", category: "controls" }
 *   "Pô SC Project 4tr5 @Hùng Motor đã lắp"
 *   "Phuộc YSS 1,5 triệu tại Shop2Banh đã mua"
 *
 * Pure function, no I/O — see parse.test.ts.
 */

export const CATEGORIES = [
  'exhaust',
  'suspension',
  'brakes',
  'wheels',
  'controls',
  'electrical',
  'body',
  'engine',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];
/** v1.7 order: planned → ordered (Hàng đang về) → bought → installed → sold (Đã bán). */
export const PART_STATUSES = ['planned', 'ordered', 'bought', 'installed', 'sold'] as const;
export type PartStatus = (typeof PART_STATUSES)[number];

export interface QuickAddResult {
  name: string;
  price: number;
  quantity: number;
  shop: string | null;
  status: PartStatus;
  category: Category;
  /** v1.2: "công 200k" / "tiền công 200k" → tiền công lắp (VND). */
  laborCost: number;
}

// Unicode-aware "word" boundaries (JS \b is ASCII-only).
const L = '(?<![\\p{L}\\p{N}])';
const R = '(?![\\p{L}\\p{N}])';

const re = (src: string) => new RegExp(src, 'iu');

// ---------- status ----------
const STATUS_PATTERNS: [RegExp, PartStatus][] = [
  [re(`${L}(?:đã|da)\\s+(?:lắp|lap|gắn|gan|độ|do|thay)(?:\\s+(?:rồi|roi|xong))?${R}`), 'installed'],
  [re(`${L}(?:lắp|lap|gắn|gan)\\s+(?:rồi|roi|xong)${R}`), 'installed'],
  // v1.7: sold / ordered ("đang về") come before "đã mua" (an ordered item is paid but not here yet).
  [re(`${L}(?:đã|da)\\s+(?:bán|ban|pass|thanh\\s+lý|thanh\\s+ly)(?:\\s+(?:rồi|roi))?${R}`), 'sold'],
  [re(`${L}(?:bán|ban)\\s+(?:rồi|roi)${R}`), 'sold'],
  [re(`${L}(?:hàng\\s+|hang\\s+)?(?:đang|dang)\\s+(?:về|ve|ship|giao)${R}`), 'ordered'],
  [re(`${L}chờ\\s+(?:hàng|ship)${R}`), 'ordered'],
  [re(`${L}(?:đã|da)\\s+(?:đặt|dat|order|chốt\\s+đơn|chot\\s+don)(?:\\s+(?:hàng|hang|rồi|roi))?${R}`), 'ordered'],
  [re(`${L}(?:đặt|dat|order)\\s+(?:rồi|roi)${R}`), 'ordered'],
  [re(`${L}(?:đã|da)\\s+(?:mua|có|co)(?:\\s+(?:rồi|roi))?${R}`), 'bought'],
  [re(`${L}(?:mua)\\s+(?:rồi|roi)${R}`), 'bought'],
  [re(`${L}(?:chưa|chua)\\s+(?:mua|lắp|lap)${R}`), 'planned'],
];

// ---------- price ----------
// Order matters: millions first, then thousands, then plain VND amounts.
const MILLION = re(
  `${L}(\\d+(?:[.,]\\d+)?)\\s*(?:tr|triệu|trieu|củ|cu|m)(?:\\s*(\\d{1,3}))?${R}`,
);
const THOUSAND = re(`${L}(\\d+(?:[.,]\\d+)?)\\s*(?:k|nghìn|nghin|ngàn|ngan|ng)${R}`);
const VND_EXPLICIT = re(`${L}(\\d{1,3}(?:[.,]\\d{3})+|\\d+)\\s*(?:đ|vnd|vnđ|dong|đồng|d)${R}`);
const VND_GROUPED = re(`${L}(\\d{1,3}(?:[.,]\\d{3})+)${R}`);
const VND_BARE = re(`${L}(\\d{5,})${R}`); // ≥ 10.000 without unit = VND

const toFloat = (s: string) => Number(s.replace(',', '.'));

const PRICE_REGEXES = [MILLION, THOUSAND, VND_EXPLICIT, VND_GROUPED, VND_BARE];
const ANCHORED = PRICE_REGEXES.map((r) => new RegExp(`^(?:${r.source})`, r.flags));

/** First price by format priority (millions, thousands, explicit VND, grouped, bare). `anchored` = must start at 0. */
function findPrice(text: string, anchored = false): { value: number; match: RegExpExecArray } | null {
  const [mil, th, exp, grp, bare] = anchored ? ANCHORED : PRICE_REGEXES;
  let m = mil.exec(text);
  if (m) {
    let v = toFloat(m[1]) * 1_000_000;
    if (m[2]) v += Number('0.' + m[2]) * 1_000_000; // 1tr2 = 1.2tr, 1tr25 = 1.25tr
    return { value: Math.round(v), match: m };
  }
  m = th.exec(text);
  if (m) return { value: Math.round(toFloat(m[1]) * 1000), match: m };
  m = exp.exec(text);
  if (m) return { value: Number(m[1].replace(/[.,]/g, '')), match: m };
  m = grp.exec(text);
  if (m) return { value: Number(m[1].replace(/[.,]/g, '')), match: m };
  m = bare.exec(text);
  if (m) return { value: Number(m[1]), match: m };
  return null;
}

// ---------- labor (v1.2) ----------
// "công 200k", "tiền công 200k", "công lắp 150k", "tien cong: 1tr" — the marker must be followed by a price.
const LABOR_MARKER = re(`${L}(?:(?:tiền|tien)\\s+)?(?:công|cong)(?:\\s+(?:lắp|lap|thợ|tho))?\\s*:?\\s*`);

function findLabor(text: string): { value: number; start: number; end: number } | null {
  const g = new RegExp(LABOR_MARKER.source, 'giu');
  let m: RegExpExecArray | null;
  while ((m = g.exec(text))) {
    const after = text.slice(m.index + m[0].length);
    const p = findPrice(after, true);
    if (p) {
      return { value: p.value, start: m.index, end: m.index + m[0].length + p.match[0].length };
    }
    if (m[0].length === 0) g.lastIndex++;
  }
  return null;
}

// ---------- quantity ----------
const QUANTITY = re(`${L}(?:x|×|sl\\s*:?\\s*)(\\d{1,3})${R}|${L}(\\d{1,3})\\s*(?:cái|cai|chiếc|chiec|bộ|bo|cặp|cap)${R}`);

// ---------- shop ----------
// "shop ABC", "tại ABC", "ở ABC", "@ABC" — the earliest marker wins and takes the rest of the line.
const SHOP_MARKER = re(`(?:${L}(?:shop|tại|ở)\\s+|@\\s*)`);

// ---------- category ----------
// Keyword lists; the keyword that appears EARLIEST in the name decides the category.
const CATEGORY_KEYWORDS: [Category, string[]][] = [
  ['exhaust', ['pô', 'lọc gió', 'loc gio', 'cổ pô', 'ống xả', 'ong xa', 'hút gió', 'hut gio', 'exhaust']],
  ['suspension', ['phuộc', 'phuoc', 'giảm xóc', 'giam xoc', 'gắp', 'gap', 'khung', 'ty phuộc']],
  ['brakes', ['đĩa', 'heo', 'thắng', 'thang', 'phanh', 'bố', 'má phanh', 'dây dầu', 'day dau', 'abs']],
  ['wheels', ['lốp', 'lop', 'vỏ', 'mâm', 'mam', 'vành', 'vanh', 'niềng', 'nieng', 'căm', 'cam xe']],
  ['controls', ['tay', 'gương', 'guong', 'kính', 'bao tay', 'tay thắng', 'gác chân', 'gac chan', 'ghi đông', 'ghi dong', 'cùm', 'cum']],
  ['electrical', ['đèn', 'den', 'xi nhan', 'xinhan', 'còi', 'coi', 'bi cầu', 'bi cau', 'led', 'ắc quy', 'ac quy', 'sạc', 'sac', 'camera', 'định vị', 'dinh vi']],
  ['body', ['dàn áo', 'dan ao', 'sơn', 'son', 'đuôi', 'duoi', 'dè', 'ốp', 'op', 'tem', 'yên', 'yen', 'mão', 'mao', 'kính chắn gió', 'carbon', 'baga']],
  ['engine', ['nồi', 'noi', 'côn', 'bugi', 'ecu', 'xy lanh', 'xi lanh', 'xylanh', 'piston', 'trục cam', 'truc cam', 'nhông', 'nhong', 'sên', 'sen', 'dĩa', 'nhớt', 'nhot', 'kim phun', 'turbo', 'bình xăng con', 'chế hòa khí']],
];

const CATEGORY_REGEXES: { category: Category; regex: RegExp }[] = CATEGORY_KEYWORDS.flatMap(([category, words]) =>
  words.map((w) => ({
    category,
    regex: new RegExp(`${L}${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}${R}`, 'iu'),
  })),
);

export function guessCategory(text: string): Category {
  let best: { category: Category; index: number; length: number } | null = null;
  for (const { category, regex } of CATEGORY_REGEXES) {
    const m = regex.exec(text);
    if (!m) continue;
    // Earliest wins; on tie the longer keyword wins ("tay thắng" over "tay").
    if (!best || m.index < best.index || (m.index === best.index && m[0].length > best.length)) {
      best = { category, index: m.index, length: m[0].length };
    }
  }
  return best?.category ?? 'other';
}

const cut = (s: string, m: RegExpExecArray) => s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
const tidy = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—,;:|/.+]+|[\s\-–—,;:|/.+]+$/gu, '')
    .trim();

export function parseQuickAdd(input: string): QuickAddResult {
  let text = ` ${input.normalize('NFC').replace(/\s+/g, ' ').trim()} `;

  // 1. status keywords anywhere
  // Every status phrase is removed from the text; the furthest one wins (sold > installed > bought > ordered > planned).
  const rank: Record<PartStatus, number> = { planned: 0, ordered: 1, bought: 2, installed: 3, sold: 4 };
  let status: PartStatus = 'planned';
  for (const [pattern, st] of STATUS_PATTERNS) {
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text))) {
      if (rank[st] > rank[status]) status = st;
      text = cut(text, m);
    }
  }

  // 1b. labor cost ("công 200k") — removed before shop/price so it is never taken as the part price
  let laborCost = 0;
  const lm = findLabor(text);
  if (lm) {
    laborCost = lm.value;
    text = text.slice(0, lm.start) + ' ' + text.slice(lm.end);
  }

  // 2. shop: earliest marker takes the rest of the line (price may sit inside the tail: handled below)
  let shop: string | null = null;
  const sm = SHOP_MARKER.exec(text);
  let tail = '';
  if (sm) {
    tail = text.slice(sm.index + sm[0].length);
    text = text.slice(0, sm.index);
  }

  // 3. price: look in the main text first, then in the shop tail ("Gương gù shop ABC 350k")
  let price = 0;
  let p = findPrice(text);
  if (p) {
    price = p.value;
    text = cut(text, p.match);
  } else if (tail) {
    p = findPrice(tail);
    if (p) {
      price = p.value;
      tail = cut(tail, p.match);
    }
  }

  // 4. quantity
  let quantity = 1;
  const qm = QUANTITY.exec(text);
  if (qm) {
    const q = Number(qm[1] ?? qm[2]);
    if (q >= 1) {
      quantity = q;
      text = cut(text, qm);
    }
  }

  if (sm) {
    const s = tidy(tail);
    shop = s.length ? s.slice(0, 120) : null;
  }

  const name = tidy(text).slice(0, 200);
  return { name, price, quantity, shop, status, category: guessCategory(name), laborCost };
}
