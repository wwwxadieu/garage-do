/** Live model list from the NHTSA vPIC public API (no key needed). */

export interface FetchLog {
  info: (msg: string) => void;
  warn: (msg: string) => void;
}

export type FetchFn = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  /** Response headers (native fetch has them; used for Retry-After). */
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
  /** v1.5 image bytes (native fetch has both). */
  arrayBuffer?(): Promise<ArrayBuffer>;
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null;
}>;

export const NHTSA_TIMEOUT_MS = 10_000;

export function nhtsaUrl(make: string): string {
  return `https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/${encodeURIComponent(make)}/vehicletype/motorcycle?format=json`;
}

/** Fetch model names for one make. Throws on network/HTTP/shape errors. */
export async function fetchMakeModels(make: string, fetchFn: FetchFn = fetch as unknown as FetchFn): Promise<string[]> {
  const res = await fetchFn(nhtsaUrl(make), {
    signal: AbortSignal.timeout(NHTSA_TIMEOUT_MS),
    headers: { accept: 'application/json', 'user-agent': 'garage-do-server/1.0' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { Results?: { Model_Name?: unknown }[] };
  if (!body || !Array.isArray(body.Results)) throw new Error('unexpected response shape');
  const names: string[] = [];
  for (const r of body.Results) {
    if (typeof r?.Model_Name === 'string') {
      const n = r.Model_Name.replace(/\s+/g, ' ').trim();
      if (n.length >= 1 && n.length <= 80) names.push(n);
    }
  }
  return names;
}

/** Run tasks with bounded concurrency; never rejects. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i]) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
