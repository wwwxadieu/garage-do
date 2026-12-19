/**
 * v1.5 — compressed copies of catalog model images (GET /catalog/models/:id/image?w=320|640|960).
 *
 * The server never takes a URL from the client: it reads the model's stored image_url, re-validates it
 * (https + host allowed for its kind), fetches the original through the polite client of its source
 * (official per-host queue / Wikimedia chain), resizes with sharp (fit inside, never upscale) to WebP
 * q72 without metadata, and caches the result in Postgres (image_cache, LRU, total ≈ 300 MB).
 * A cached row is valid only while its source_url equals the model's current image_url.
 * Concurrent requests for the same model+width share one job; the original download is shared by
 * all widths. Fetch/decode failures are remembered for 10 min (→ 502 at once).
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Sql } from '../db.js';
import { slugKey } from '../text.js';
import type { FetchLog } from './nhtsa.js';
import { cleanImageUrl } from './images.js';
import { OFFICIAL_SOURCES, cleanOfficialImageUrl, type OfficialSource } from './official.js';
import { realClock, type Clock } from './wikimedia.js';

export const THUMB_WIDTHS = [320, 640, 960] as const;
export type ThumbWidth = (typeof THUMB_WIDTHS)[number];
export const DEFAULT_THUMB_WIDTH: ThumbWidth = 640;
export const WEBP_QUALITY = 72;
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
/** Decoder limit: refuse images above 50 megapixels (decompression bombs). */
export const MAX_INPUT_PIXELS = 50_000_000;
export const CACHE_MAX_BYTES = 300 * 1024 * 1024;
export const NEGATIVE_TTL_MS = 10 * 60_000;
const ORIGINAL_MEMO_MS = 60_000;
const ORIGINAL_MEMO_MAX = 4;
const TOUCH_EVERY = '1 hour';
const WARM_MAX = 2000;
/** At most this many fetch+resize jobs run at once (small container); the rest wait in line. */
const MAX_PARALLEL_JOBS = 2;
/** Pending (running + waiting) jobs above this are refused with 503 instead of piling up. */
const MAX_PENDING_JOBS = 64;

// Low memory footprint on a small container: no libvips operation cache, 1 thread per image.
sharp.cache(false);
sharp.concurrency(1);

/** v1.6: 'user' = a member's sample photo stored in model_user_images (never fetched over the network). */
export type SourceKind = 'official' | 'wikimedia' | 'user';
/** Fetch the original bytes of a validated source URL (throws on any failure). */
export type SourceFetch = (url: string, kind: SourceKind, maxBytes: number) => Promise<Buffer>;

export class ThumbError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ThumbError';
  }
}

/** Short version of an image URL for cache-busting query strings (`v=`). */
export function imageVersion(url: string): string {
  return createHash('sha1').update(url).digest('hex').slice(0, 10);
}

/** API path clients append `&w=320|640|960` to; null when the model has no image. */
export function imageApiPath(modelId: string | null | undefined, imageUrl: string | null | undefined): string | null {
  return modelId && imageUrl ? `/catalog/models/${modelId}/image?v=${imageVersion(imageUrl)}` : null;
}

export function parseWidth(raw: unknown): ThumbWidth | null {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_THUMB_WIDTH;
  const n = typeof raw === 'string' && /^\d{3}$/.test(raw) ? Number(raw) : NaN;
  return (THUMB_WIDTHS as readonly number[]).includes(n) ? (n as ThumbWidth) : null;
}

/** Resize to WebP: fit inside `width` (never upscale), auto-rotate, strip metadata. */
export async function toWebp(input: Buffer, width: number): Promise<Buffer> {
  return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
    .rotate()
    .resize({ width, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY, effort: 4 })
    .toBuffer();
}

/**
 * Is the stored URL still acceptable for its kind? Official: https + a host of that brand's config.
 * Wikimedia (or legacy rows without kind): https on upload/thumb.wikimedia.org.
 */
export function validateSource(
  url: string,
  kind: string | null,
  brandSlug: string,
  sources: OfficialSource[] = OFFICIAL_SOURCES,
): SourceKind | null {
  if (kind === 'user') return isMemberMarker(url) ? 'user' : null;
  if (kind === 'official') {
    const src = sources.find((s) => slugKey(s.brand) === brandSlug);
    return src && cleanOfficialImageUrl(url, src) === url ? 'official' : null;
  }
  return cleanImageUrl(url) ? 'wikimedia' : null;
}

