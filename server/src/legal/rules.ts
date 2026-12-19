/**
 * Legal hints for modified parts (API.md v1.2 "GET /legal/rules").
 * Seed rules from the user-research fine table (Nghị định 168/2024/NĐ-CP, sửa đổi bởi NĐ 238/2026/NĐ-CP).
 * Pure module, no I/O — see rules.test.ts.
 */
import { fold } from '../text.js';
import type { Category } from '../quickadd/parse.js';

export const LEGAL_RISKS = ['none', 'low', 'high', 'unknown'] as const;
export type LegalRisk = (typeof LEGAL_RISKS)[number];

export interface LegalRule {
  key: string;
  title: string;
  risk: 'high' | 'low';
  article: string;
  who: 'Chủ xe' | 'Người điều khiển';
  fineMin: number;
  fineMax: number;
  extra: string | null;
  sourceUrl: string;
  keywords: string[];
  categories: Category[];
}

export const LEGAL_SOURCE_URL =
  'https://thuvienphapluat.vn/van-ban/Vi-pham-hanh-chinh/Decree-168-2024-ND-CP-penalties-of-administrative-violations-against-regulations-on-road-traffic-safety-643863.aspx?tab=1';

export const LEGAL_META = {
  updatedAt: '2026-12-19',
  source: 'Nghị định 168/2024/NĐ-CP (sửa đổi bởi NĐ 238/2026/NĐ-CP)',
  disclaimer: 'Thông tin tham khảo, không phải tư vấn pháp lý.',
} as const;

export const LEGAL_RULES: readonly LegalRule[] = [
  {
    key: 'structure_change',
    title:
      'Tự ý thay đổi khung, máy, hình dáng, kích thước, đặc tính (pô đổi kết cấu, lốp/vành sai cỡ, cắt đuôi, chế khung)',
    risk: 'high',
    article: 'Đ32 k8 điểm b',
    who: 'Chủ xe',
    fineMin: 4_000_000,
    fineMax: 6_000_000,
    extra: null,
    sourceUrl: LEGAL_SOURCE_URL,
    keywords: ['chế khung', 'cắt đuôi', 'đuôi cụt', 'lốp to', 'vành', 'mâm', 'độ máy', 'lên nòng', 'swingarm', 'gắp'],
    categories: ['suspension', 'wheels', 'engine', 'body'],
  },
  {
    key: 'exhaust',
    title: 'Pô không đạt quy chuẩn khí thải/tiếng ồn hoặc không có giảm thanh',
    risk: 'high',
    article: 'Đ14 k2 điểm d',
    who: 'Người điều khiển',
    fineMin: 2_000_000,
    fineMax: 3_000_000,
    extra: null,
    sourceUrl: LEGAL_SOURCE_URL,
    keywords: ['pô', 'po', 'ống xả', 'lon pô', 'cổ pô', 'tiêu pô'],
    categories: ['exhaust'],
  },
  {
    key: 'horn',
    title: 'Còi không đúng quy chuẩn',
    risk: 'high',
    article: 'Đ14 k2 điểm đ',
    who: 'Người điều khiển',
    fineMin: 2_000_000,
    fineMax: 3_000_000,
    extra: null,
    sourceUrl: LEGAL_SOURCE_URL,
    keywords: ['còi', 'kèn'],
    categories: ['electrical'],
  },
  {
    key: 'lights',
    title: 'Đèn chiếu sáng không đúng thiết kế, lắp đèn chiếu về phía sau, thiếu gương trái/xi nhan',
    risk: 'low',
    article: 'Đ14 k1',
    who: 'Người điều khiển',
    fineMin: 400_000,
    fineMax: 600_000,
    extra: null,
    sourceUrl: LEGAL_SOURCE_URL,
    keywords: ['đèn', 'bi cầu', 'led', 'xenon', 'trợ sáng', 'xi nhan', 'gương'],
    categories: ['electrical', 'controls'],
  },
  {
    key: 'light_sound_device',
    title: 'Lắp thiết bị âm thanh, ánh sáng gây mất trật tự ATGT',
    risk: 'high',
    article: 'Đ32 k3 điểm c',
    who: 'Chủ xe',
    fineMin: 800_000,
    fineMax: 1_000_000,
    extra: null,
    sourceUrl: LEGAL_SOURCE_URL,
    keywords: ['loa', 'đèn chớp', 'đèn nháy', 'stop nháy', 'đèn gầm'],
    categories: [],
  },
  {
    key: 'paint_color',
    title: 'Đổi màu sơn không đúng giấy đăng ký',
    risk: 'low',
    article: 'Đ32 k1 điểm a',
    who: 'Chủ xe',
    fineMin: 200_000,
    fineMax: 300_000,
    extra: null,
    sourceUrl: LEGAL_SOURCE_URL,
    keywords: ['sơn', 'đổi màu', 'dàn áo màu'],
    categories: ['body'],
  },
  {
    key: 'plate',
    title: 'Biển số sai vị trí, bị che, bẻ cong, sửa chữ số',
    risk: 'high',
    article: 'Đ14 k3 điểm b',
    who: 'Người điều khiển',
    fineMin: 4_000_000,
    fineMax: 6_000_000,
    extra: 'Trừ 6 điểm GPLX',
    sourceUrl: LEGAL_SOURCE_URL,
    keywords: ['biển số', 'pát biển', 'bảng số', 'che biển'],
    categories: [],
  },
];

