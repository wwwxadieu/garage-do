/**
 * Model photos from Wikimedia (API.md v1.1 + v1.3). Three passes, all through the polite
 * WikimediaClient (see wikimedia.ts):
 *   1. batch title lookup on en.wikipedia (≤ 50 candidate titles per request, many models at once);
 *   2. Wikimedia Commons file search, per model (licence-aware credit);
 *   3. en.wikipedia full-text search, per model (the v1.1 lookup).
 * Pure helpers (URL building, response parsing, title matching) are exported for tests.
 * All requests use `format=json&formatversion=2` (pages as an array, booleans as true).
 */
import { fold, slugKey } from '../text.js';
import { IMAGE_TITLE_ALIASES, SEED_BRANDS } from './seed.js';
import { TransientImageError } from './wikimedia.js';

export { IMAGE_USER_AGENT, IMAGE_TIMEOUT_MS, TransientImageError } from './wikimedia.js';
export const IMAGE_CREDIT = 'Wikipedia / Wikimedia Commons';
export const COMMONS_CREDIT = 'Wikimedia Commons';
export const WIKI_API = 'https://en.wikipedia.org/w/api.php';
export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
/** MediaWiki limit for `titles=` (non-bot clients). */
export const MAX_TITLES = 50;
/** Hosts Wikimedia serves images from (thumbnails moved to thumb.wikimedia.org in 2026). */
export const IMAGE_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
const COMMONS_PAGE_PREFIX = 'https://commons.wikimedia.org/';

export interface ModelImage {
  imageUrl: string;
  imageCredit: string;
  imageSourceUrl: string;
}

/** A model to look up (style decides whether a trailing displacement may be dropped). */
export interface ModelRef {
  id: string;
  brand: string;
  model: string;
  style?: string | null;
}

/** GET a JSON URL (WikimediaClient.getJson). Throws TransientImageError on trouble. */
export type GetJson = (url: string) => Promise<unknown>;

// ---------------------------------------------------------------- image URL

/**
 * Accept only https URLs on upload.wikimedia.org / thumb.wikimedia.org; drop utm_* tracking
 * parameters (the API appends ?utm_source=…&utm_campaign=api…). Returns the cleaned URL or null.
 */
export function cleanImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !IMAGE_HOSTS.has(u.hostname) || u.port || u.username || u.password) return null;
  for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
  u.hash = '';
  return u.toString().replace(/\?$/, '');
}

// ---------------------------------------------------------------- names

/** Brand as Wikipedia titles spell it ("BMW Motorrad" → "BMW"). */
export function searchBrand(brand: string): string {
  return brand.replace(/\s+Motorrad$/i, '').trim();
}

/** Slugs that may stand for the brand in a page title. */
export function brandAliases(brand: string): string[] {
  const b = searchBrand(brand);
  const out = new Set([slugKey(b), slugKey(b.split(/[\s-]+/)[0] ?? '')]);
  if (slugKey(b) === 'piaggio') out.add('vespa');
  out.delete('');
  return [...out];
}

