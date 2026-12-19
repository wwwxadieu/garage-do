/**
 * Background queue that fills catalog_models.image_* from Wikimedia (API.md v1.1 + v1.3).
 * - ONE worker: every request goes through a single WikimediaClient (serial, ≥ 1 s apart,
 *   Retry-After / exponential backoff on 429, 503, maxlag, network errors);
 * - stage "batch": up to BATCH_MODELS models per round, candidate titles looked up 50 per request;
 *   models without a hit move to stage "detail" (Commons file search, then Wikipedia search);
 * - two priorities: ids from GET /catalog/models (lazy) jump ahead of the background sweep;
 * - progress lives in the database: a model is marked checked (image_checked_at) only after a hit
 *   or after all three passes missed; a miss is re-checked after 7 days. Rate limits / network
 *   errors are never recorded — the model stays queued and is retried when the pause ends.
 * - enqueue() never blocks a request.
 */
import type { Sql } from '../db.js';
import type { FetchFn, FetchLog } from './nhtsa.js';
import { lookupBatch, lookupOne, type ModelImage, type ModelRef } from './images.js';
import { PermanentImageError, SearchBusyError, WikimediaClient, realClock, type Clock } from './wikimedia.js';

export const IMAGE_RECHECK_DAYS = 7;
/** Bump when the lookup gets better: misses recorded by older versions are re-checked once. */
export const IMAGE_ALGO_VERSION = 'v1.3.1'; // v1.3.1: thumb.wikimedia.org thumbnails accepted
export const POPULAR_BRAND_SLUGS = ['honda', 'yamaha', 'suzuki', 'kawasaki', 'piaggio', 'sym'];
const BATCH_MODELS = 10;
/** A model whose own lookup keeps failing (not a global outage) is parked for 30 min. */
const MODEL_ERROR_LIMIT = 3;
const MODEL_PARK_MS = 30 * 60 * 1000;
const MAX_QUEUE = 5000;
/** Search busy for longer than this → that model's searches are deferred SEARCH_DEFER_MS. */
const SEARCH_LONG_BUSY_MS = 60 * 60_000;
const SEARCH_DEFER_MS = 6 * 3600_000;
const PROGRESS_EVERY_MS = 5 * 60_000;
/** The worker never sleeps longer than this in one go (so stop() and new work are noticed). */
const MAX_IDLE_SLEEP_MS = 60_000;

export interface ImageQueueOptions {
  enabled: boolean;
  fetchFn?: FetchFn;
  /** Gap between two Wikimedia requests (default 1000 ms). */
  spacingMs?: number;
  /** Backoff when no Retry-After is sent (default 60 s, doubling, max 30 min). */
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  clock?: Clock;
  /** Use an existing client (shares its rate limit). */
  client?: WikimediaClient;
  /** v1.5: called after a model got an image (thumbnail warm-up). */
  onFound?: (id: string) => void;
}

type Stage = 'batch' | 'detail';
interface Lane {
  hi: string[];
  lo: string[];
}

const DUE = (sql: Sql) => sql`(m.image_checked_at IS NULL
  OR (m.image_url IS NULL AND m.image_checked_at < now() - make_interval(days => ${IMAGE_RECHECK_DAYS})))`;

export class ImageQueue {
  private lanes: Record<Stage, Lane> = { batch: { hi: [], lo: [] }, detail: { hi: [], lo: [] } };
  /** id → stage it is waiting in (or running). */
  private where = new Map<string, Stage>();
  private priority = new Set<string>();
  private running: Promise<void> | null = null;
  private modelErrors = new Map<string, number>();
  private parkedUntil = new Map<string, number>();
  /** v1.5.1: models whose searches are deferred (search busy > 1 h): id → retry time. Not recorded. */
  private deferred = new Map<string, number>();
  private lastProgress = 0;
  private stopped = false;
  private waiters: (() => void)[] = [];
  readonly client: WikimediaClient;
  /** Counters for logs/tests. */
  readonly stats = { found: 0, missing: 0, errors: 0, searchBusy: 0 };

  constructor(
    private sql: Sql,
    private log: FetchLog,
    private opts: ImageQueueOptions,
  ) {
    this.client =
      opts.client ??
      new WikimediaClient({
        fetchFn: opts.fetchFn,
        log,
        clock: opts.clock,
        spacingMs: opts.spacingMs,
        backoffBaseMs: opts.backoffBaseMs,
        backoffMaxMs: opts.backoffMaxMs,
      });
  }