const RULES_BY_KEY = new Map(LEGAL_RULES.map((r) => [r.key, r]));
export const legalRule = (key: string | null | undefined): LegalRule | undefined =>
  key ? RULES_BY_KEY.get(key) : undefined;
export const isLegalRuleKey = (key: unknown): key is string => typeof key === 'string' && RULES_BY_KEY.has(key);

/**
 * Only structure-related categories get a category-only hint (→ structure_change / unknown).
 * electrical (ắc quy, sạc, cầu chì…), exhaust (lọc gió shares the category), body (yên, ốp…), controls,
 * brakes, other → none unless a keyword matched.
 */
const CATEGORY_HINT: ReadonlySet<string> = new Set(['suspension', 'wheels', 'engine']);
/** Decals / stickers without a colour-change keyword → none. */
const DECAL_WORDS = ['tem', 'decal', 'đề can', 'sticker', 'tem dán', 'dán'];

const words = (s: string) => s.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const hasDiacritics = (w: string) => fold(w) !== w;

/**
 * Word match that is diacritic-aware: a word typed WITH diacritics must match exactly
 * ("đen" ≠ "đèn"), a word typed without diacritics matches the folded keyword ("po" = "pô", "den" = "đèn").
 */
function wordEq(nameWord: string, kwWord: string): boolean {
  if (nameWord === kwWord) return true;
  if (hasDiacritics(nameWord)) return false;
  return nameWord === fold(kwWord);
}

/** Index of the keyword (as a word sequence) in the name words, or -1. */
function findKeyword(nameWords: string[], keyword: string): number {
  const kw = words(keyword);
  if (!kw.length) return -1;
  outer: for (let i = 0; i + kw.length <= nameWords.length; i++) {
    for (let j = 0; j < kw.length; j++) if (!wordEq(nameWords[i + j], kw[j])) continue outer;
    return i;
  }
  return -1;
}

export interface LegalSuggestion {
  legalRuleKey: string | null;
  legalRisk: LegalRisk;
}

/**
 * Suggest a legal rule for a part.
 * 1. keyword match on the name (longest keyword wins, ties → rule order) → rule's risk;
 * 2. decal/tem words → none;
 * 3. structure categories (suspension, wheels, engine) → structure_change, risk "unknown" (rule kept as hint);
 * 4. otherwise none.
 */
export function suggestLegal(name: string, category: string): LegalSuggestion {
  const nameWords = words(name ?? '');
  let best: { rule: LegalRule; len: number } | null = null;
  for (const rule of LEGAL_RULES) {
    for (const kw of rule.keywords) {
      if (findKeyword(nameWords, kw) < 0) continue;
      const len = words(kw).length;
      if (!best || len > best.len) best = { rule, len };
    }
  }
  if (best) return { legalRuleKey: best.rule.key, legalRisk: best.rule.risk };
  if (DECAL_WORDS.some((w) => findKeyword(nameWords, w) >= 0)) return { legalRuleKey: null, legalRisk: 'none' };
  if (CATEGORY_HINT.has(category)) {
    const byCat = LEGAL_RULES.find((r) => (r.categories as string[]).includes(category));
    if (byCat) return { legalRuleKey: byCat.key, legalRisk: 'unknown' };
  }
  return { legalRuleKey: null, legalRisk: 'none' };
}

/** Σ over distinct rule keys (of parts with risk high) of the rule's fineMax. */
export function maxFine(highRuleKeys: Iterable<string | null>): number {
  let sum = 0;
  for (const k of new Set(highRuleKeys)) sum += legalRule(k)?.fineMax ?? 0;
  return sum;
}

export const legalRulesResponse = () => ({ ...LEGAL_META, rules: LEGAL_RULES });
