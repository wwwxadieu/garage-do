import type { Sql } from '../db.js';
import { fold, slugKey } from '../text.js';
import { SEED_BRANDS } from './seed.js';
import { fetchMakeModels, mapLimit, type FetchFn, type FetchLog } from './nhtsa.js';
import { classifyStyle } from './style.js';
import { ImageQueue } from './image-queue.js';
import { OfficialImages, type HttpFetch } from './official.js';
import { ImageThumbs, type SourceFetch } from './thumbs.js';

export const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const MANUAL_REFRESH_MIN_GAP_MS = 10 * 60 * 1000;
const FETCH_CONCURRENCY = 3;

export interface CatalogStatus {
  updatedAt: string | null;
  source: string;
  brandCount: number;
  modelCount: number;
  /** v1.3: models that have an image. */
  imageCount: number;
  /** v1.3: models whose image lookup is done (found or not found). */
  imageChecked: number;
  /** v1.4: models whose image comes from the manufacturer's site. */
  officialImageCount: number;
  /** v1.6: models whose image is a member's sample photo. */
  userImageCount: number;
}

/** Dedupe key for a model inside a brand: ignores case, diacritics, punctuation and a leading brand word. */
export function modelKey(brandName: string, modelName: string): string {
  const folded = fold(modelName);
  const prefixes = [fold(brandName), ...fold(brandName).split(' '), 'vespa'];
  for (const p of prefixes) {
    if (p && folded.startsWith(p + ' ') && folded.length > p.length + 1) return slugKey(folded.slice(p.length + 1));
  }
  return slugKey(folded);
}

export class CatalogService {
  private inflight: Promise<CatalogStatus> | null = null;
  private lastManual = 0;
  private timer: NodeJS.Timeout | null = null;
  /** Background Wikipedia image lookups (API.md v1.1). */
  readonly images: ImageQueue;
  /** v1.4: official manufacturer images (crawled ≈ monthly, matched locally). */
  readonly official: OfficialImages;
  /** v1.5: resized WebP copies served by GET /catalog/models/:id/image. */
  readonly thumbs: ImageThumbs;

  constructor(
    private sql: Sql,
    private log: FetchLog,
    private opts: {
      live: boolean;
      fetchFn?: FetchFn;
      /** Image lookups; default = `live`. */
      images?: boolean;
      imageFetchFn?: FetchFn;
      imageSpacingMs?: number;
      imageBackoffBaseMs?: number;
      /** Official-site crawling; default = image lookups enabled. */
      official?: boolean;
      officialFetch?: HttpFetch;
      officialSpacingMs?: number;
      /** v1.5: override how originals are downloaded (tests); default = the polite clients. */
      thumbFetch?: SourceFetch;
      /** v1.5: pre-make 320/640 variants in the background (default = image lookups enabled). */
      thumbWarm?: boolean;
    } = { live: true },
  ) {
    const warm = (ids: string[]) => {
      if (opts.thumbWarm ?? opts.images ?? opts.live) this.thumbs.warm(ids);
    };
    this.images = new ImageQueue(sql, log, {
      onFound: (id) => warm([id]),
      enabled: opts.images ?? opts.live,
      fetchFn: opts.imageFetchFn,
      spacingMs: opts.imageSpacingMs,
      backoffBaseMs: opts.imageBackoffBaseMs,
    });
    this.official = new OfficialImages(sql, log, {
      enabled: opts.official ?? opts.images ?? opts.live,
      fetch: opts.officialFetch,
      spacingMs: opts.officialSpacingMs,
      onApplied: warm,
    });
    this.thumbs = new ImageThumbs(sql, log, { fetchSource: opts.thumbFetch ?? this.fetchOriginal });
  }

