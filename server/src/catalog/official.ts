/**
 * v1.4 — model photos from the manufacturers' official sites (API.md "v1.4").
 *
 * Per brand a small config (OFFICIAL_SOURCES): where the product list is (sitemap or listing page),
 * which hosts its images may come from, and how to pick the image (og:image, or an <img> URL pattern).
 * About once a month each brand is crawled into `official_products` (title, product URL, image URL);
 * catalog models are then matched against that index locally (strict title matching) and get
 * image_kind = 'official'. Images are hotlinked (no bytes copied).
 *
 * Politeness: robots.txt respected (RFC 9309, our token "GarageDo"), one request at a time per host,
 * ≥ 2 s apart, our User-Agent, 10 s timeout, 5 MB page limit; 403/429/503 pause that host
 * (Retry-After, else 15 min doubling up to 24 h) and abort the brand's crawl (old index kept).
 * Each host has its own queue, so a slow brand never blocks Wikimedia or the other brands.
 */
import type { Sql } from '../db.js';
import { slugKey } from '../text.js';
import type { FetchLog } from './nhtsa.js';
import { cleanModel, hasBrand, phraseAt, searchBrand, titleMatches, words, type ModelImage } from './images.js';
import { IMAGE_USER_AGENT, parseRetryAfter, realClock, type Clock } from './wikimedia.js';
import { readCappedBytes } from './http-util.js';
export { readCappedBytes } from './http-util.js';

export const OFFICIAL_SPACING_MS = 2_000;
export const OFFICIAL_TIMEOUT_MS = 10_000;
export const OFFICIAL_RECRAWL_DAYS = 30;
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
const MAX_PRODUCTS = 400;
const ROBOTS_TTL_MS = 24 * 3600_000;
const BLOCK_BASE_MS = 15 * 60_000;
const BLOCK_MAX_MS = 24 * 3600_000;
const ROBOTS_TOKEN = 'garagedo';

// ------------------------------------------------------------------ config

export interface OfficialSource {
  /** Brand name as in SEED_BRANDS (matched by slug). */
  brand: string;
  /** Credit stored with the image. */
  credit: string;
  /** Where product pages are listed. `include` is tested on the absolute URL without query/hash. */
  discover: { kind: 'sitemap' | 'listing'; url: string; include: RegExp };
  /** Title used for matching: from the listing link, the page's first <h1>, or og:title. */
  title: 'listing' | 'h1';
  /** Text removed from titles (prices, site suffixes). */
  titleStrip?: RegExp;
  image: {
    /** Hosts the image URL may be on (https only). */
    hosts: string[];
    /** 'og' = og:image / twitter:image; otherwise the first <img> URL matching the pattern. */
    pick: 'og' | RegExp;
    /** Optional better variant of the picked URL, used only if a HEAD request says it exists. */
    rewrite?: [RegExp, string];
    /** Query parameters added to the image URL (CDN resizing). */
    params?: Record<string, string>;
  };
}

/**
 * Researched 2026-12-19 (see API.md v1.4 for the per-brand table). Only brands whose pages are
 * server-rendered, allowed by robots.txt, reachable without a browser and whose images load
 * hotlinked with no Referer. Others (Suzuki 403, Vespa/Piaggio bot wall, …) stay on Wikimedia.
 */
