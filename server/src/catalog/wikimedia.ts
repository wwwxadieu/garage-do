/**
 * Polite Wikimedia API client (API.md v1.3), shared by every image lookup of the process:
 * - one request at a time (global serial chain), next request starts ≥ `spacingMs` (1000 ms)
 *   after the previous one finished;
 * - `maxlag=5` is added by the URL builders; a `maxlag` / `ratelimited` API error, HTTP 429/503,
 *   any other non-2xx answer and network errors pause ALL requests:
 *   `Retry-After` (seconds or HTTP date) when the server sends it, otherwise exponential
 *   backoff 1 → 2 → 4 … → 30 min; a success resets the backoff;
 * - any other API `error` body (e.g. cirrussearch-too-busy-error) pauses the same way, except
 *   clearly permanent codes (badvalue, paramvalidation…) → PermanentImageError, logged once;
 * - transient failures throw TransientImageError — callers must never record them as "no image".
 */
import type { FetchFn, FetchLog } from './nhtsa.js';
import { readCappedBytes } from './http-util.js';

export const IMAGE_USER_AGENT = 'GarageDo/1.1 (https://github.com/wwwxadieu/garage-do)';
export const IMAGE_TIMEOUT_MS = 8_000;
export const WIKIMEDIA_SPACING_MS = 1_000;
export const BACKOFF_BASE_MS = 60_000;
export const BACKOFF_MAX_MS = 30 * 60_000;
/** Retry-After values beyond this are clamped (a broken header must not stop lookups for days). */
const RETRY_AFTER_MAX_MS = 6 * 60 * 60_000;
/** maxlag errors without Retry-After: wait this long (the API usually says 5 s). */
const MAXLAG_DEFAULT_MS = 5_000;

/** "Try again later" — network trouble, rate limit, server error. Never means "no image". */
export class TransientImageError extends Error {
  constructor(
    message: string,
    /** How long all requests are paused because of this error. */
    readonly pauseMs = 0,
  ) {
    super(message);
    this.name = 'TransientImageError';
  }
}

/**
 * An API error about our request itself (bad parameter/title): retrying will not help.
 * Not a miss either — the queue skips the model for a while without recording it.
 */
export class PermanentImageError extends Error {
  constructor(readonly code: string) {
    super(`API error ${code}`);
    this.name = 'PermanentImageError';
  }
}

/** API error codes that are about the request, not the server's health. */
export function isPermanentApiError(code: string): boolean {
  return /^(badvalue|paramvalidation|toomanyvalues|invalidparammix|missingparam|nosuchparam|baddatatype|badinteger|invalidtitle|unknown_|mustbe|multivalues)/i.test(
    code,
  );
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms).unref()),
};

/** Parse a Retry-After header: delta-seconds or HTTP date → ms from `now`; null if absent/invalid. */
export function parseRetryAfter(value: string | null | undefined, now: number): number | null {
  if (value == null) return null;
  const v = value.trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Math.min(Number(v) * 1000, RETRY_AFTER_MAX_MS);
  const at = Date.parse(v);
  if (Number.isNaN(at)) return null;
  return Math.min(Math.max(0, at - now), RETRY_AFTER_MAX_MS);
}

export interface WikimediaClientOptions {
  fetchFn?: FetchFn;
  log?: FetchLog;
  clock?: Clock;
  spacingMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
}

export class WikimediaClient {
  private chain: Promise<unknown> = Promise.resolve();
  private nextAt = 0;
  private strikes = 0;
  private loggedCodes = new Set<string>();
  /** Epoch ms until which no request is sent. */
  pausedUntil = 0;
  /** Requests actually sent (logs/tests). */
  requests = 0;
  private readonly fetchFn: FetchFn;
  private readonly clock: Clock;
  readonly spacingMs: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;

  constructor(private opts: WikimediaClientOptions = {}) {
    this.fetchFn = opts.fetchFn ?? (fetch as unknown as FetchFn);
    this.clock = opts.clock ?? realClock;
    this.spacingMs = Math.max(0, opts.spacingMs ?? WIKIMEDIA_SPACING_MS);
    this.backoffBaseMs = opts.backoffBaseMs ?? BACKOFF_BASE_MS;
    this.backoffMaxMs = opts.backoffMaxMs ?? BACKOFF_MAX_MS;
  }

  get paused(): boolean {
    return this.clock.now() < this.pausedUntil;
  }

  /** GET a JSON API URL through the global serial, spaced, back-off-aware chain. */
  getJson(url: string): Promise<unknown> {
    const p = this.chain.then(() => this.send(url));
    this.chain = p.catch(() => undefined);
    return p;
  }