  get enabled(): boolean {
    return this.opts.enabled && !this.stopped;
  }

  /** Models waiting or being looked up. */
  get size(): number {
    return this.where.size + this.deferred.size;
  }

  /** Models waiting for the search backend (parked in the detail lane while search is paused, or deferred). */
  get searchParked(): number {
    const d = this.lanes.detail;
    return (this.client.searchPaused ? d.hi.length + d.lo.length : 0) + this.deferred.size;
  }

  private now(): number {
    return (this.opts.clock ?? { now: Date.now }).now();
  }

  /**
   * Queue model ids (deduped, fire-and-forget). `priority` = a user is looking at them right now
   * (GET /catalog/models): they go ahead of the background sweep, also if already queued.
   */
  enqueue(ids: Iterable<string>, opts: { priority?: boolean } = {}): void {
    if (!this.enabled) return;
    const now = this.now();
    for (const id of ids) {
      if ((this.parkedUntil.get(id) ?? 0) > now || this.deferred.has(id)) continue;
      const at = this.where.get(id);
      if (at) {
        if (opts.priority && !this.priority.has(id)) {
          const lane = this.lanes[at];
          const i = lane.lo.indexOf(id);
          if (i >= 0) {
            lane.lo.splice(i, 1);
            lane.hi.push(id);
          }
          this.priority.add(id);
        }
        continue;
      }
      if (this.size >= MAX_QUEUE) break; // queued + deferred stay bounded
      this.parkedUntil.delete(id);
      this.where.set(id, 'batch');
      if (opts.priority) {
        this.priority.add(id);
        this.lanes.batch.hi.push(id);
      } else this.lanes.batch.lo.push(id);
    }
    this.kick();
  }

  /**
   * Queue every due model, in this order: seed models, models of the popular brands
   * (Honda, Yamaha, Suzuki, Kawasaki, Piaggio, SYM), then the rest. Returns how many were due.
   */
  async enqueueDue(scope: 'seed' | 'all' = 'all'): Promise<number> {
    if (!this.enabled) return 0;
    const rows = await this.sql<{ id: string }[]>`
      SELECT m.id FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE (${scope}::text = 'all' OR m.source = 'seed') AND ${DUE(this.sql)}
      ORDER BY (m.source = 'seed') DESC, (b.slug IN ${this.sql(POPULAR_BRAND_SLUGS)}) DESC,
               b.rank, m.rank, lower(m.name)
      LIMIT ${MAX_QUEUE}`;
    this.enqueue(rows.map((r) => r.id));
    return rows.length;
  }

  /**
   * Once per database and IMAGE_ALGO_VERSION: forget misses recorded by an older lookup so
   * they are tried again with the new passes. Returns how many models were reset.
   */
  async resetOldMisses(): Promise<number> {
    return this.sql.begin(async (tx) => {
      const [changed] = await tx`
        INSERT INTO catalog_meta (key, value) VALUES ('image_algo', ${IMAGE_ALGO_VERSION})
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
          WHERE catalog_meta.value IS DISTINCT FROM EXCLUDED.value
        RETURNING key`;
      if (!changed) return 0;
      const res = await tx`
        UPDATE catalog_models SET image_checked_at = NULL
        WHERE image_url IS NULL AND image_checked_at IS NOT NULL`;
      return res.count;
    });
  }