/** v1.6: internal image_url of a member photo: "member:<model id>:<token>" (new token per upload). */
export const MEMBER_MARKER_RE = /^member:[0-9a-f-]{36}:[0-9a-f]{16,64}$/;
export const isMemberMarker = (url: string | null | undefined): boolean => !!url && MEMBER_MARKER_RE.test(url);

export interface ImageThumbsOptions {
  fetchSource: SourceFetch;
  clock?: Clock;
  maxCacheBytes?: number;
  negativeTtlMs?: number;
  maxSourceBytes?: number;
  sources?: OfficialSource[];
}

export interface Thumb {
  bytes: Buffer;
  etag: string;
  /** imageVersion() of the source URL this copy was made from (route: immutable only if `v=` matches). */
  version: string;
}

export class ImageThumbs {
  private inflight = new Map<string, Promise<Thumb>>();
  private originals = new Map<string, Promise<Buffer>>();
  private memo = new Map<string, { at: number; bytes: Buffer }>();
  private negative = new Map<string, number>();
  private warmQueue: string[] = [];
  private warmSet = new Set<string>();
  private warming: Promise<void> | null = null;
  private stopped = false;
  private running = 0;
  private waiters: (() => void)[] = [];
  /** Counters for logs/tests. */
  readonly stats = { hits: 0, misses: 0, fetches: 0, failures: 0, evicted: 0 };

  constructor(
    private sql: Sql,
    private log: FetchLog,
    private opts: ImageThumbsOptions,
  ) {}

  private now(): number {
    return (this.opts.clock ?? realClock).now();
  }

  /** Cached or freshly made WebP for one model and width. Throws ThumbError (404 / 502). */
  async get(modelId: string, width: ThumbWidth): Promise<Thumb> {
    const [m] = await this.sql<{ image_url: string | null; image_kind: string | null; brand_slug: string }[]>`
      SELECT m.image_url, m.image_kind, b.slug AS brand_slug
      FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id WHERE m.id = ${modelId}`;
    if (!m) throw new ThumbError(404, 'not_found', 'Không tìm thấy mẫu xe');
    if (!m.image_url) throw new ThumbError(404, 'not_found', 'Mẫu xe chưa có ảnh');
    const url = m.image_url;
    const kind = validateSource(url, m.image_kind, m.brand_slug, this.opts.sources);
    if (!kind) throw new ThumbError(404, 'not_found', 'Nguồn ảnh không được phép');

    const [hit] = await this.sql<{ bytes: Buffer; etag: string }[]>`
      SELECT bytes, etag FROM image_cache WHERE model_id = ${modelId} AND width = ${width} AND source_url = ${url}`;
    if (hit) {
      this.stats.hits++;
      void this.sql`
        UPDATE image_cache SET last_used_at = now()
        WHERE model_id = ${modelId} AND width = ${width} AND last_used_at < now() - ${TOUCH_EVERY}::interval`.catch(() => undefined);
      return { bytes: Buffer.from(hit.bytes), etag: hit.etag, version: imageVersion(url) };
    }

    const negKey = `${modelId}|${url}`;
    const until = this.negative.get(negKey);
    if (until && until > this.now()) throw new ThumbError(502, 'image_unavailable', 'Không tải được ảnh gốc, thử lại sau');
    if (until) this.negative.delete(negKey);

    const key = `${modelId}|${width}|${url}`;
    let job = this.inflight.get(key);
    if (!job) {
      if (this.inflight.size >= MAX_PENDING_JOBS) throw new ThumbError(503, 'unavailable', 'Máy chủ đang bận, thử lại sau');
      job = this.make(modelId, width, url, kind).finally(() => this.inflight.delete(key));
      this.inflight.set(key, job);
    }
    return job;
  }

  private async make(modelId: string, width: ThumbWidth, url: string, kind: SourceKind): Promise<Thumb> {
    this.stats.misses++;
    let bytes: Buffer;
    await this.acquire();
    try {
      bytes = await toWebp(await this.original(url, kind), width);
    } catch (e) {
      this.stats.failures++;
      this.negative.set(`${modelId}|${url}`, this.now() + (this.opts.negativeTtlMs ?? NEGATIVE_TTL_MS));
      this.log.warn(`[thumbs] ${kind === 'user' ? 'member image' : new URL(url).host}: ${(e as Error).message}`);
      throw new ThumbError(502, 'image_unavailable', 'Không tải được ảnh gốc, thử lại sau');
    } finally {
      this.release();
    }
    const etag = `"${createHash('sha1').update(bytes).digest('hex').slice(0, 20)}"`;
    try {
      await this.sql`
        INSERT INTO image_cache (model_id, width, source_url, bytes, size, etag)
        VALUES (${modelId}, ${width}, ${url}, ${bytes}, ${bytes.length}, ${etag})
        ON CONFLICT (model_id, width) DO UPDATE SET source_url = EXCLUDED.source_url, bytes = EXCLUDED.bytes,
          size = EXCLUDED.size, etag = EXCLUDED.etag, created_at = now(), last_used_at = now()`;
      await this.evict();
    } catch (e) {
      this.log.warn(`[thumbs] cache write failed: ${String(e)}`); // still serve the image
    }
    return { bytes, etag, version: imageVersion(url) };
  }