  /**
   * Original image bytes through the polite client of its source. Fails fast while that source is
   * paused (rate limit / block) instead of making an HTTP request wait for minutes.
   */
  private fetchOriginal: SourceFetch = async (url, kind, maxBytes) => {
    if (kind === 'official') {
      const host = this.official.client(new URL(url).origin);
      if (host.pausedUntil > Date.now()) throw new Error('source host paused');
      const r = await host.request(url, 'BYTES', maxBytes);
      if (!r.ok || !r.bytes) throw new Error(`HTTP ${r.status}`);
      if (r.contentType && !/^image\//i.test(r.contentType)) throw new Error(`not an image (${r.contentType})`);
      return r.bytes;
    }
    if (this.images.client.paused) throw new Error('Wikimedia paused');
    return this.images.client.getBytes(url, maxBytes);
  };

  async status(): Promise<CatalogStatus> {
    const [meta] = await this.sql<{ updated_at: string | null; source: string | null }[]>`
      SELECT
        (SELECT value FROM catalog_meta WHERE key = 'updated_at') AS updated_at,
        (SELECT value FROM catalog_meta WHERE key = 'source') AS source`;
    const [counts] = await this.sql<{ brands: number; models: number; images: number; checked: number; official: number; member: number }[]>`
      SELECT (SELECT count(*) FROM catalog_brands) AS brands,
             (SELECT count(*) FROM catalog_models) AS models,
             (SELECT count(*) FROM catalog_models WHERE image_url IS NOT NULL) AS images,
             (SELECT count(*) FROM catalog_models WHERE image_checked_at IS NOT NULL) AS checked,
             (SELECT count(*) FROM catalog_models WHERE image_kind = 'official') AS official,
             (SELECT count(*) FROM catalog_models WHERE image_kind = 'user') AS member`;
    return {
      updatedAt: meta?.updated_at ?? null,
      source: meta?.source ?? 'seed',
      brandCount: counts.brands,
      modelCount: counts.models,
      imageCount: Number(counts.images),
      imageChecked: Number(counts.checked),
      officialImageCount: Number(counts.official),
      userImageCount: Number(counts.member),
    };
  }

  /** Upsert the curated seed. Idempotent; safe at every boot. */
  async loadSeed(): Promise<void> {
    await this.sql.begin(async (tx) => {
      for (const [bi, brand] of SEED_BRANDS.entries()) {
        const [row] = await tx<{ id: string }[]>`
          INSERT INTO catalog_brands (name, slug, rank, source)
          VALUES (${brand.name}, ${slugKey(brand.name)}, ${bi + 1}, 'seed')
          ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, rank = EXCLUDED.rank, updated_at = now()
          RETURNING id`;
        const rows = brand.models.map((md, mi) => ({
          brand_id: row.id,
          name: md.name,
          slug: modelKey(brand.name, md.name),
          search: fold(`${brand.name} ${md.name}`),
          type: md.type,
          years: md.years,
          cc: md.cc,
          style: md.style,
          rank: mi + 1,
          source: 'seed',
        }));
        await tx`
          INSERT INTO catalog_models ${tx(rows)}
          ON CONFLICT (brand_id, slug) DO UPDATE SET
            name = EXCLUDED.name, search = EXCLUDED.search, type = EXCLUDED.type, years = EXCLUDED.years,
            cc = EXCLUDED.cc, style = EXCLUDED.style, rank = EXCLUDED.rank, source = 'seed', updated_at = now()`;
      }
    });
  }

  /** Give a style to models still marked 'other' (e.g. NHTSA names merged before v1.1). Returns rows changed. */
  async reclassify(): Promise<number> {
    const rows = await this.sql<{ id: string; name: string; type: string | null; brand: string }[]>`
      SELECT m.id, m.name, m.type, b.name AS brand
      FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE m.style = 'other'`;
    const changes = rows
      .map((r) => [r.id, classifyStyle(r.name, r.brand, r.type)] as [string, string])
      .filter(([, st]) => st !== 'other');
    for (let k = 0; k < changes.length; k += 500) {
      await this.sql`
        UPDATE catalog_models m SET style = v.style, updated_at = now()
        FROM (VALUES ${this.sql(changes.slice(k, k + 500))}) AS v(id, style)
        WHERE m.id = v.id::uuid AND m.style = 'other'`;
    }
    return changes.length;
  }

  /**
   * One-time (per database) v1.1 back-fill: bikes created before migration 002 that are still 'other'
   * take their linked model's style once the curated seed styles are in place.
   */
  async backfillBikeStyles(): Promise<number> {
    return this.sql.begin(async (tx) => {
      const [first] = await tx`
        INSERT INTO catalog_meta (key, value) VALUES ('bike_style_backfill', 'v1.1')
        ON CONFLICT (key) DO NOTHING RETURNING key`;
      if (!first) return 0;
      const res = await tx`
        UPDATE bikes b SET style = m.style FROM catalog_models m
        WHERE b.model_id = m.id AND b.style = 'other' AND m.style <> 'other'
          AND b.created_at <= COALESCE(
            (SELECT applied_at FROM schema_migrations WHERE name = '002_styles_images.sql'), now())`;
      return res.count;
    });
  }

  /** Seed + style back-fills; used at boot. */
  private async prepare(): Promise<void> {
    await this.loadSeed();
    const n = await this.reclassify();
    if (n) this.log.info(`[catalog] classified ${n} models by name`);
    const b = await this.backfillBikeStyles();
    if (b) this.log.info(`[catalog] back-filled style for ${b} bikes`);
    if (this.images.enabled) {
      const r = await this.images.resetOldMisses();
      if (r) this.log.info(`[images] ${r} models without image will be checked again (new lookup)`);
    }
  }

  /** v1.6: pre-make the 320/640 variants of these models in the background (if warm-up is enabled). */
  warmThumbs(ids: string[]): void {
    if (this.opts.thumbWarm ?? this.opts.images ?? this.opts.live) this.thumbs.warm(ids);
  }

  /** Background sweep over every model still due (seed → popular brands → rest). */
  private queueImages(): void {
    // Official images first (local matching against the stored index), then crawl due brands.
    if (this.official.enabled) {
      void this.official
        .applyAll()
        .then(() => this.official.start())
        .catch((e) => this.log.warn(`[official] could not apply: ${String(e)}`));
    }
    void this.images
      .enqueueDue('all')
      .catch((e) => this.log.warn(`[images] could not queue lookups: ${String(e)}`));
  }

  /** Seed + live NHTSA merge. Never throws because of the network. */
  refresh(): Promise<CatalogStatus> {
    if (!this.inflight) {
      this.inflight = this.doRefresh().finally(() => {
        this.inflight = null;
      });
    }
    return this.inflight;
  }

  get refreshing(): boolean {
    return this.inflight !== null;
  }

  private async doRefresh(): Promise<CatalogStatus> {
    await this.loadSeed();
    let added = 0;
    let okMakes = 0;
    if (this.opts.live) {
      const brands = await this.sql<{ id: string; name: string }[]>`SELECT id, name FROM catalog_brands`;
      const byName = new Map(brands.map((b) => [b.name, b.id]));
      const jobs = SEED_BRANDS.flatMap((b) => b.nhtsaMakes.map((make) => ({ brand: b.name, make })));
      const results = await mapLimit(jobs, FETCH_CONCURRENCY, (j) => fetchMakeModels(j.make, this.opts.fetchFn));
      for (const [i, r] of results.entries()) {
        const job = jobs[i];
        if (r.status === 'rejected') {
          const err = r.reason as Error & { cause?: { code?: string; message?: string } };
          const reason = err instanceof Error
            ? `${err.name}: ${err.message}${err.cause ? ` (${err.cause.code ?? err.cause.message})` : ''}`
            : String(err);
          this.log.warn(`[catalog] NHTSA fetch failed for "${job.make}": ${reason}`);
          continue;
        }
        okMakes++;
        const brandId = byName.get(job.brand);
        if (!brandId) continue;
        const seen = new Set<string>();
        const rows = [];
        for (const name of r.value) {
          const slug = modelKey(job.brand, name);
          if (!slug || seen.has(slug)) continue;
          seen.add(slug);
          rows.push({
            brand_id: brandId,
            name,
            slug,
            search: fold(`${job.brand} ${name}`),
            style: classifyStyle(name, job.brand),
            rank: 1000,
            source: 'nhtsa',
          });
        }
        if (rows.length) {
          // ON CONFLICT DO NOTHING keeps seed metadata (type/years/cc) for models we already know.
          for (let k = 0; k < rows.length; k += 500) {
            const res = await this.sql`
              INSERT INTO catalog_models ${this.sql(rows.slice(k, k + 500))}
              ON CONFLICT (brand_id, slug) DO NOTHING`;
            added += res.count;
          }
        }
      }
      this.log.info(`[catalog] NHTSA: ${okMakes}/${jobs.length} makes fetched, ${added} new models`);
    }
    const reclassified = await this.reclassify();
    if (reclassified) this.log.info(`[catalog] classified ${reclassified} models by name`);
    this.queueImages();
    const source = okMakes > 0 ? 'seed+nhtsa' : 'seed';
    const now = new Date().toISOString();
    await this.sql`
      INSERT INTO catalog_meta (key, value) VALUES ('updated_at', ${now}), ('source', ${source})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
    return this.status();
  }

  /** At boot: always ensure the seed; full refresh if never done or older than 24h. Then every 24h. */
  async start(): Promise<void> {
    const st = await this.status();
    const stale = !st.updatedAt || Date.now() - Date.parse(st.updatedAt) > REFRESH_INTERVAL_MS;
    if (stale) {
      // Seed synchronously so the catalog is usable right away; network part runs in background.
      await this.prepare();
      void this.refresh().catch((e) => this.log.warn(`[catalog] refresh failed: ${String(e)}`));
    } else {
      await this.prepare();
      this.queueImages();
    }
    this.timer = setInterval(() => {
      void this.refresh().catch((e) => this.log.warn(`[catalog] scheduled refresh failed: ${String(e)}`));
    }, REFRESH_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.images.stop();
    this.official.stop();
    this.thumbs.stop();
  }

  /**
   * POST /catalog/refresh: at most once per 10 minutes per server.
   * Waits up to `waitMs` for the refresh, then returns whatever status is current.
   */
  async manualRefresh(waitMs = 20_000): Promise<{ status: CatalogStatus; started: boolean }> {
    const now = Date.now();
    if (now - this.lastManual < MANUAL_REFRESH_MIN_GAP_MS) {
      return { status: await this.status(), started: false };
    }
    this.lastManual = now;
    const p = this.refresh();
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), waitMs).unref());
    const done = await Promise.race([p.catch(() => null), timeout]);
    return { status: done ?? (await this.status()), started: true };
  }
}
