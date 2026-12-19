/**
 * Model photos from Wikipedia (page thumbnail, hosted on upload.wikimedia.org).
 * Pure helpers (URL building, response parsing, title matching) + one fetch function.
 * Everything network-related throws; callers (ImageQueue) decide how to degrade.
 */
import { fold, slugKey } from '../text.js';
import type { FetchFn } from './nhtsa.js';

export const IMAGE_USER_AGENT = 'GarageDo/1.1 (https://github.com/wwwxadieu/garage-do)';
export const IMAGE_TIMEOUT_MS = 8_000;
export const IMAGE_CREDIT = 'Wikipedia / Wikimedia Commons';
const UPLOAD_PREFIX = 'https://upload.wikimedia.org/';

export interface ModelImage {
  imageUrl: string;
  imageCredit: string;
  imageSourceUrl: string;
}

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

/** "Brand Model" for the search phrase; models that already start with a brand alias ("Vespa GTS") stand alone. */
export function searchName(brand: string, model: string): string {
  const m = cleanModel(model);
  const first = slugKey(m.split(/\s+/)[0] ?? '');
  if (brandAliases(brand).includes(first)) return m;
  return `${searchBrand(brand)} ${m}`;
}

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
    format: 'json',
    origin: '*',
  });
  return `https://en.wikipedia.org/w/api.php?${p.toString()}`;
}

const words = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
/** Numbers that identify a model (150 in "CB150R", 03 in "MT-03"); years are ignored. */
const numbers = (s: string) =>
  new Set(
    (fold(s).match(/\d+/g) ?? [])
      .map(Number)
      .filter((n) => !(n >= 1900 && n <= 2100)),
  );
/** Variant suffixes that Wikipedia usually folds into the base model's page. */
const OPTIONAL_TOKENS = new Set(['vva', 'abs', 'v2', 'v4', 'sx', 'rs', 'se', 'pro', 'alpha', 'rsx', 'icon']);

/**
 * Does a Wikipedia page title plausibly describe this exact model?
 * Requires the brand, rejects lists/disambiguation and conflicting model numbers (MT-03 ≠ MT-07).
 */
export function titleMatches(title: string, brand: string, model: string): boolean {
  const tf = fold(title);
  if (/disambiguation|^list of|^lists of/.test(tf)) return false;
  const tSlug = slugKey(title);
  const tWords = new Set(words(title));
  const aliases = brandAliases(brand);
  if (!aliases.some((a) => tSlug.includes(a))) return false;

  const m = cleanModel(model);
  // Model tokens, minus words that are just the brand.
  const brandWords = new Set(words(searchBrand(brand)));
  const mWords = words(m).filter((w) => !brandWords.has(w));
  const mSlug = mWords.join('');
  if (!mSlug) return false;
  // (a) whole model, punctuation-insensitive: "G 310 R" ⊂ "BMW G 310 R", "MT-15" ⊂ "Yamaha MT-15".
  if (tSlug.includes(mSlug) && mSlug.length >= 3) return true;

  // (b) word match, tolerant of trailing displacement/variant: "Air Blade 125" ↔ "Honda Air Blade".
  const mNums = numbers(m);
  const tNums = numbers(title);
  if (mNums.size && tNums.size && ![...mNums].some((n) => tNums.has(n))) return false;
  const required = mWords.filter((w) => /[a-z]/.test(w) && w.length >= 2 && !OPTIONAL_TOKENS.has(w));
  if (!required.length) return false;
  return required.every((w) => tWords.has(w) || [...tWords].some((tw) => tw.startsWith(w) && /^\d/.test(tw.slice(w.length))));
}

interface WikiPage {
  title?: unknown;
  index?: unknown;
  fullurl?: unknown;
  pageimage?: unknown;
  thumbnail?: { source?: unknown };
}

/** Parse a generator=search response and pick the first acceptable page with a thumbnail. */
export function pickImage(body: unknown, brand: string, model: string): ModelImage | null {
  const pages = (body as { query?: { pages?: unknown } } | null)?.query?.pages;
  if (!pages || typeof pages !== 'object') return null;
  const list = (Array.isArray(pages) ? pages : Object.values(pages)) as WikiPage[];
  list.sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0));
  for (const p of list) {
    if (typeof p?.title !== 'string' || !titleMatches(p.title, brand, model)) continue;
    const src = p.thumbnail?.source;
    if (typeof src !== 'string' || !src.startsWith(UPLOAD_PREFIX)) continue;
    // Skip logos/diagrams (usually SVG) — we want a photo of the bike.
    const file = typeof p.pageimage === 'string' ? p.pageimage : src;
    if (/\.svg(\b|$)|logo/i.test(file)) continue;
    const page = typeof p.fullurl === 'string' && p.fullurl.startsWith('https://en.wikipedia.org/')
      ? p.fullurl
      : `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`;
    return { imageUrl: src, imageCredit: IMAGE_CREDIT, imageSourceUrl: page };
  }
  return null;
}

/** Status codes that mean "try again later" rather than "no image". */
export class TransientImageError extends Error {}

/**
 * Look up one model. Resolves null when Wikipedia has nothing suitable;
 * throws (TransientImageError / network error) when we could not ask.
 */
export async function findModelImage(
  brand: string,
  model: string,
  fetchFn: FetchFn = fetch as unknown as FetchFn,
): Promise<ModelImage | null> {
  for (const q of searchQueries(brand, model)) {
    const res = await fetchFn(wikiSearchUrl(q), {
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
      headers: { accept: 'application/json', 'user-agent': IMAGE_USER_AGENT, 'api-user-agent': IMAGE_USER_AGENT },
    });
    if (!res.ok) throw new TransientImageError(`HTTP ${res.status}`);
    const hit = pickImage(await res.json(), brand, model);
    if (hit) return hit;
  }
  return null;
}