export const OFFICIAL_SOURCES: OfficialSource[] = [
  {
    brand: 'Honda',
    credit: 'Honda Việt Nam · ảnh chính hãng',
    discover: {
      kind: 'listing',
      url: 'https://www.honda.com.vn/xe-may/san-pham',
      include: /^https:\/\/www\.honda\.com\.vn\/xe-may\/san-pham\/[a-z0-9-]+$/,
    },
    title: 'listing',
    titleStrip: /\s*Giá từ:.*$/i,
    image: {
      hosts: ['cdn.honda.com.vn'],
      // 360° viewer frames: 0.png is the front view, 1.png a ¾ view (used when it exists).
      pick: /^https:\/\/cdn\.honda\.com\.vn\/motorbike-versions\/Image360\/.+\/0\.png$/,
      rewrite: [/\/0\.png$/, '/1.png'],
    },
  },
  {
    brand: 'Yamaha',
    credit: 'Yamaha Motor Việt Nam · ảnh chính hãng',
    discover: {
      kind: 'sitemap',
      url: 'https://yamaha-motor.com.vn/product-sitemap.xml',
      include: /^https:\/\/yamaha-motor\.com\.vn\/xe\/[a-z0-9-]+\/$/,
    },
    title: 'h1',
    image: { hosts: ['yamaha-motor.com.vn'], pick: 'og' },
  },
  {
    brand: 'Ducati',
    credit: 'Ducati · ảnh chính hãng',
    discover: {
      kind: 'sitemap',
      url: 'https://www.ducati.com/ww/en/sitemap-ww-en.xml',
      include: /^https:\/\/www\.ducati\.com\/ww\/en\/bikes\/[a-z0-9-]+\/[a-z0-9-]+$/,
    },
    title: 'h1',
    image: { hosts: ['images.ctfassets.net'], pick: 'og', params: { w: '640' } },
  },
];

// ------------------------------------------------------------------ robots.txt

export interface RobotsRules {
  allow: string[];
  disallow: string[];
}

/** RFC 9309 subset: groups for our token (else `*`), Allow/Disallow with `*` and `$`. */
export function parseRobots(txt: string, token = ROBOTS_TOKEN): RobotsRules {
  type Group = { agents: string[]; allow: string[]; disallow: string[] };
  const groups: Group[] = [];
  let cur: Group | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], allow: [], disallow: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' && val) cur.allow.push(val);
    if (key === 'disallow' && val) cur.disallow.push(val);
  }
  let mine = groups.filter((g) => g.agents.some((a) => a === token));
  if (!mine.length) mine = groups.filter((g) => g.agents.includes('*'));
  return { allow: mine.flatMap((g) => g.allow), disallow: mine.flatMap((g) => g.disallow) };
}