  /** Resolves when nothing is pending or running (tests). */
  idle(): Promise<void> {
    if (this.size === 0 && !this.running) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  stop(): void {
    this.stopped = true;
    for (const lane of Object.values(this.lanes)) {
      lane.hi = [];
      lane.lo = [];
    }
    this.where.clear();
    this.priority.clear();
    this.deferred.clear();
    this.notifyIdle();
  }

  private notifyIdle(): void {
    if (this.size !== 0 || this.running) return;
    const w = this.waiters;
    this.waiters = [];
    for (const fn of w) fn();
  }

  private kick(): void {
    if (this.running || !this.enabled || this.pending() + this.deferred.size === 0) return;
    // Start on the next microtask so ids enqueued in the same tick (e.g. a page view) share a round.
    this.running = Promise.resolve()
      .then(() => this.loop())
      .catch((e) => this.log.warn(`[images] unexpected error: ${String(e)}`))
      .finally(() => {
        this.running = null;
        if (!this.enabled || this.pending() + this.deferred.size === 0) {
          this.where.clear();
          this.priority.clear();
        }
        if (this.enabled && this.pending() + this.deferred.size > 0) this.kick();
        else this.notifyIdle();
      });
  }

  private pending(): number {
    const { batch, detail } = this.lanes;
    return batch.hi.length + batch.lo.length + detail.hi.length + detail.lo.length;
  }

  private queuedInLane(id: string): boolean {
    const at = this.where.get(id);
    if (!at) return false;
    const lane = this.lanes[at];
    return lane.hi.includes(id) || lane.lo.includes(id);
  }

  private take(lane: string[], n: number): string[] {
    return lane.splice(0, n);
  }

  /**
   * Next unit of work. The batch title pass goes first for the WHOLE queue (priority, then
   * background) so non-search hits land quickly; search-based detail jobs (priority first) run only
   * while the search backend is not paused.
   */
  private next(): { stage: Stage; ids: string[] } | null {
    const { batch, detail } = this.lanes;
    if (batch.hi.length) {
      const ids = this.take(batch.hi, BATCH_MODELS);
      return { stage: 'batch', ids: [...ids, ...this.take(batch.lo, BATCH_MODELS - ids.length)] };
    }
    if (batch.lo.length) return { stage: 'batch', ids: this.take(batch.lo, BATCH_MODELS) };
    if (this.client.searchPaused) return null;
    if (detail.hi.length) return { stage: 'detail', ids: this.take(detail.hi, 1) };
    if (detail.lo.length) return { stage: 'detail', ids: this.take(detail.lo, 1) };
    return null;
  }

  /** Deferred models whose time has come go back to the front of the detail lane. */
  private releaseDeferred(now: number): void {
    for (const [id, until] of this.deferred) {
      if (until > now) continue;
      this.deferred.delete(id);
      this.where.set(id, 'detail');
      (this.priority.has(id) ? this.lanes.detail.hi : this.lanes.detail.lo).unshift(id);
    }
  }

  private progress(force = false): void {
    const now = this.now();
    if (!force && now - this.lastProgress < PROGRESS_EVERY_MS) return;
    this.lastProgress = now;
    const paused = this.client.searchPaused
      ? `, search paused ${Math.ceil((this.client.searchPausedUntil - now) / 60_000)} min`
      : '';
    this.log.info(
      `[images] progress: ${this.stats.found} found, ${this.stats.missing} without image, ${this.size} queued, ` +
        `${this.searchParked} searchParked${paused}`,
    );
  }

  private async loop(): Promise<void> {
    const clock = this.opts.clock ?? realClock;
    if (!this.lastProgress) this.lastProgress = this.now();
    for (;;) {
      if (!this.enabled) return;
      this.releaseDeferred(this.now());
      this.progress();
      const job = this.next();
      if (!job) {
        if (this.pending() + this.deferred.size === 0) break;
        // Only search work left and search is paused / deferred: sleep until it may run again.
        const wakes = [...this.deferred.values()];
        if (this.pending() > 0) wakes.push(this.client.searchPausedUntil);
        const wait = Math.min(Math.max(Math.min(...wakes) - this.now(), 1_000), MAX_IDLE_SLEEP_MS);
        await clock.sleep(wait);
        continue;
      }
      try {
        if (job.stage === 'batch') await this.runBatch(job.ids);
        else await this.runDetail(job.ids[0]);
      } catch (e) {
        // Database trouble: drop these ids; the next sweep / page view queues them again.
        this.log.warn(`[images] could not process ${job.ids.length} model(s): ${String(e)}`);
        for (const id of job.ids) if (!this.queuedInLane(id)) this.forget(id);
      }
    }
    if (this.stats.found + this.stats.missing > 0) {
      this.progress(true);
      this.log.info(`[images] queue drained (${this.client.requests} requests)`);
    }
  }

  /** Put ids back at the front of their lane (after a transient error). */
  private requeue(stage: Stage, ids: string[]): void {
    if (!this.enabled) return;
    const hi = ids.filter((id) => this.priority.has(id));
    const lo = ids.filter((id) => !this.priority.has(id));
    this.lanes[stage].hi.unshift(...hi);
    this.lanes[stage].lo.unshift(...lo);
    for (const id of ids) this.where.set(id, stage);
  }

  private forget(id: string): void {
    this.where.delete(id);
    this.priority.delete(id);
  }

  /** Rows still due (gone / already checked ids are dropped). */
  private async load(ids: string[]): Promise<ModelRef[]> {
    if (!ids.length) return [];
    const rows = await this.sql<{ id: string; name: string; brand: string; style: string | null }[]>`
      SELECT m.id, m.name, b.name AS brand, m.style
      FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE m.id IN ${this.sql(ids)} AND ${DUE(this.sql)}`;
    const found = new Set(rows.map((r) => r.id));
    for (const id of ids) if (!found.has(id)) this.forget(id);
    return rows.map((r) => ({ id: r.id, brand: r.brand, model: r.name, style: r.style }));
  }

  private async runBatch(ids: string[]): Promise<number> {
    const models = await this.load(ids);
    if (!models.length) return 0;
    let hits: Map<string, ModelImage>;
    try {
      hits = await lookupBatch((u) => this.client.getJson(u), models);
    } catch (e) {
      this.stats.errors++;
      if (this.client.paused || e instanceof SearchBusyError) this.requeue('batch', models.map((m) => m.id));
      // Not a global pause (e.g. an API error about this request): skip the batch pass for these.
      else this.requeue('detail', models.map((m) => m.id));
      return 0;
    }
    for (const m of models) {
      const img = hits.get(m.id);
      if (img) {
        await this.save(m.id, img);
        this.forget(m.id);
      } else {
        // On to Commons / Wikipedia search, keeping its priority.
        this.where.set(m.id, 'detail');
        (this.priority.has(m.id) ? this.lanes.detail.hi : this.lanes.detail.lo).push(m.id);
      }
    }
    return hits.size;
  }

  private async runDetail(id: string): Promise<number> {
    const [m] = await this.load([id]);
    if (!m) return 0;
    let img: ModelImage | null;
    try {
      img = await lookupOne((u) => this.client.getJson(u), m);
    } catch (e) {
      if (e instanceof SearchBusyError) {
        // Search backend busy: park (front of the detail lane, runs when search resumes), or after
        // more than an hour of busy search, defer this model's searches ~6 h. Never a miss.
        this.stats.searchBusy++;
        if (this.client.searchBusyForMs > SEARCH_LONG_BUSY_MS) {
          this.where.delete(id);
          this.deferred.set(id, this.now() + SEARCH_DEFER_MS);
        } else this.requeue('detail', [id]);
        return 0;
      }
      this.stats.errors++;
      if (e instanceof PermanentImageError) {
        // Our request was rejected: skip this model for a recheck period, without recording a miss.
        this.parkedUntil.set(id, this.now() + IMAGE_RECHECK_DAYS * 24 * 3600_000);
        this.forget(id);
        return 0;
      }
      const n = (this.modelErrors.get(id) ?? 0) + 1;
      // During a global pause the error is not this model's fault: keep it at the front.
      if (n >= MODEL_ERROR_LIMIT && !this.client.paused) {
        this.modelErrors.delete(id);
        this.parkedUntil.set(id, this.now() + MODEL_PARK_MS);
        this.forget(id);
      } else {
        this.modelErrors.set(id, n);
        this.requeue('detail', [id]);
      }
      return 0;
    }
    this.modelErrors.delete(id);
    await this.save(id, img);
    this.forget(id);
    return 1;
  }

  private async save(id: string, img: ModelImage | null): Promise<void> {
    if (img) {
      this.stats.found++;
      await this.sql`
        UPDATE catalog_models SET image_url = ${img.imageUrl}, image_credit = ${img.imageCredit},
          image_source_url = ${img.imageSourceUrl}, image_kind = 'wikimedia', image_checked_at = now()
        WHERE id = ${id} AND image_kind IS DISTINCT FROM 'official' AND image_kind IS DISTINCT FROM 'user'`;
      this.opts.onFound?.(id);
    } else {
      this.stats.missing++;
      await this.sql`
        UPDATE catalog_models SET image_url = NULL, image_credit = NULL, image_source_url = NULL, image_kind = NULL,
          image_checked_at = now()
        WHERE id = ${id} AND image_kind IS DISTINCT FROM 'official' AND image_kind IS DISTINCT FROM 'user'`;
    }
  }
}