  /**
   * v1.5: GET image bytes (upload/thumb.wikimedia.org) through the same serial, spaced chain.
   * 404/403/410 → TransientImageError without pause (that file only); 429/5xx/network → global pause.
   */
  getBytes(url: string, maxBytes: number): Promise<Buffer> {
    const p = this.chain.then(() => this.sendBytes(url, maxBytes));
    this.chain = p.catch(() => undefined);
    return p;
  }

  private async sendBytes(url: string, maxBytes: number): Promise<Buffer> {
    const wait = Math.max(this.nextAt, this.pausedUntil) - this.clock.now();
    if (wait > 0) await this.clock.sleep(wait);
    this.requests++;
    let res: Awaited<ReturnType<FetchFn>>;
    try {
      res = await this.fetchFn(url, {
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS * 3),
        headers: { accept: 'image/*', 'user-agent': IMAGE_USER_AGENT, 'api-user-agent': IMAGE_USER_AGENT },
      });
    } catch (e) {
      this.nextAt = this.clock.now() + this.spacingMs;
      throw this.fail(`image fetch: ${(e as Error).message}`, null);
    }
    this.nextAt = this.clock.now() + this.spacingMs;
    if (!res.ok) {
      const retryAfter = parseRetryAfter(res.headers?.get('retry-after'), this.clock.now());
      if (res.status === 429 || res.status >= 500) throw this.fail(`image HTTP ${res.status}`, retryAfter);
      throw new TransientImageError(`image HTTP ${res.status}`);
    }
    if (Number(res.headers?.get('content-length') ?? 0) > maxBytes) throw new TransientImageError('image too large');
    const { bytes, over } = await readCappedBytes(res, maxBytes);
    if (over) throw new TransientImageError('image too large');
    this.strikes = 0;
    return bytes;
  }

  private async send(url: string): Promise<unknown> {
    const wait = Math.max(this.nextAt, this.pausedUntil) - this.clock.now();
    if (wait > 0) await this.clock.sleep(wait);
    this.requests++;
    let res: Awaited<ReturnType<FetchFn>>;
    try {
      res = await this.fetchFn(url, {
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
        headers: { accept: 'application/json', 'user-agent': IMAGE_USER_AGENT, 'api-user-agent': IMAGE_USER_AGENT },
      });
    } catch (e) {
      this.nextAt = this.clock.now() + this.spacingMs;
      const err = e as Error & { cause?: { code?: string; message?: string } };
      const reason = err instanceof Error
        ? `${err.name}: ${err.message}${err.cause ? ` (${err.cause.code ?? err.cause.message})` : ''}`
        : String(e);
      throw this.fail(reason, null);
    }
    this.nextAt = this.clock.now() + this.spacingMs;
    const retryAfter = parseRetryAfter(res.headers?.get('retry-after'), this.clock.now());
    if (!res.ok) throw this.fail(`HTTP ${res.status}`, retryAfter);
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw this.fail('invalid JSON', retryAfter);
    }
    const apiErr = (body as { error?: { code?: unknown } } | null)?.error;
    if (apiErr && typeof apiErr === 'object') {
      const code = String(apiErr.code ?? 'unknown');
      if (code === 'maxlag') throw this.fail('maxlag', retryAfter ?? MAXLAG_DEFAULT_MS);
      if (isPermanentApiError(code)) {
        if (!this.loggedCodes.has(code)) {
          this.loggedCodes.add(code);
          this.opts.log?.warn(`[images] Wikimedia rejected a request (${code}); skipping the model(s)`);
        }
        throw new PermanentImageError(code);
      }
      // ratelimited, cirrussearch-too-busy-error, internal_api_error_*, readonly, … → pause + backoff.
      throw this.fail(code, retryAfter);
    }
    this.strikes = 0;
    return body;
  }

  /** Pause all requests; returns the error to throw. */
  private fail(reason: string, retryAfterMs: number | null): TransientImageError {
    this.strikes++;
    const pauseMs = retryAfterMs ?? Math.min(this.backoffBaseMs * 2 ** Math.min(this.strikes - 1, 20), this.backoffMaxMs);
    const until = this.clock.now() + Math.max(pauseMs, this.spacingMs);
    if (until > this.pausedUntil) this.pausedUntil = until;
    const secs = Math.round(pauseMs / 1000);
    const log = this.opts.log;
    (pauseMs >= 60_000 ? log?.warn : log?.info)?.call(
      log,
      `[images] Wikimedia unavailable (${reason}); pausing image lookups for ${secs >= 60 ? `${Math.round(secs / 60)} min` : `${secs} s`}` +
        (retryAfterMs != null ? ' (Retry-After)' : ''),
    );
    return new TransientImageError(reason, pauseMs);
  }
}