function ruleMatch(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp('^' + body.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
  return re.test(path);
}

/** Longest matching rule wins; Allow wins a tie; no match → allowed. `path` includes the query. */
export function robotsAllows(rules: RobotsRules, path: string): boolean {
  let best = -1;
  let allowed = true;
  for (const p of rules.allow) if (ruleMatch(p, path) && p.length >= best) [best, allowed] = [p.length, true];
  for (const p of rules.disallow) if (ruleMatch(p, path) && p.length > best) [best, allowed] = [p.length, false];
  return allowed;
}

// ------------------------------------------------------------------ HTTP per host

export type HttpFetch = (
  url: string,
  init: { method: string; signal: AbortSignal; headers: Record<string, string>; redirect: 'manual' },
) => Promise<{
  ok: boolean;
  status: number;
  url?: string;
  headers?: { get(name: string): string | null };
  /** When present, read incrementally so a body without Content-Length is still capped. */
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null;
  arrayBuffer?(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}>;

const MAX_REDIRECTS = 5;

/** Body as text, at most `max` bytes held in memory (stream cancelled past the cap). */
async function readCapped(res: Awaited<ReturnType<HttpFetch>>, max: number): Promise<{ text: string; over: boolean }> {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const t = await res.text();
    return { text: t.slice(0, max), over: t.length > max };
  }
  const { bytes, over } = await readCappedBytes(res, max);
  return { text: over ? '' : bytes.toString('utf8'), over };
}

function discard(res: Awaited<ReturnType<HttpFetch>>): void {
  try {
    res.body?.getReader().cancel().catch(() => undefined);
  } catch {
    /* already consumed */
  }
}

export class OfficialBlockedError extends Error {
  constructor(
    readonly host: string,
    reason: string,
  ) {
    super(`${host}: ${reason}`);
    this.name = 'OfficialBlockedError';
  }
}

export interface HostResponse {
  status: number;
  ok: boolean;
  text: string;
  contentType: string;
  /** Only for request(…, 'BYTES'). */
  bytes?: Buffer;
}

/** GET a page (text), HEAD, or GET image bytes (v1.5 thumbnails, capped at `maxBytes`). */
export type HostMethod = 'GET' | 'HEAD' | 'BYTES';

/** One host: serial requests ≥ spacing apart, robots.txt, pause on 403/429/503. */
export class HostClient {
  private chain: Promise<unknown> = Promise.resolve();
  private nextAt = 0;
  private strikes = 0;
  pausedUntil = 0;
  requests = 0;
  private robots: { rules: RobotsRules | null; at: number } | null = null;

  constructor(
    readonly origin: string,
    private opts: { fetch: HttpFetch; clock: Clock; spacingMs: number },
  ) {}

  /** GET (or HEAD) a URL on this host; throws OfficialBlockedError when we may not / cannot ask. */
  request(url: string, method: HostMethod = 'GET', maxBytes = MAX_PAGE_BYTES): Promise<HostResponse> {
    const p = this.chain.then(() => this.send(url, method, maxBytes));
    this.chain = p.catch(() => undefined);
    return p;
  }

  /**
   * One request; redirects are followed by hand (≤ 5 hops), each hop same-origin only, spaced like
   * any request and checked against robots.txt once the rules are loaded. Off-site hops are never sent.
   */
  private async raw(url: string, method: HostMethod, maxBytes = MAX_PAGE_BYTES): Promise<HostResponse & { retryAfter: number | null }> {
    const clock = this.opts.clock;
    let cur = url;
    for (let hop = 0; ; hop++) {
      const wait = Math.max(this.nextAt, this.pausedUntil) - clock.now();
      if (wait > 0) await clock.sleep(wait);
      this.requests++;
      let res: Awaited<ReturnType<HttpFetch>>;
      try {
        res = await this.opts.fetch(cur, {
          method: method === 'BYTES' ? 'GET' : method,
          redirect: 'manual',
          signal: AbortSignal.timeout(method === 'BYTES' ? OFFICIAL_TIMEOUT_MS * 3 : OFFICIAL_TIMEOUT_MS),
          headers: {
            'user-agent': IMAGE_USER_AGENT,
            accept: method === 'GET' ? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5' : 'image/*',
          },
        });
      } finally {
        this.nextAt = clock.now() + this.opts.spacingMs;
      }
      const host = new URL(this.origin).host;
      if (res.url && new URL(res.url).origin !== this.origin) {
        discard(res);
        throw new OfficialBlockedError(host, `redirected off-site to ${new URL(res.url).host}`);
      }
      const location = res.status >= 300 && res.status < 400 ? res.headers?.get('location') : null;
      if (location) {
        discard(res);
        const next = new URL(location, cur);
        if (next.origin !== this.origin) throw new OfficialBlockedError(host, `redirected off-site to ${next.host}`);
        if (hop + 1 > MAX_REDIRECTS) throw new OfficialBlockedError(host, 'too many redirects');
        if (this.robots?.rules && !robotsAllows(this.robots.rules, next.pathname + next.search)) {
          throw new OfficialBlockedError(host, `robots.txt disallows ${next.pathname}`);
        }
        cur = next.toString();
        continue;
      }
      const cap = method === 'BYTES' ? maxBytes : MAX_PAGE_BYTES;
      const len = Number(res.headers?.get('content-length') ?? 0);
      let text = '';
      let bytes: Buffer | undefined;
      let over = len > cap;
      if (method === 'HEAD' || over || (method === 'BYTES' && !res.ok)) discard(res);
      else if (method === 'BYTES') ({ bytes, over } = await readCappedBytes(res, cap));
      else ({ text, over } = await readCapped(res, cap));
      return {
        status: res.status,
        ok: res.ok && !over,
        text,
        bytes,
        contentType: res.headers?.get('content-type') ?? '',
        retryAfter: parseRetryAfter(res.headers?.get('retry-after'), clock.now()),
      };
    }
  }

  private block(reason: string, retryAfter: number | null): OfficialBlockedError {
    this.strikes++;
    const ms = retryAfter ?? Math.min(BLOCK_BASE_MS * 2 ** (this.strikes - 1), BLOCK_MAX_MS);
    this.pausedUntil = Math.max(this.pausedUntil, this.opts.clock.now() + ms);
    return new OfficialBlockedError(new URL(this.origin).host, reason);
  }

  private async allowed(path: string): Promise<boolean> {
    const now = this.opts.clock.now();
    if (!this.robots || now - this.robots.at > ROBOTS_TTL_MS) {
      let rules: RobotsRules | null;
      try {
        const r = await this.raw(`${this.origin}/robots.txt`, 'GET');
        if (r.status >= 500 || r.status === 429) throw this.block(`robots.txt HTTP ${r.status}`, r.retryAfter);
        // RFC 9309: 4xx = no rules; an HTML page served as robots.txt has no rules either.
        rules = r.ok ? parseRobots(r.text) : { allow: [], disallow: [] };
      } catch (e) {
        if (e instanceof OfficialBlockedError) throw e;
        throw this.block(`robots.txt unreachable (${(e as Error).message})`, null);
      }
      this.robots = { rules, at: now };
    }
    return robotsAllows(this.robots.rules!, path);
  }

  private async send(url: string, method: HostMethod, maxBytes = MAX_PAGE_BYTES): Promise<HostResponse> {
    const u = new URL(url);
    if (u.origin !== this.origin) throw new Error(`wrong host for ${url}`);
    if (!(await this.allowed(u.pathname + u.search))) throw new OfficialBlockedError(u.host, `robots.txt disallows ${u.pathname}`);
    let r;
    try {
      r = await this.raw(url, method, maxBytes);
    } catch (e) {
      if (e instanceof OfficialBlockedError) throw e;
      throw this.block(`network error (${(e as Error).message})`, null);
    }
    // A 403 on an S3-style CDN object just means "no such object"; on a page it means "go away".
    if ((r.status === 403 && method === 'GET') || r.status === 429 || r.status === 503) {
      throw this.block(`HTTP ${r.status}`, r.retryAfter);
    }
    if (r.status >= 500) throw this.block(`HTTP ${r.status}`, r.retryAfter);
    this.strikes = 0;
    return r;
  }
}

// ------------------------------------------------------------------ HTML / XML parsing

export function decodeEntities(s: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    }
    return named[e.toLowerCase()] ?? all;
  });
}

const text = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? '');
  }
  return out;
}

/** <meta property|name="key" content="…"> */
export function metaContent(html: string, key: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if ((a.property ?? a.name ?? '').toLowerCase() === key && a.content) return a.content.trim();
  }
  return null;
}

export function firstH1(html: string): string | null {
  const m = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const t = m ? text(m[1]) : '';
  return t || null;
}

/** Links of a listing page: absolute URL (no query/hash) + title (inner heading, else link text). */
export function listingLinks(html: string, base: string): { url: string; title: string }[] {
  const out: { url: string; title: string }[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attrs(`<a ${m[1]}>`).href?.trim();
    if (!href) continue;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    u.search = '';
    u.hash = '';
    const h = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(m[2]);
    out.push({ url: u.toString(), title: text(h ? h[1] : m[2]) });
  }
  return out;
}

/** <loc> entries of a sitemap (CDATA tolerated). */
export function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
}

/** Every image URL in src / data-src / srcset attributes, in document order (absolute). */
export function imageUrls(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const cands = [a.src, a['data-src'], a['data-lazy-src'], ...(`${a.srcset ?? ''},${a['data-srcset'] ?? ''}`.split(',').map((s) => s.trim().split(/\s+/)[0]))];
    for (const c of cands) {
      if (!c) continue;
      try {
        out.push(new URL(c, base).toString());
      } catch {
        /* ignore */
      }
    }
  }
  return out;
}

/** https only, host in the allowed list, no credentials/port; brand params added. */
export function cleanOfficialImageUrl(raw: string | null | undefined, src: OfficialSource): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
  if (!src.image.hosts.includes(u.hostname)) return null;
  if (/\.svg$/i.test(u.pathname) || /logo/i.test(u.pathname)) return null;
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
  for (const [k, v] of Object.entries(src.image.params ?? {})) u.searchParams.set(k, v);
  return u.toString();
}

export interface OfficialProduct {
  url: string;
  title: string;
  imageUrl: string | null;
}

/** Title + image of one product page (pure). */
export function parseProductPage(html: string, pageUrl: string, src: OfficialSource, listingTitle?: string): OfficialProduct {
  let title = src.title === 'listing' && listingTitle ? listingTitle : firstH1(html) ?? metaContent(html, 'og:title') ?? '';
  if (src.titleStrip) title = title.replace(src.titleStrip, '');
  title = title.replace(/\s+[-|–]\s+[^-|–]*$/, (s) => (/việt nam|vietnam|motor|official/i.test(s) ? '' : s)).trim();
  let image: string | null = null;
  if (src.image.pick === 'og') {
    image = cleanOfficialImageUrl(metaContent(html, 'og:image') ?? metaContent(html, 'twitter:image'), src);
  } else {
    const re = src.image.pick;
    image = cleanOfficialImageUrl(imageUrls(html, pageUrl).find((u) => re.test(u)), src);
  }
  return { url: pageUrl, title, imageUrl: image };
}

// ------------------------------------------------------------------ matching

/** Edition words on VN product pages that say nothing about the model. */
const EDITION_WORDS = new Set([
  'phien', 'ban', 'mau', 'moi', 'hoan', 'toan', 'tieu', 'chuan', 'cao', 'cap', 'dac', 'biet', 'gioi', 'han',
  'the', 'thao', 'new', 'all', 'my', 'standard', 'special', 'edition',
]);

/**
 * Best official product for a model, or null. Stricter than the Wikimedia matcher: besides
 * titleMatches, EVERY model word must be in the title ("Winner X" ≠ "WINNER R"), unless the
 * whole model appears as a phrase ("G 310 R" in "G310R"), and the title must start with the
 * model ("Blade" ≠ "Air Blade"). Among matches the title with the fewest
 * extra words wins ("Wave Alpha 110" over "Wave Alpha phiên bản cổ điển"), then site order.
 */
export function matchOfficial(brand: string, model: string, products: OfficialProduct[]): OfficialProduct | null {
  const brandWords = new Set(words(searchBrand(brand)));
  const mWords = words(cleanModel(model)).filter((w) => !brandWords.has(w));
  if (!mWords.length) return null;
  let best: { p: OfficialProduct; extra: number } | null = null;
  for (const p of products) {
    if (!p.imageUrl || !p.title) continue;
    const t = hasBrand(p.title, brand) ? p.title : `${searchBrand(brand)} ${p.title}`;
    if (!titleMatches(t, brand, model)) continue;
    const tw = words(t);
    const tSet = new Set(tw);
    if (!mWords.every((w) => tSet.has(w)) && phraseAt(tw, mWords.join('')) < 0) continue;
    // The title must START with the model (after the brand): "Blade" ≠ "Air Blade 160/125".
    const rest = tw.filter((w) => !brandWords.has(w));
    if (rest[0] !== mWords[0] && phraseAt(rest, mWords.join('')) !== 0) continue;
    const extra = tw.filter((w) => !mWords.includes(w) && !brandWords.has(w) && !EDITION_WORDS.has(w) && !/^(19|20)\d\d$/.test(w)).length;
    if (!best || extra < best.extra) best = { p, extra };
  }
  return best?.p ?? null;
}

// ------------------------------------------------------------------ crawl (network, no DB)

/** Crawl one brand into a product index. Throws OfficialBlockedError (index unchanged). */
export async function crawlBrand(
  src: OfficialSource,
  client: (origin: string) => HostClient,
  log?: FetchLog,
  isStopped: () => boolean = () => false,
): Promise<OfficialProduct[]> {
  const d = new URL(src.discover.url);
  const site = client(d.origin);
  const first = await site.request(src.discover.url);
  if (!first.ok) throw new OfficialBlockedError(d.host, `product list HTTP ${first.status}`);
  const seen = new Set<string>();
  const entries: { url: string; title?: string }[] = [];
  const raw =
    src.discover.kind === 'sitemap'
      ? sitemapLocs(first.text).map((url) => ({ url, title: undefined as string | undefined }))
      : listingLinks(first.text, src.discover.url);
  for (const e of raw) {
    let url: string;
    try {
      const u = new URL(e.url);
      u.search = '';
      u.hash = '';
      url = u.toString();
    } catch {
      continue;
    }
    if (!src.discover.include.test(url) || seen.has(url)) continue;
    seen.add(url);
    entries.push({ url, title: e.title || undefined });
    if (entries.length >= MAX_PRODUCTS) break;
  }
  const out: OfficialProduct[] = [];
  for (const e of entries) {
    if (isStopped()) throw new OfficialBlockedError(d.host, 'stopped');
    const page = await site.request(e.url);
    if (!page.ok) continue; // 404 / gone: skip that product
    const p = parseProductPage(page.text, e.url, src, e.title);
    if (p.imageUrl && src.image.rewrite) {
      const better = p.imageUrl.replace(src.image.rewrite[0], src.image.rewrite[1]);
      if (better !== p.imageUrl) {
        const img = new URL(better);
        try {
          const head = await client(img.origin).request(better, 'HEAD');
          if (head.ok && /^image\//i.test(head.contentType)) p.imageUrl = better;
        } catch (err) {
          if (!(err instanceof OfficialBlockedError)) throw err;
          // keep the verified original
        }
      }
    }
    if (p.title) out.push(p);
  }
  log?.info(`[official] ${src.brand}: ${out.length} products, ${out.filter((p) => p.imageUrl).length} with image`);
  return out;
}

// ------------------------------------------------------------------ service (DB)

export interface OfficialImagesOptions {
  enabled: boolean;
  fetch?: HttpFetch;
  clock?: Clock;
  spacingMs?: number;
  sources?: OfficialSource[];
  /** v1.5: called with the models that just got an official image (thumbnail warm-up). */
  onApplied?: (ids: string[]) => void;
}

export class OfficialImages {
  private hosts = new Map<string, HostClient>();
  private running: Promise<void> | null = null;
  private stopped = false;
  readonly sources: OfficialSource[];

  constructor(
    private sql: Sql,
    private log: FetchLog,
    private opts: OfficialImagesOptions,
  ) {
    this.sources = opts.sources ?? OFFICIAL_SOURCES;
  }

  get enabled(): boolean {
    return this.opts.enabled && !this.stopped;
  }

  /** The polite per-host client (shared by the crawl and the v1.5 thumbnail fetches). */
  client = (origin: string): HostClient => {
    let c = this.hosts.get(origin);
    if (!c) {
      c = new HostClient(origin, {
        fetch: this.opts.fetch ?? (fetch as unknown as HttpFetch),
        clock: this.opts.clock ?? realClock,
        spacingMs: this.opts.spacingMs ?? OFFICIAL_SPACING_MS,
      });
      this.hosts.set(origin, c);
    }
    return c;
  };

  /** Background: crawl brands whose index is older than 30 days, then match. Never throws. */
  start(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    if (!this.running) {
      this.running = this.crawlDue()
        .catch((e) => this.log.warn(`[official] ${String(e)}`))
        .finally(() => {
          this.running = null;
        });
    }
    return this.running;
  }

  stop(): void {
    this.stopped = true;
  }

  /** Crawl due brands in parallel (one queue per host) and apply each index when it is ready. */
  async crawlDue(): Promise<void> {
    await Promise.all(
      this.sources.map(async (src) => {
        const slug = slugKey(src.brand);
        const key = `official_crawl:${slug}`;
        const [meta] = await this.sql<{ value: string | null }[]>`SELECT value FROM catalog_meta WHERE key = ${key}`;
        const last = meta?.value ? Date.parse(meta.value) : 0;
        const now = (this.opts.clock ?? realClock).now();
        if (last && now - last < OFFICIAL_RECRAWL_DAYS * 24 * 3600_000) return;
        try {
          const products = await crawlBrand(src, this.client, this.log, () => this.stopped);
          if (!products.length) throw new Error('no products found (site layout changed?)');
          await this.saveIndex(slug, products, new Date(now).toISOString());
        } catch (e) {
          this.log.warn(`[official] ${src.brand}: crawl skipped — ${(e as Error).message}`);
          return;
        }
        await this.applyBrand(src);
      }),
    );
  }

  private async saveIndex(slug: string, products: OfficialProduct[], at: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      await tx`DELETE FROM official_products WHERE brand = ${slug}`;
      const rows = products.map((p, i) => ({ url: p.url, brand: slug, title: p.title, image_url: p.imageUrl, position: i }));
      for (let k = 0; k < rows.length; k += 200) {
        await tx`INSERT INTO official_products ${tx(rows.slice(k, k + 200))} ON CONFLICT (url) DO NOTHING`;
      }
      await tx`
        INSERT INTO catalog_meta (key, value) VALUES (${`official_crawl:${slug}`}, ${at})
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
    });
  }

  /** Match every model of every configured brand against the stored index (no network). */
  async applyAll(): Promise<number> {
    let n = 0;
    for (const src of this.sources) n += await this.applyBrand(src);
    return n;
  }

  /**
   * Official image for every model of the brand that matches a product. Overrides Wikimedia images
   * (upgrade); an existing official image is replaced only by another official match. Returns rows changed.
   */
  async applyBrand(src: OfficialSource): Promise<number> {
    const slug = slugKey(src.brand);
    const products = (
      await this.sql<{ url: string; title: string; image_url: string | null }[]>`
        SELECT url, title, image_url FROM official_products WHERE brand = ${slug} AND image_url IS NOT NULL ORDER BY position`
    ).map((r) => ({ url: r.url, title: r.title, imageUrl: cleanOfficialImageUrl(r.image_url, src) }));
    if (!products.length) return 0;
    const models = await this.sql<{ id: string; name: string; image_url: string | null; image_kind: string | null }[]>`
      SELECT m.id, m.name, m.image_url, m.image_kind FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE b.slug = ${slug}`;
    let changed = 0;
    const ids: string[] = [];
    for (const m of models) {
      const hit = matchOfficial(src.brand, m.name, products);
      // v1.6: a member's sample photo is never replaced by an automated source.
      if (m.image_kind === 'user') continue;
      if (!hit?.imageUrl || (m.image_kind === 'official' && m.image_url === hit.imageUrl)) continue;
      const img: ModelImage = { imageUrl: hit.imageUrl, imageCredit: src.credit, imageSourceUrl: hit.url };
      const res = await this.sql`
        UPDATE catalog_models SET image_url = ${img.imageUrl}, image_credit = ${img.imageCredit},
          image_source_url = ${img.imageSourceUrl}, image_kind = 'official', image_checked_at = now()
        WHERE id = ${m.id} AND image_kind IS DISTINCT FROM 'user'`;
      if (!res.count) continue; // a member set a photo meanwhile
      changed++;
      ids.push(m.id);
    }
    if (changed) this.log.info(`[official] ${src.brand}: ${changed} models got an official image`);
    if (ids.length) this.opts.onApplied?.(ids);
    return changed;
  }
}