  /** v1.6: run other sharp work (member uploads) in the same 2-slot semaphore as thumbnail jobs. */
  async withSlot<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.running < MAX_PARALLEL_JOBS) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((res) => this.waiters.push(res));
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next) next(); // hand the slot over
    else this.running--;
  }

  /** Original bytes, one download per URL shared by concurrent and back-to-back width requests. */
  private original(url: string, kind: SourceKind): Promise<Buffer> {
    const now = this.now();
    for (const [k, v] of this.memo) if (now - v.at > ORIGINAL_MEMO_MS) this.memo.delete(k);
    const m = this.memo.get(url);
    if (m) return Promise.resolve(m.bytes);
    let p = this.originals.get(url);
    if (!p) {
      this.stats.fetches++;
      p = (kind === 'user' ? this.memberBytes(url) : this.opts.fetchSource(url, kind, this.opts.maxSourceBytes ?? MAX_SOURCE_BYTES))
        .then((b) => {
          if (this.memo.size >= ORIGINAL_MEMO_MAX) this.memo.delete(this.memo.keys().next().value!);
          this.memo.set(url, { at: this.now(), bytes: b });
          // Free the buffer after the memo window even if no further request comes in.
          setTimeout(() => {
            if (this.memo.get(url)?.bytes === b) this.memo.delete(url);
          }, ORIGINAL_MEMO_MS).unref();
          return b;
        })
        .finally(() => this.originals.delete(url));
      this.originals.set(url, p);
    }
    return p;
  }

  /** v1.6: a member photo is resized from the bytes stored in Postgres (no external fetch). */
  private async memberBytes(marker: string): Promise<Buffer> {
    const [r] = await this.sql<{ bytes: Buffer }[]>`
      SELECT u.bytes FROM model_user_images u JOIN catalog_models m ON m.id = u.model_id
      WHERE m.image_url = ${marker} AND m.image_kind = 'user'`;
    if (!r) throw new Error('member image missing');
    return Buffer.from(r.bytes);
  }

  /** Drop least-recently-used rows until the cache fits the size cap. */
  async evict(): Promise<number> {
    const cap = this.opts.maxCacheBytes ?? CACHE_MAX_BYTES;
    const res = await this.sql`
      DELETE FROM image_cache c USING (
        SELECT model_id, width FROM (
          SELECT model_id, width,
                 sum(size) OVER (ORDER BY last_used_at DESC, created_at DESC, model_id, width) AS cum
          FROM image_cache) t
        WHERE t.cum > ${cap}) d
      WHERE c.model_id = d.model_id AND c.width = d.width`;
    this.stats.evicted += res.count;
    return res.count;
  }

  /** Background: make the 320 + 640 variants of these models, one model at a time. */
  warm(ids: Iterable<string>): void {
    if (this.stopped) return;
    for (const id of ids) {
      if (this.warmSet.has(id) || this.warmQueue.length >= WARM_MAX) continue;
      this.warmSet.add(id);
      this.warmQueue.push(id);
    }
    if (!this.warming && this.warmQueue.length) {
      this.warming = (async () => {
        while (!this.stopped && this.warmQueue.length) {
          const id = this.warmQueue.shift()!;
          this.warmSet.delete(id);
          for (const w of [320, 640] as const) {
            try {
              await this.get(id, w);
            } catch {
              break; // no image / unavailable: skip this model
            }
          }
        }
      })()
        .catch((e) => this.log.warn(`[thumbs] warm-up stopped: ${String(e)}`))
        .finally(() => {
          this.warming = null;
        });
    }
  }

  /** Resolves when the warm-up queue is empty (tests). */
  async warmIdle(): Promise<void> {
    while (this.warming) await this.warming;
  }

  stop(): void {
    this.stopped = true;
    this.warmQueue = [];
    this.warmSet.clear();
  }
}