/** Model name without parenthesised aliases: "MSX 125 (Grom)" → "MSX 125". */
export function cleanModel(model: string): string {
  return model.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

/** "Brand Model"; models that already start with a brand alias ("Vespa GTS") stand alone. */
export function searchName(brand: string, model: string): string {
  const m = cleanModel(model);
  const first = slugKey(m.split(/\s+/)[0] ?? '');
  if (brandAliases(brand).includes(first)) return m;
  return `${searchBrand(brand)} ${m}`;
}

/** Variant suffixes that Wikipedia usually folds into the base model's page. */
const OPTIONAL_TOKENS = new Set(['vva', 'abs', 'v2', 'v4', 'sx', 'rs', 'se', 'pro', 'alpha', 'rsx', 'icon']);

/**
 * Base name without trailing variant words, and — for scooters/underbones only, whose single
 * article covers every displacement — without a trailing displacement:
 * "Exciter 155 VVA" → "Exciter", "Air Blade 125" → "Air Blade", "Ninja 400" (sport) → null.
 * Returns null when nothing was dropped.
 */
export function baseModel(model: string, style?: string | null): string | null {
  const toks = cleanModel(model).split(/\s+/).filter(Boolean);
  const small = style === 'scooter' || style === 'underbone';
  let end = toks.length;
  while (end > 1) {
    const t = fold(toks[end - 1]);
    if (OPTIONAL_TOKENS.has(t) || (small && /^\d{2,3}$/.test(t))) end--;
    else break;
  }
  if (end === toks.length) return null;
  const rest = toks.slice(0, end).join(' ');
  return /[a-z]/i.test(rest) && slugKey(rest).length >= 3 ? rest : null;
}

/** Parenthesised alias as a title: ("Honda", "MSX 125 (Grom)") → "Honda Grom". */
function parentheticalTitles(brand: string, model: string): string[] {
  return [...model.matchAll(/\(([^)]+)\)/g)]
    .map((g) => g[1].trim())
    .filter((a) => slugKey(a).length >= 3)
    .map((a) => searchName(brand, a));
}

export interface Candidate {
  title: string;
  /** Curated alias: accepted without the brand+model word check. */
  trusted: boolean;
}

