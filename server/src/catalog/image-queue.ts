/**
 * Background queue that fills catalog_models.image_* from Wikipedia.
 * - at most `concurrency` lookups at once (2), starts spaced ≥ `spacingMs` apart (300 ms);
 * - never blocks a request: enqueue() only pushes ids;
 * - a model checked with no result is re-checked after 7 days (see DUE condition);
 * - network trouble (offline, 5xx, 429, timeout) is not recorded as "no image": the id is
 *   retried after 30 min, and after 3 failures in a row the whole queue pauses 15 min.
 */
import type { Sql } from '../db.js';
import type { FetchFn, FetchLog } from './nhtsa.js';
import { findModelImage } from './images.js';

export const IMAGE_RECHECK_DAYS = 7;
const RETRY_AFTER_ERROR_MS = 30 * 60 * 1000;
const PAUSE_MS = 15 * 60 * 1000;
const PAUSE_AFTER_FAILURES = 3;
const MAX_QUEUE = 5000;

export interface ImageQueueOptions {
  enabled: boolean;
  fetchFn?: FetchFn;
  concurrency?: number;
  spacingMs?: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref());

export class ImageQueue {
  private pending: string[] = [];
  private queued = new Set<string>();
  private active = 0;
  private lastStart = 0;
  private retryAfter = new Map<string, number>();
  private pausedUntil = 0;
  private failures = 0;
  private stopped = false;
  private waiters: (() => void)[] = [];
  readonly concurrency: number;
  readonly spacingMs: number;
  /** Counters for logs/tests. */
  readonly stats = { found: 0, missing: 0, errors: 0 };

  constructor(
    private sql: Sql,
    private log: FetchLog,
    private opts: ImageQueueOptions,
  ) {
    this.concurrency = Math.max(1, opts.concurrency ?? 2);
    this.spacingMs = Math.max(0, opts.spacingMs ?? 300);
  }

  get enabled(): boolean {
    return this.opts.enabled && !this.stopped;
  }

  get size(): number {
    return this.pending.length + this.active;
  }

  /** Queue model ids for a lookup (deduped, fire-and-forget). */
  enqueue(ids: Iterable<string>): void {
    if (!this.enabled) return;
    const now = Date.now();
    if (now < this.pausedUntil) return;
    for (const [k, t] of this.retryAfter) if (t <= now) this.retryAfter.delete(k);
    for (const id of ids) {
      if (this.queued.has(id) || (this.retryAfter.get(id) ?? 0) > now) continue;
      if (this.pending.length >= MAX_QUEUE) break;
      this.queued.add(id);
      this.pending.push(id);
    }
    this.pump();
  }

  /** Queue every due model (seed models only by default), most popular first. Returns how many were due. */
  async enqueueDue(scope: 'seed' | 'all' = 'seed'): Promise<number> {
    if (!this.enabled) return 0;
    const rows = await this.sql<{ id: string }[]>`
      SELECT m.id FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE (${scope}::text = 'all' OR m.source = 'seed')
        AND (m.image_checked_at IS NULL
             OR (m.image_url IS NULL AND m.image_checked_at < now() - make_interval(days => ${IMAGE_RECHECK_DAYS})))
      ORDER BY b.rank, m.rank, lower(m.name)
      LIMIT ${MAX_QUEUE}`;
    this.enqueue(rows.map((r) => r.id));
    return rows.length;
  }

  /** Resolves when nothing is pending or running (tests). */
  idle(): Promise<void> {
    if (this.size === 0) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  stop(): void {
    this.stopped = true;
    this.clear();
  }

  private clear(): void {
    for (const id of this.pending) this.queued.delete(id);
    this.pending = [];
    this.notifyIdle();
  }

  private notifyIdle(): void {
    if (this.size !== 0) return;
    const w = this.waiters;
    this.waiters = [];
    for (const fn of w) fn();
  }

  private pump(): void {
    while (this.active < this.concurrency && this.pending.length) {
      const id = this.pending.shift()!;
      this.active++;
      void this.run(id)
        .catch((e) => this.log.warn(`[images] unexpected error: ${String(e)}`))
        .finally(() => {
          this.active--;
          this.queued.delete(id);
          this.pump();
          this.notifyIdle();
        });
    }
  }

  private async run(id: string): Promise<void> {
    // Reserve a start slot ≥ spacingMs after the previous one.
    const slot = Math.max(Date.now(), this.lastStart + this.spacingMs);
    this.lastStart = slot;
    if (slot > Date.now()) await sleep(slot - Date.now());
    if (!this.enabled || Date.now() < this.pausedUntil) return;

    const [row] = await this.sql<{ name: string; brand: string }[]>`
      SELECT m.name, b.name AS brand FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE m.id = ${id}
        AND (m.image_checked_at IS NULL
             OR (m.image_url IS NULL AND m.image_checked_at < now() - make_interval(days => ${IMAGE_RECHECK_DAYS})))`;
    if (!row) return; // gone or already checked

    let img;
    try {
      img = await findModelImage(row.brand, row.name, this.opts.fetchFn);
    } catch (e) {
      this.stats.errors++;
      this.failures++;
      this.retryAfter.set(id, Date.now() + RETRY_AFTER_ERROR_MS);
      if (this.failures >= PAUSE_AFTER_FAILURES && Date.now() >= this.pausedUntil) {
        this.pausedUntil = Date.now() + PAUSE_MS;
        const err = e as Error & { cause?: { code?: string; message?: string } };
        const reason = err instanceof Error
          ? `${err.name}: ${err.message}${err.cause ? ` (${err.cause.code ?? err.cause.message})` : ''}`
          : String(e);
        this.log.warn(`[images] Wikipedia unreachable (${reason}); pausing image lookups for 15 min`);
        this.clear();
      }
      return;
    }
    this.failures = 0;
    this.retryAfter.delete(id);
    if (img) {
      this.stats.found++;
      await this.sql`
        UPDATE catalog_models SET image_url = ${img.imageUrl}, image_credit = ${img.imageCredit},
          image_source_url = ${img.imageSourceUrl}, image_checked_at = now()
        WHERE id = ${id}`;
    } else {
      this.stats.missing++;
      await this.sql`
        UPDATE catalog_models SET image_url = NULL, image_credit = NULL, image_source_url = NULL, image_checked_at = now()
        WHERE id = ${id}`;
    }
  }
}