/** Candidate article titles for one model, most specific first (deduped). */
export function candidateTitles(brand: string, model: string, style?: string | null): Candidate[] {
  const name = searchName(brand, model);
  const out: Candidate[] = [
    { title: name, trusted: false },
    { title: `${name} (motorcycle)`, trusted: false },
    { title: `${name} (scooter)`, trusted: false },
  ];
  for (const t of IMAGE_TITLE_ALIASES[`${brand}|${model}`] ?? []) out.push({ title: t, trusted: true });
  for (const t of parentheticalTitles(brand, model)) out.push({ title: t, trusted: true });
  const base = baseModel(model, style);
  if (base) out.push({ title: searchName(brand, base), trusted: false });
  const seen = new Set<string>();
  return out.filter((c) => {
    const k = normTitle(c.title);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** MediaWiki title normalisation we rely on: underscores → spaces, first letter upper-case. */
export function normTitle(t: string): string {
  const s = t.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------- matching

export const words = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
/** Numbers that identify a model (150 in "CB150R", 03 in "MT-03"); years are ignored. */
export const numbers = (s: string) =>
  new Set(
    (fold(s).match(/\d+/g) ?? [])
      .map(Number)
      .filter((n) => !(n >= 1900 && n <= 2100)),
  );

/**
 * Index of the first title word where consecutive title words concatenate to exactly `slug`
 * (word-aligned, so "blade" is not found in "fireblade"); -1 if none. Returns the index
 * AFTER the phrase via `end` when given.
 */
export function phraseAt(tWords: string[], slug: string, end?: { at: number }): number {
  for (let i = 0; i < tWords.length; i++) {
    let acc = '';
    for (let j = i; j < tWords.length && acc.length < slug.length; j++) {
      acc += tWords[j];
      if (acc === slug) {
        if (end) end.at = j + 1;
        return i;
      }
    }
  }
  return -1;
}

export const isListOrDisambiguation = (title: string) => /disambiguation|^list of|^lists of/.test(fold(title));
export const hasBrand = (title: string, brand: string) => {
  const tSlug = slugKey(title);
  return brandAliases(brand).some((a) => tSlug.includes(a));
};

/**
 * Does a page/file title plausibly describe this exact model?
 * Requires the brand, rejects lists/disambiguation and conflicting model numbers (MT-03 ≠ MT-07).
 */
export function titleMatches(title: string, brand: string, model: string): boolean {
  if (isListOrDisambiguation(title)) return false;
  const tSlug = slugKey(title);
  const tWords = new Set(words(title));
  if (!hasBrand(title, brand)) return false;

  const m = cleanModel(model);
  // Model tokens, minus words that are just the brand.
  const brandWords = new Set(words(searchBrand(brand)));
  const mWords = words(m).filter((w) => !brandWords.has(w));
  const mSlug = mWords.join('');
  if (!mSlug) return false;
  // (a) whole model, punctuation-insensitive but word-aligned: "G 310 R" ⊂ "BMW G310R",
  // "MT-15" ⊂ "Yamaha MT-15"; "Blade" ⊄ "Fireblade".
  if (mSlug.length >= 3 && phraseAt(words(title), mSlug) >= 0) return true;

  // (b) word match, tolerant of trailing displacement/variant: "Air Blade 125" ↔ "Honda Air Blade".
  const mNums = numbers(m);
  const tNums = numbers(title);
  if (mNums.size && tNums.size && ![...mNums].some((n) => tNums.has(n))) return false;
  // Variant conflict: "Wave RSX" ≠ "Wave Alpha" (both variants are optional, but not interchangeable).
  const mOpt = mWords.filter((w) => OPTIONAL_TOKENS.has(w));
  const tOpt = [...tWords].filter((w) => OPTIONAL_TOKENS.has(w));
  if (mOpt.length && tOpt.length && !mOpt.some((w) => tWords.has(w))) return false;
  const required = mWords.filter((w) => /[a-z]/.test(w) && w.length >= 2 && !OPTIONAL_TOKENS.has(w));
  if (!required.length) return false;
  return required.every((w) => tWords.has(w) || [...tWords].some((tw) => tw.startsWith(w) && /^\d/.test(tw.slice(w.length))));
}

interface WikiPage {
  title?: unknown;
  index?: unknown;
  fullurl?: unknown;
  pageimage?: unknown;
  missing?: unknown;
  invalid?: unknown;
  pageprops?: { disambiguation?: unknown };
  thumbnail?: { source?: unknown };
}

const pageList = (body: unknown): WikiPage[] => {
  const pages = (body as { query?: { pages?: unknown } } | null)?.query?.pages;
  if (!pages || typeof pages !== 'object') return [];
  // formatversion=2 → array; formatversion=1 → object keyed by page id (accepted too).
  return (Array.isArray(pages) ? pages : Object.values(pages)).filter((p) => p && typeof p === 'object') as WikiPage[];
};

/** Thumbnail of an article page, or null (no image, foreign host, SVG/logo, disambiguation). */
function pageImage(p: WikiPage): ModelImage | null {
  if (typeof p.title !== 'string' || p.missing || p.invalid) return null;
  if (p.pageprops && 'disambiguation' in p.pageprops) return null;
  const src = cleanImageUrl(p.thumbnail?.source);
  if (!src) return null;
  // Skip logos/diagrams (usually SVG) — we want a photo of the bike.
  const file = typeof p.pageimage === 'string' ? p.pageimage : new URL(src).pathname;
  if (/\.svg(\b|$)|logo/i.test(file)) return null;
  const page = typeof p.fullurl === 'string' && p.fullurl.startsWith('https://en.wikipedia.org/')
    ? p.fullurl
    : `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`;
  return { imageUrl: src, imageCredit: IMAGE_CREDIT, imageSourceUrl: page };
}

// ---------------------------------------------------------------- pass 1: batch titles

export function batchTitlesUrl(titles: string[]): string {
  if (titles.length > MAX_TITLES) throw new Error(`at most ${MAX_TITLES} titles per request`);
  const p = new URLSearchParams({
    action: 'query',
    titles: titles.join('|'),
    prop: 'pageimages|info|pageprops',
    piprop: 'thumbnail|name',
    pithumbsize: '640',
    pilimit: String(MAX_TITLES),
    ppprop: 'disambiguation',
    inprop: 'url',
    redirects: '1',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
  });
  return `${WIKI_API}?${p.toString()}`;
}

/**
 * Parse one batch response: requested title → page image (or null when missing / no image).
 * Follows `query.normalized` then `query.redirects` (also chained) back to the page.
 */
export function parseBatch(body: unknown, requested: string[]): Map<string, { title: string; image: ModelImage | null } | null> {
  const q = (body as { query?: { normalized?: unknown; redirects?: unknown } } | null)?.query;
  const hop = (list: unknown) => {
    const m = new Map<string, string>();
    if (Array.isArray(list)) {
      for (const e of list as { from?: unknown; to?: unknown }[]) {
        if (typeof e?.from === 'string' && typeof e?.to === 'string') m.set(e.from, e.to);
      }
    }
    return m;
  };
  const normalized = hop(q?.normalized);
  const redirects = hop(q?.redirects);
  const pages = new Map<string, WikiPage>();
  for (const p of pageList(body)) if (typeof p.title === 'string') pages.set(p.title, p);
  const out = new Map<string, { title: string; image: ModelImage | null } | null>();
  for (const t of requested) {
    let cur = normalized.get(t) ?? t;
    for (let i = 0; i < 5 && redirects.has(cur); i++) cur = redirects.get(cur)!;
    const p = pages.get(cur);
    out.set(t, p && !p.missing && !p.invalid ? { title: cur, image: pageImage(p) } : null);
  }
  return out;
}

/** Pick the best accepted image per model from resolved candidate titles. */
export function chooseBatchImage(
  m: ModelRef,
  resolved: Map<string, { title: string; image: ModelImage | null } | null>,
): ModelImage | null {
  for (const c of candidateTitles(m.brand, m.model, m.style)) {
    const r = resolved.get(c.title);
    if (!r?.image) continue;
    if (isListOrDisambiguation(r.title) || !hasBrand(r.title, m.brand)) continue;
    if (c.trusted || titleMatches(r.title, m.brand, m.model)) return r.image;
  }
  return null;
}

/** Pass 1 for many models: ⌈titles / 50⌉ requests. Returns model id → image (hits only). */
export async function lookupBatch(get: GetJson, models: ModelRef[]): Promise<Map<string, ModelImage>> {
  const titles = [...new Set(models.flatMap((m) => candidateTitles(m.brand, m.model, m.style).map((c) => c.title)))];
  const resolved = new Map<string, { title: string; image: ModelImage | null } | null>();
  for (let k = 0; k < titles.length; k += MAX_TITLES) {
    const chunk = titles.slice(k, k + MAX_TITLES);
    for (const [t, r] of parseBatch(await get(batchTitlesUrl(chunk)), chunk)) resolved.set(t, r);
  }
  const out = new Map<string, ModelImage>();
  for (const m of models) {
    const img = chooseBatchImage(m, resolved);
    if (img) out.set(m.id, img);
  }
  return out;
}

// ---------------------------------------------------------------- pass 2: Commons file search

export function commonsSearchUrl(phrase: string): string {
  const p = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `"${phrase}" filetype:bitmap`,
    gsrlimit: '3',
    prop: 'imageinfo',
    iiprop: 'url|extmetadata|mime',
    iiextmetadatafilter: 'LicenseShortName',
    iiurlwidth: '640',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
  });
  return `${COMMONS_API}?${p.toString()}`;
}

/** Phrases for the Commons search: full name, then base name / parenthesised alias if different. */
export function commonsPhrases(brand: string, model: string, style?: string | null): string[] {
  const out = [searchName(brand, model)];
  const base = baseModel(model, style);
  if (base) out.push(searchName(brand, base));
  out.push(...parentheticalTitles(brand, model));
  return [...new Set(out)].slice(0, 2);
}

/** File names that are not a photo of the whole bike. */
const NOT_A_BIKE =
  /\b(logo|logos|engine|engines|dashboard|speedometer|odometer|emblem|badge|parts?|diagram|instrument|instruments|meter|headlight|headlamp|taillight|exhaust|muffler|wheel|rim|brake|key|manual|brochure|advert|advertisement|poster|sticker|decal)\b/;

/** Brands whose name in a file title means "not our bike" (besides the brand looked up). */
const KNOWN_BRANDS = [
  ...SEED_BRANDS.flatMap((b) => brandAliases(b.name)),
  'aprilia', 'bajaj', 'benelli', 'cfmoto', 'gpx', 'haojue', 'hero', 'husqvarna', 'kymco', 'lambretta',
  'lifan', 'loncin', 'modenas', 'mvagusta', 'peugeot', 'tvs', 'vinfast', 'yadea', 'zongshen', 'dayang',
  'italika', 'moto guzzi', 'motoguzzi', 'indian', 'buell', 'cagiva', 'gilera', 'derbi', 'keeway', 'daelim',
  'hyosung', 'mutt', 'brixton', 'zontes', 'voge', 'qjmotor', 'bmw', 'harley', 'ducati', 'triumph', 'ktm',
];
/** Words too generic to identify a model on their own. */
const GENERIC_WORDS = new Set([
  'sport', 'sports', 'street', 'scooter', 'classic', 'custom', 'super', 'special', 'standard', 'touring', 'tour',
  'adventure', 'cross', 'racing', 'naked', 'cruiser', 'city', 'deluxe', 'limited', 'edition', 'road', 'trail',
  'motorcycle', 'motorbike', 'bike', 'moto', 'scrambler', 'cafe', 'racer', 'urban', 'retro', 'new',
]);

/**
 * Commons only: a file title without any brand ("Future 125 FI.jpg") is accepted when it holds
 * ALL model tokens, the model has a distinctive word (≥ 4 letters, not generic), no other known
 * brand appears, and no model number conflicts.
 */
export function brandlessFileMatches(title: string, brand: string, model: string): boolean {
  if (isListOrDisambiguation(title)) return false;
  const tSlug = slugKey(title);
  const tWords = new Set(words(title));
  if (hasBrand(title, brand)) return false; // has our brand → the normal matcher decides
  for (const b of KNOWN_BRANDS) {
    const k = slugKey(b);
    if (k.length >= 5 ? tSlug.includes(k) : tWords.has(k)) return false;
  }
  const brandWords = new Set(words(searchBrand(brand)));
  const mWords = words(cleanModel(model)).filter((w) => !brandWords.has(w));
  if (!mWords.length || !mWords.some((w) => /^[a-z]{4,}$/.test(w) && !GENERIC_WORDS.has(w))) return false;
  const mNums = numbers(model);
  const tNums = numbers(title);
  if (mNums.size && tNums.size && ![...mNums].some((n) => tNums.has(n))) return false;
  if (!mWords.every((w) => tWords.has(w))) return false;
  // Without a brand the file name must START with the model (after an optional year) and the
  // model must not continue with another name word: "Future 125 FI" / "Winner X 2022 Hanoi" ok;
  // "Vision Express store", "Back to the Future 125" rejected.
  const tList = words(title);
  let start = 0;
  while (start < tList.length && /^(19|20)\d\d$/.test(tList[start])) start++;
  const end = { at: -1 };
  if (phraseAt(tList.slice(start), mWords.join(''), end) !== 0) return false;
  const next = tList[start + end.at];
  return next === undefined || /^\d/.test(next) || OPTIONAL_TOKENS.has(next) || BRANDLESS_NEXT_OK.has(next);
}

/** Words that may follow the model in a brand-less file name ("Future 125 FI", "Vision in Hanoi"). */
const BRANDLESS_NEXT_OK = new Set(['fi', 'i', 'in', 'at', 'on', 'motorcycle', 'motorbike', 'scooter', 'bike']);

interface CommonsPage {
  title?: unknown;
  index?: unknown;
  imageinfo?: {
    thumburl?: unknown;
    url?: unknown;
    descriptionurl?: unknown;
    mime?: unknown;
    extmetadata?: { LicenseShortName?: { value?: unknown } };
  }[];
}

/** "File:Honda_Wave Alpha 2017.jpg" → "Honda Wave Alpha 2017". */
export function fileBaseName(title: string): string {
  return title.replace(/^File:/i, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ').trim();
}

/** Licence short name as plain text (extmetadata values may carry HTML). */
function licence(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return s && s.length <= 60 ? s : null;
}

/** Parse a Commons generator=search response: first acceptable JPEG/PNG photo of this model. */
export function pickCommonsImage(body: unknown, brand: string, model: string): ModelImage | null {
  const list = pageList(body) as CommonsPage[];
  list.sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0));
  for (const p of list) {
    if (typeof p.title !== 'string') continue;
    const name = fileBaseName(p.title);
    if (NOT_A_BIKE.test(fold(name).replace(/[_-]/g, ' '))) continue;
    if (!titleMatches(name, brand, model) && !brandlessFileMatches(name, brand, model)) continue;
    const ii = Array.isArray(p.imageinfo) ? p.imageinfo[0] : undefined;
    if (!ii) continue;
    if (ii.mime !== 'image/jpeg' && ii.mime !== 'image/png') continue;
    const thumb = cleanImageUrl(ii.thumburl);
    if (!thumb) continue;
    const desc = ii.descriptionurl;
    if (typeof desc !== 'string' || !desc.startsWith(COMMONS_PAGE_PREFIX)) continue;
    const lic = licence(ii.extmetadata?.LicenseShortName?.value);
    return { imageUrl: thumb, imageCredit: lic ? `${COMMONS_CREDIT} · ${lic}` : COMMONS_CREDIT, imageSourceUrl: desc };
  }
  return null;
}

/** Pass 2 for one model (1–2 requests). */
export async function lookupCommons(get: GetJson, m: ModelRef): Promise<ModelImage | null> {
  for (const phrase of commonsPhrases(m.brand, m.model, m.style)) {
    const hit = pickCommonsImage(await get(commonsSearchUrl(phrase)), m.brand, m.model);
    if (hit) return hit;
  }
  return null;
}

// ---------------------------------------------------------------- pass 3: Wikipedia search

/** Search queries tried in order: exact phrase first, then loose. */
export function searchQueries(brand: string, model: string): string[] {
  const name = searchName(brand, model);
  return [`"${name}" motorcycle`, `${name} motorcycle`];
}

export function wikiSearchUrl(query: string): string {
  const p = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: query,
    gsrlimit: '3',
    prop: 'pageimages|info',
    piprop: 'thumbnail|name',
    pithumbsize: '640',
    inprop: 'url',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
  });
  return `${WIKI_API}?${p.toString()}`;
}

/** Parse a generator=search response and pick the first acceptable page with a thumbnail. */
export function pickImage(body: unknown, brand: string, model: string): ModelImage | null {
  const list = pageList(body);
  list.sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0));
  for (const p of list) {
    if (typeof p.title !== 'string' || !titleMatches(p.title, brand, model)) continue;
    const img = pageImage(p);
    if (img) return img;
  }
  return null;
}

/** Pass 3 for one model (1–2 requests). */
export async function lookupSearch(get: GetJson, m: ModelRef): Promise<ModelImage | null> {
  for (const q of searchQueries(m.brand, m.model)) {
    const hit = pickImage(await get(wikiSearchUrl(q)), m.brand, m.model);
    if (hit) return hit;
  }
  return null;
}

/** Passes 2 + 3 for one model. Throws TransientImageError when Wikimedia could not be asked. */
export async function lookupOne(get: GetJson, m: ModelRef): Promise<ModelImage | null> {
  return (await lookupCommons(get, m)) ?? (await lookupSearch(get, m));
}

/** Kept for callers that only need to recognise the error class. */
export const isTransient = (e: unknown): e is TransientImageError => e instanceof TransientImageError;
