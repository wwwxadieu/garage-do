/** v1.3 image coverage: batch titles, Commons, polite client (Retry-After/backoff/spacing), queue. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  baseModel,
  batchTitlesUrl,
  candidateTitles,
  chooseBatchImage,
  commonsPhrases,
  commonsSearchUrl,
  IMAGE_CREDIT,
  IMAGE_USER_AGENT,
  lookupBatch,
  lookupOne,
  MAX_TITLES,
  brandlessFileMatches,
  cleanImageUrl,
  parseBatch,
  pickCommonsImage,
  titleMatches,
  type ModelRef,
} from './images.js';
import { BATCH, CIRRUS_BUSY, COMMONS_FUTURE, COMMONS_HTML_LICENCE, COMMONS_WAVE, AIR_BLADE, EMPTY, UNRELATED } from './images.fixtures.js';
import { parseRetryAfter, PermanentImageError, SearchBusyError, TransientImageError, WikimediaClient, type Clock } from './wikimedia.js';
import { ImageQueue } from './image-queue.js';
import type { Sql } from '../db.js';
import type { FetchFn } from './nhtsa.js';

// ------------------------------------------------------------------ helpers

/** Virtual clock: sleep() advances time instantly (deterministic "fake timers"). */
function fakeClock(start = 1_000_000): Clock & { t: number; sleeps: number[] } {
  const c = {
    t: start,
    sleeps: [] as number[],
    now: () => c.t,
    sleep: async (ms: number) => {
      c.sleeps.push(ms);
      c.t += ms;
    },
  };
  return c;
}

type Res = { status?: number; body?: unknown; headers?: Record<string, string> };
const respond = (r: Res) => ({
  ok: (r.status ?? 200) >= 200 && (r.status ?? 200) < 300,
  status: r.status ?? 200,
  headers: { get: (n: string) => r.headers?.[n.toLowerCase()] ?? null },
  json: async () => r.body ?? {},
});

const ref = (id: string, brand: string, model: string, style: string | null = null): ModelRef => ({ id, brand, model, style });

// ------------------------------------------------------------------ candidates

test('candidate titles: exact forms, curated aliases, parenthesised alias, base name (scooters only)', () => {
  const t = (b: string, m: string, s?: string) => candidateTitles(b, m, s).map((c) => `${c.trusted ? '*' : ''}${c.title}`);
  assert.deepEqual(t('Honda', 'Air Blade 125', 'scooter'), [
    'Honda Air Blade 125',
    'Honda Air Blade 125 (motorcycle)',
    'Honda Air Blade 125 (scooter)',
    'Honda Air Blade',
  ]);
  assert.deepEqual(t('Honda', 'MSX 125 (Grom)', 'naked'), [
    'Honda MSX 125',
    'Honda MSX 125 (motorcycle)',
    'Honda MSX 125 (scooter)',
    '*Honda Grom',
  ]);
  assert.deepEqual(t('Yamaha', 'Exciter 155 VVA', 'underbone').slice(3), ['*Yamaha Y16ZR', 'Yamaha Exciter']);
  assert.deepEqual(t('Honda', 'Vario 160', 'scooter').slice(3), ['*Honda Click', 'Honda Vario']);
  // Big bikes keep their displacement (Ninja 400 ≠ "Kawasaki Ninja"); variant words are dropped.
  assert.equal(baseModel('Ninja 400', 'sport'), null);
  assert.equal(baseModel('Scrambler Icon', 'classic'), 'Scrambler');
  assert.equal(baseModel('Exciter 155 VVA', 'underbone'), 'Exciter');
  assert.equal(baseModel('Vision', 'scooter'), null);
  assert.equal(candidateTitles('Piaggio', 'Vespa GTS')[0].title, 'Vespa GTS');
  assert.equal(candidateTitles('BMW Motorrad', 'G 310 R')[0].title, 'BMW G 310 R');
});

test('batchTitlesUrl: documented parameters, ≤ 50 titles', () => {
  const u = new URL(batchTitlesUrl(['Honda Vision', 'Yamaha MT-03']));
  assert.equal(u.origin + u.pathname, 'https://en.wikipedia.org/w/api.php');
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    action: 'query',
    titles: 'Honda Vision|Yamaha MT-03',
    prop: 'pageimages|info|pageprops',
    piprop: 'thumbnail|name',
    pithumbsize: '640',
    pilimit: '50',
    ppprop: 'disambiguation',
    inprop: 'url',
    redirects: '1',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
  });
  assert.throws(() => batchTitlesUrl(Array.from({ length: MAX_TITLES + 1 }, (_, i) => `T${i}`)));
});

test('parseBatch follows normalized + chained redirects, reports missing/invalid as null', () => {
  const req = ['honda Click', 'Honda Wave', 'Honda Wave Alpha', 'Honda Air Blade 125', 'Honda Vision', 'Bad|Title', 'Not Requested Anywhere'];
  const r = parseBatch(BATCH, req);
  assert.equal(r.get('honda Click')?.title, 'Honda Click');
  assert.match(r.get('honda Click')!.image!.imageUrl, /Honda_Click_125i/);
  assert.equal(r.get('Honda Wave')?.title, 'Honda Wave series');
  assert.equal(r.get('Honda Wave Alpha')?.image?.imageSourceUrl, 'https://en.wikipedia.org/wiki/Honda_Wave_series');
  assert.equal(r.get('Honda Air Blade 125'), null);
  assert.deepEqual(r.get('Honda Vision'), { title: 'Honda Vision', image: null }); // disambiguation
  assert.equal(r.get('Bad|Title'), null);
  assert.equal(r.get('Not Requested Anywhere'), null);
  assert.equal(parseBatch(null, ['X']).get('X'), null);
  assert.equal(parseBatch({ batchcomplete: true }, ['X']).get('X'), null);
});

test('chooseBatchImage: priority order, trusted aliases, untrusted redirects re-checked', () => {
  const r = parseBatch(BATCH, BATCH.query.pages.map((p) => p.title).concat(BATCH.query.redirects.map((x) => x.from)));
  const pick = (m: ModelRef) => chooseBatchImage(m, r)?.imageSourceUrl ?? null;
  // Exact title wins over the trap "(motorcycle)" → MT-07 redirect.
  assert.equal(pick(ref('1', 'Yamaha', 'MT-03', 'naked')), 'https://en.wikipedia.org/wiki/Yamaha_MT-03');
  // Without the exact page, the redirect to MT-07 is rejected by the matcher.
  const noExact = new Map(r);
  noExact.delete('Yamaha MT-03');
  assert.equal(chooseBatchImage(ref('1', 'Yamaha', 'MT-03', 'naked'), noExact), null);
  // "(scooter)" → list page is ignored; base name "Honda Air Blade" is used.
  assert.equal(pick(ref('2', 'Honda', 'Air Blade 125', 'scooter')), 'https://en.wikipedia.org/wiki/Honda_Air_Blade');
  assert.equal(pick(ref('3', 'Honda', 'MSX 125 (Grom)', 'naked')), 'https://en.wikipedia.org/wiki/Honda_Grom');
  assert.equal(pick(ref('4', 'Yamaha', 'Exciter 150', 'underbone')), 'https://en.wikipedia.org/wiki/Yamaha_Y15ZR');
  assert.equal(pick(ref('5', 'Honda', 'Wave Alpha', 'underbone')), 'https://en.wikipedia.org/wiki/Honda_Wave_series');
  assert.equal(pick(ref('6', 'Honda', 'Vision', 'scooter')), null); // disambiguation, no image
  assert.equal(pick(ref('7', 'Honda', 'Future', 'underbone')), null); // only a logo
  const hit = chooseBatchImage(ref('1', 'Yamaha', 'MT-03'), r)!;
  assert.equal(hit.imageCredit, IMAGE_CREDIT);
  assert.equal(hit.imageUrl, 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Yamaha_MT-03_2020.jpg/960px-Yamaha_MT-03_2020.jpg');
  assert.equal(pick(ref('8', 'Yamaha', 'R15 V4', 'sport')), 'https://en.wikipedia.org/wiki/Yamaha_YZF-R15');
});

test('lookupBatch: one request per 50 titles, maps hits back to model ids', async () => {
  const urls: string[] = [];
  const models = Array.from({ length: 20 }, (_, i) => ref(`x${i}`, 'Honda', `Testbike ${i}`, 'naked'));
  models.push(ref('mt', 'Yamaha', 'MT-03', 'naked'), ref('ab', 'Honda', 'Air Blade 125', 'scooter'));
  const hits = await lookupBatch(async (u) => {
    urls.push(u);
    return BATCH;
  }, models);
  const titles = urls.map((u) => new URL(u).searchParams.get('titles')!.split('|'));
  assert.ok(titles.every((t) => t.length <= MAX_TITLES));
  assert.equal(titles.flat().length, 20 * 3 + 3 + 4); // no duplicates
  assert.equal(urls.length, Math.ceil(titles.flat().length / MAX_TITLES));
  assert.deepEqual([...hits.keys()].sort(), ['ab', 'mt']);
});

// ------------------------------------------------------------------ Commons

test('commonsSearchUrl + phrases', () => {
  const u = new URL(commonsSearchUrl('Honda Wave Alpha'));
  assert.equal(u.origin + u.pathname, 'https://commons.wikimedia.org/w/api.php');
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    action: 'query',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: '"Honda Wave Alpha" filetype:bitmap',
    gsrlimit: '3',
    prop: 'imageinfo',
    iiprop: 'url|extmetadata|mime',
    iiextmetadatafilter: 'LicenseShortName',
    iiurlwidth: '640',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
  });
  assert.deepEqual(commonsPhrases('Honda', 'Air Blade 125', 'scooter'), ['Honda Air Blade 125', 'Honda Air Blade']);
  assert.deepEqual(commonsPhrases('Honda', 'MSX 125 (Grom)', 'naked'), ['Honda MSX 125', 'Honda Grom']);
  assert.deepEqual(commonsPhrases('Honda', 'Future', 'underbone'), ['Honda Future']);
});

test('pickCommonsImage: search order, skips engine/other model/non-JPEG-PNG/foreign host, licence credit', () => {
  const img = pickCommonsImage(COMMONS_WAVE, 'Honda', 'Wave Alpha');
  assert.deepEqual(img, {
    imageUrl:
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1a/Honda_Wave_Alpha_110_(2017),_Hanoi.jpg/960px-Honda_Wave_Alpha_110_(2017),_Hanoi.jpg',
    imageCredit: 'Wikimedia Commons · CC BY-SA 4.0',
    imageSourceUrl: 'https://commons.wikimedia.org/wiki/File:Honda_Wave_Alpha_110_(2017),_Hanoi.jpg',
  });
  // Honda Future file is index 2 but it is another model; for "Future" it is the pick.
  assert.equal(pickCommonsImage(COMMONS_WAVE, 'Honda', 'Future')?.imageCredit, 'Wikimedia Commons · CC0');
  assert.equal(pickCommonsImage(COMMONS_WAVE, 'Yamaha', 'Sirius'), null);
  assert.equal(pickCommonsImage(COMMONS_HTML_LICENCE, 'Yamaha', 'Exciter 150')?.imageCredit, 'Wikimedia Commons · CC BY-SA 2.0');
  // Number conflict: an Exciter 150 file is not an Exciter 155 photo.
  assert.equal(pickCommonsImage(COMMONS_HTML_LICENCE, 'Yamaha', 'Exciter 155 VVA'), null);
  assert.equal(pickCommonsImage(EMPTY, 'Honda', 'Wave Alpha'), null);
  assert.equal(pickCommonsImage({ query: { pages: [{ title: 'File:Honda Wave Alpha.jpg', index: 1 }] } }, 'Honda', 'Wave Alpha'), null);
  // No licence → plain credit; description page must be on Commons.
  const bare = structuredClone(COMMONS_WAVE);
  delete (bare.query.pages[0].imageinfo[0] as { extmetadata?: unknown }).extmetadata;
  assert.equal(pickCommonsImage(bare, 'Honda', 'Wave Alpha')?.imageCredit, 'Wikimedia Commons');
  (bare.query.pages[0].imageinfo[0] as { descriptionurl: string }).descriptionurl = 'https://evil.example/File:x.jpg';
  assert.equal(pickCommonsImage(bare, 'Honda', 'Wave Alpha'), null);
});

test('lookupOne: Commons first, Wikipedia search as fallback', async () => {
  const hosts: string[] = [];
  const get = async (u: string) => {
    const url = new URL(u);
    hosts.push(url.host);
    return url.host.startsWith('commons') ? EMPTY : AIR_BLADE;
  };
  const img = await lookupOne(get, ref('a', 'Honda', 'Air Blade 125', 'scooter'));
  assert.equal(img?.imageSourceUrl, 'https://en.wikipedia.org/wiki/Honda_Air_Blade');
  assert.deepEqual(hosts, ['commons.wikimedia.org', 'commons.wikimedia.org', 'en.wikipedia.org']);
  const none = await lookupOne(async (u) => (u.includes('commons') ? EMPTY : UNRELATED), ref('v', 'Honda', 'Vision'));
  assert.equal(none, null);
});

// ------------------------------------------------------------------ polite client

test('parseRetryAfter: seconds, HTTP date, junk', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  assert.equal(parseRetryAfter('120', now), 120_000);
  assert.equal(parseRetryAfter('Sat, 19 Dec 2026 12:05:00 GMT', now), 300_000);
  assert.equal(parseRetryAfter('Sat, 19 Dec 2026 11:00:00 GMT', now), 0);
  assert.equal(parseRetryAfter('soon', now), null);
  assert.equal(parseRetryAfter(null, now), null);
  assert.equal(parseRetryAfter('99999999', now), 6 * 3600_000); // clamped
});

test('WikimediaClient: serial, ≥ 1000 ms apart, UA + Api-User-Agent headers', async () => {
  const clock = fakeClock();
  const starts: number[] = [];
  let active = 0;
  let peak = 0;
  const fetchFn: FetchFn = async (_u, init) => {
    assert.equal(init.headers['user-agent'], IMAGE_USER_AGENT);
    assert.equal(init.headers['api-user-agent'], IMAGE_USER_AGENT);
    assert.equal(IMAGE_USER_AGENT, 'GarageDo/1.1 (https://github.com/wwwxadieu/garage-do)');
    starts.push(clock.now());
    active++;
    peak = Math.max(peak, active);
    await Promise.resolve();
    clock.t += 250; // request latency
    active--;
    return respond({ body: { ok: 1 } });
  };
  const c = new WikimediaClient({ fetchFn, clock });
  const all = await Promise.all([1, 2, 3, 4, 5].map((i) => c.getJson(`https://en.wikipedia.org/w/api.php?i=${i}`)));
  assert.equal(all.length, 5);
  assert.equal(peak, 1);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= 1000 + 250, `gap ${starts[i] - starts[i - 1]}`);
  assert.equal(c.spacingMs, 1000);
});

test('WikimediaClient: honours Retry-After on 429, exponential backoff without it, reset on success', async () => {
  const clock = fakeClock();
  const plan: Res[] = [
    { status: 429, headers: { 'retry-after': '120' } },
    { status: 429 },
    { status: 503 },
    { status: 200, body: { error: { code: 'maxlag', info: 'Waiting for db: 7 seconds lagged' } }, headers: { 'retry-after': '5' } },
    { status: 200, body: { query: {} } },
    { status: 429 },
  ];
  const starts: number[] = [];
  const c = new WikimediaClient({
    clock,
    fetchFn: async () => {
      starts.push(clock.now());
      return respond(plan.shift()!);
    },
  });
  const pauses: number[] = [];
  for (let i = 0; i < 6; i++) {
    try {
      await c.getJson('https://en.wikipedia.org/w/api.php');
      pauses.push(0);
    } catch (e) {
      assert.ok(e instanceof TransientImageError);
      pauses.push((e as TransientImageError).pauseMs);
    }
  }
  // 429 with Retry-After: 120 s; then backoff 2nd strike = 2 min, 3rd = 4 min; maxlag → its Retry-After 5 s;
  // success resets; the next 429 without header starts again at 1 min.
  assert.deepEqual(pauses, [120_000, 120_000, 240_000, 5_000, 0, 60_000]);
  assert.ok(starts[1] - starts[0] >= 120_000);
  assert.ok(starts[2] - starts[1] >= 120_000);
  assert.ok(starts[3] - starts[2] >= 240_000);
  assert.ok(starts[4] - starts[3] >= 5_000);
  assert.ok(c.paused);
});

test('WikimediaClient: backoff doubles up to 30 min; network errors pause too; permanent API errors do not', async () => {
  const clock = fakeClock();
  let mode: 'net' | 'apierr' = 'net';
  const c = new WikimediaClient({
    clock,
    fetchFn: async () => {
      if (mode === 'net') throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
      return respond({ body: { error: { code: 'badvalue', info: 'x' } } });
    },
  });
  const pauses: number[] = [];
  for (let i = 0; i < 7; i++) {
    await c.getJson('u').catch((e: TransientImageError) => pauses.push(e.pauseMs));
  }
  assert.deepEqual(pauses.map((p) => p / 60_000), [1, 2, 4, 8, 16, 30, 30]);
  mode = 'apierr';
  clock.t = c.pausedUntil + 10_000;
  await assert.rejects(c.getJson('u'), (e: unknown) => e instanceof PermanentImageError && /badvalue/.test(e.message));
  assert.ok(!c.paused);
});

// ------------------------------------------------------------------ queue

/** Fake of the queries ImageQueue runs: due-fragment, load rows, update. */
function fakeSql(models: Record<string, { name: string; brand: string; style?: string }>) {
  const updates: { id: string; url: unknown; credit: unknown }[] = [];
  const LIST = Symbol('list');
  const fn = (first: unknown, ...values: unknown[]): unknown => {
    if (!(Array.isArray(first) && 'raw' in (first as object))) return { [LIST]: first };
    const text = (first as unknown as string[]).join('?');
    if (text.trimStart().startsWith('(m.image_checked_at')) return { fragment: true };
    if (text.includes('SELECT m.id, m.name')) {
      const list = (values.find((v) => v && typeof v === 'object' && LIST in v) as Record<symbol, string[]>)[LIST];
      return Promise.resolve(
        list.filter((id) => models[id]).map((id) => ({ id, name: models[id].name, brand: models[id].brand, style: models[id].style ?? null })),
      );
    }
    if (text.includes('UPDATE catalog_models')) {
      const id = values[values.length - 1] as string;
      const nul = text.includes('image_url = NULL');
      updates.push({ id, url: nul ? null : values[0], credit: nul ? null : values[1] });
      delete models[id]; // now checked
      return Promise.resolve([]);
    }
    return Promise.reject(new Error('unexpected query: ' + text));
  };
  return { sql: fn as unknown as Sql, updates };
}
const silent = { info: () => {}, warn: () => {} };

/** Fake Wikimedia: batch → BATCH, Commons → Wave Alpha files, search → Air Blade / nothing. */
function fakeWikimedia(clock: ReturnType<typeof fakeClock>, opts: { fail429First?: number } = {}) {
  const log: { t: number; kind: string; detail: string }[] = [];
  let fail = opts.fail429First ?? 0;
  const fetchFn: FetchFn = async (u) => {
    const url = new URL(u);
    const kind = url.host.startsWith('commons') ? 'commons' : url.searchParams.has('titles') ? 'batch' : 'search';
    log.push({ t: clock.now(), kind, detail: url.searchParams.get('titles') ?? url.searchParams.get('gsrsearch') ?? '' });
    clock.t += 100;
    if (fail > 0) {
      fail--;
      return respond({ status: 429, headers: { 'retry-after': '30' } });
    }
    if (kind === 'batch') return respond({ body: BATCH });
    if (kind === 'commons') return respond({ body: url.searchParams.get('gsrsearch')!.includes('Wave Alpha') ? COMMONS_WAVE : EMPTY });
    return respond({ body: url.searchParams.get('gsrsearch')!.includes('Lead') ? { query: { pages: [] } } : EMPTY });
  };
  return { fetchFn, log };
}

test('ImageQueue: batch → Commons → search pipeline, misses recorded only after all passes, ≥ 1 s spacing', async () => {
  const clock = fakeClock();
  const { sql, updates } = fakeSql({
    mt: { name: 'MT-03', brand: 'Yamaha', style: 'naked' },
    ab: { name: 'Air Blade 125', brand: 'Honda', style: 'scooter' },
    wa: { name: 'Wave Alpha', brand: 'Honda', style: 'underbone' },
    le: { name: 'Lead', brand: 'Honda', style: 'scooter' },
  });
  // Wave Alpha is found by the batch pass (redirect to Honda Wave series) — remove that page to force Commons.
  const { fetchFn, log } = fakeWikimedia(clock);
  const noWave: FetchFn = async (u, init) => {
    const r = await fetchFn(u, init);
    if (!new URL(u).searchParams.has('titles')) return r;
    const body = structuredClone(BATCH);
    body.query.pages = body.query.pages.filter((p) => p.title !== 'Honda Wave series');
    return { ...r, json: async () => body };
  };
  const qu = new ImageQueue(sql, silent, { enabled: true, fetchFn: noWave, clock });
  qu.enqueue(['mt', 'ab', 'wa', 'le', 'gone', 'mt']);
  await qu.idle();
  const by = Object.fromEntries(updates.map((u) => [u.id, u]));
  assert.match(String(by.mt.url), /Yamaha_MT-03/);
  assert.match(String(by.ab.url), /Honda_Air_Blade/);
  assert.equal(by.wa.credit, 'Wikimedia Commons · CC BY-SA 4.0');
  assert.equal(by.le.url, null);
  assert.equal(updates.length, 4);
  // 1 batch request; Wave Alpha: 1 Commons; Lead: 1 Commons + 2 searches.
  assert.deepEqual(log.map((l) => l.kind), ['batch', 'commons', 'commons', 'search', 'search']);
  for (let i = 1; i < log.length; i++) assert.ok(log[i].t - log[i - 1].t >= 1000, `gap ${log[i].t - log[i - 1].t}`);
  assert.deepEqual(qu.stats, { found: 3, missing: 1, errors: 0, searchBusy: 0 });
  assert.equal(qu.size, 0);
});

test('ImageQueue: 429 is never a miss — waits Retry-After and retries the same models', async () => {
  const clock = fakeClock();
  const { sql, updates } = fakeSql({
    le: { name: 'Lead', brand: 'Honda', style: 'scooter' },
    mt: { name: 'MT-03', brand: 'Yamaha', style: 'naked' },
  });
  const { fetchFn, log } = fakeWikimedia(clock, { fail429First: 2 });
  const warnings: string[] = [];
  const qu = new ImageQueue(sql, { info: () => {}, warn: (m) => warnings.push(m) }, { enabled: true, fetchFn, clock });
  qu.enqueue(['le', 'mt']);
  await qu.idle();
  assert.equal(log[0].kind, 'batch');
  assert.equal(log[1].kind, 'batch');
  assert.equal(log[2].kind, 'batch');
  assert.ok(log[1].t - log[0].t >= 30_000 && log[2].t - log[1].t >= 30_000);
  assert.deepEqual(updates.map((u) => u.id).sort(), ['le', 'mt']);
  assert.equal(updates.find((u) => u.id === 'le')!.url, null); // real miss, after all passes
  assert.equal(qu.stats.errors, 2);
  assert.equal(warnings.length, 0); // 30 s pauses log at info level
});

test('ImageQueue: page views (priority) jump ahead of the background sweep', async () => {
  const clock = fakeClock();
  const models: Record<string, { name: string; brand: string; style?: string }> = {};
  for (let i = 0; i < 25; i++) models[`bg${i}`] = { name: `Bgbike ${i}`, brand: 'Honda', style: 'naked' };
  models.hot = { name: 'MT-03', brand: 'Yamaha', style: 'naked' };
  const { sql, updates } = fakeSql(models);
  const { fetchFn, log } = fakeWikimedia(clock);
  const qu = new ImageQueue(sql, silent, { enabled: true, fetchFn, clock });
  qu.enqueue(Object.keys(models).filter((k) => k.startsWith('bg')));
  qu.enqueue(['hot', 'bg24'], { priority: true });
  await qu.idle();
  // The first batch request already contains the priority models.
  const first = log[0].detail.split('|');
  assert.ok(first.includes('Yamaha MT-03'));
  assert.ok(first.includes('Honda Bgbike 24'));
  assert.equal(updates[0].id, 'hot');
  assert.equal(updates.length, 26);
});

test('ImageQueue: disabled queue ignores work', async () => {
  const { sql } = fakeSql({ a: { name: 'Vision', brand: 'Honda' } });
  const qu = new ImageQueue(sql, silent, { enabled: false });
  qu.enqueue(['a']);
  assert.equal(qu.size, 0);
  assert.equal(await qu.enqueueDue(), 0);
});

// ------------------------------------------------------------------ v1.3.1 (live API findings)

test('cleanImageUrl: only https upload/thumb.wikimedia.org, utm_* stripped', () => {
  assert.equal(
    cleanImageUrl(
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/00/Honda_Wave_125_S_2007.jpg/960px-Honda_Wave_125_S_2007.jpg?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail',
    ),
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/00/Honda_Wave_125_S_2007.jpg/960px-Honda_Wave_125_S_2007.jpg',
  );
  assert.equal(cleanImageUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/X.jpg'), 'https://upload.wikimedia.org/wikipedia/commons/a/ab/X.jpg');
  assert.equal(cleanImageUrl('https://upload.wikimedia.org/x.jpg?utm_source=a&v=2'), 'https://upload.wikimedia.org/x.jpg?v=2');
  for (const bad of [
    'http://thumb.wikimedia.org/x.jpg',
    'https://thumb.wikimedia.org.evil.com/x.jpg',
    'https://evil.com/thumb.wikimedia.org/x.jpg',
    'https://commons.wikimedia.org/x.jpg',
    'https://thumb.wikimedia.org:8443/x.jpg',
    'https://user@thumb.wikimedia.org/x.jpg',
    'not a url',
    null,
  ]) {
    assert.equal(cleanImageUrl(bad), null, String(bad));
  }
});

test('Commons: pages sorted by index; brandless file accepted only when distinctive and complete', () => {
  const img = pickCommonsImage(COMMONS_FUTURE, 'Honda', 'Future');
  assert.equal(img?.imageSourceUrl, 'https://commons.wikimedia.org/wiki/File:Future_125_FI.jpg');
  assert.equal(img?.imageUrl, 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1a/Future_125_FI.jpg/960px-Future_125_FI.jpg');
  assert.ok(brandlessFileMatches('Future 125 FI', 'Honda', 'Future'));
  assert.ok(brandlessFileMatches('Winner X 2022 Hanoi', 'Honda', 'Winner X'));
  assert.ok(!brandlessFileMatches('Yamaha Future 125', 'Honda', 'Future')); // other brand
  assert.ok(!brandlessFileMatches('Honda Future 125', 'Honda', 'Future')); // has our brand → normal matcher
  assert.ok(!brandlessFileMatches('Air Blade 160 2023', 'Honda', 'Air Blade 125')); // number conflict
  assert.ok(!brandlessFileMatches('Air Blade', 'Honda', 'Air Blade 125')); // not all tokens
  assert.ok(!brandlessFileMatches('Street 2020', 'Harley-Davidson', 'Street')); // generic name
  assert.ok(!brandlessFileMatches('MT-03 2020', 'Yamaha', 'MT-03')); // no distinctive word
  assert.equal(pickCommonsImage({ query: { pages: [{ title: 'File:Lead engine.jpg', index: 1 }] } }, 'Honda', 'Lead'), null);
});

test('WikimediaClient: busy search pauses SEARCH only (transient); permanent API errors do not, logged once', async () => {
  const clock = fakeClock();
  const warns: string[] = [];
  let body: unknown = CIRRUS_BUSY;
  const c = new WikimediaClient({
    clock,
    log: { info: () => {}, warn: (m) => warns.push(m) },
    fetchFn: async () => respond({ body }),
  });
  const searchUrl = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=x';
  await assert.rejects(c.getJson(searchUrl), (e: unknown) => e instanceof SearchBusyError && e.pauseMs === 60_000);
  assert.ok(!c.paused);
  assert.ok(c.searchPaused);
  // A paused search fails at once without a request; title lookups are not held back.
  const before = c.requests;
  await assert.rejects(c.getJson(searchUrl), (e: unknown) => e instanceof SearchBusyError);
  assert.equal(c.requests, before);
  body = { error: { code: 'badvalue', info: 'Unrecognized value for parameter "prop"' } };
  await assert.rejects(c.getJson('u'), (e: unknown) => e instanceof PermanentImageError);
  await assert.rejects(c.getJson('u'), (e: unknown) => e instanceof PermanentImageError);
  assert.equal(warns.filter((w) => w.includes('badvalue')).length, 1);
  // A "search busy" code on a non-search (title) request is not search-only: global pause, no spin.
  const g = new WikimediaClient({ clock: fakeClock(), log: { info: () => {}, warn: () => {} }, fetchFn: async () => respond({ body: CIRRUS_BUSY }) });
  await assert.rejects(g.getJson('u'), (e: unknown) => !(e instanceof SearchBusyError));
  assert.ok(g.paused);
});

test('ImageQueue: busy Commons search is retried, never recorded as a miss', async () => {
  const clock = fakeClock();
  const { sql, updates } = fakeSql({ fu: { name: 'Future', brand: 'Honda', style: 'underbone' } });
  let busy = 2;
  const kinds: string[] = [];
  const fetchFn: FetchFn = async (u) => {
    const url = new URL(u);
    const kind = url.host.startsWith('commons') ? 'commons' : url.searchParams.has('titles') ? 'batch' : 'search';
    kinds.push(kind);
    if (kind === 'batch') return respond({ body: BATCH });
    if (kind === 'commons' && busy-- > 0) return respond({ body: CIRRUS_BUSY });
    return respond({ body: kind === 'commons' ? COMMONS_FUTURE : EMPTY });
  };
  const qu = new ImageQueue(sql, silent, { enabled: true, fetchFn, clock });
  qu.enqueue(['fu']);
  await qu.idle();
  assert.deepEqual(kinds, ['batch', 'commons', 'commons', 'commons']);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].credit, 'Wikimedia Commons · CC BY-SA 3.0');
});

test('QC: word-aligned model match, variant conflicts, brand-less file must start with the model', () => {
  assert.ok(!titleMatches('Honda CBR1000RR-R Fireblade SP 2020', 'Honda', 'Blade')); // Blade ≠ Fireblade
  assert.ok(titleMatches('Honda Blade 110 2020', 'Honda', 'Blade'));
  assert.ok(titleMatches('BMW G310R', 'BMW Motorrad', 'G 310 R'));
  assert.ok(!titleMatches('Honda Wave Alpha 2017', 'Honda', 'Wave RSX')); // variant conflict
  assert.ok(!titleMatches('Honda Wave RSX', 'Honda', 'Wave Alpha'));
  assert.ok(titleMatches('Honda Wave Alpha 110', 'Honda', 'Wave Alpha'));
  assert.ok(titleMatches('Yamaha Exciter', 'Yamaha', 'Exciter 155 VVA'));
  assert.ok(!brandlessFileMatches('Vision Express store', 'Honda', 'Vision'));
  assert.ok(!brandlessFileMatches('Vision Express 110', 'Honda', 'Vision 110'));
  assert.ok(!brandlessFileMatches('Back to the Future 125', 'Honda', 'Future 125'));
  assert.ok(brandlessFileMatches('2019 Vision 110 in Hanoi', 'Honda', 'Vision'));
  assert.ok(brandlessFileMatches('Future 125 FI', 'Honda', 'Future 125'));
});

// ------------------------------------------------------------------ v1.5.1 search-only pause

test('WikimediaClient: search busy → searches fail fast without a request, title lookups keep going, ≥ 3 s between searches', async () => {
  const clock = fakeClock();
  const sent: { t: number; search: boolean }[] = [];
  let busy = true;
  const c = new WikimediaClient({
    clock,
    fetchFn: async (u) => {
      const search = new URL(u).searchParams.get('generator') === 'search';
      sent.push({ t: clock.now(), search });
      return respond({ body: search && busy ? CIRRUS_BUSY : { query: {} } });
    },
  });
  const search = commonsSearchUrl('Honda Future');
  const titles = batchTitlesUrl(['Honda Future']);
  await assert.rejects(c.getJson(search), SearchBusyError);
  const t0 = clock.now();
  await c.getJson(titles); // not delayed by the 1-min search pause
  assert.ok(clock.now() - t0 < 5_000);
  await assert.rejects(c.getJson(search), (e: unknown) => e instanceof SearchBusyError && /paused/.test(String(e)));
  assert.equal(sent.length, 2); // the paused search was never sent
  clock.t = c.searchPausedUntil + 1;
  busy = false;
  await c.getJson(search);
  await c.getJson(search);
  const s = sent.filter((x) => x.search);
  assert.ok(s[s.length - 1].t - s[s.length - 2].t >= 3_000);
  assert.equal(c.searchBusyForMs, 0); // reset by a successful search
});

test('ImageQueue: search busy does not block batch titles; parked models retried later; no miss while busy', async () => {
  const clock = fakeClock();
  const { sql, updates } = fakeSql({
    fu: { name: 'Future', brand: 'Honda', style: 'underbone' },
    mt: { name: 'MT-03', brand: 'Yamaha', style: 'naked' },
  });
  let busyUntil = clock.now() + 10 * 60_000; // search busy for 10 minutes
  const log: { t: number; kind: string }[] = [];
  let qu!: ImageQueue;
  const fetchFn: FetchFn = async (u) => {
    const url = new URL(u);
    const kind = url.host.startsWith('commons') ? 'commons' : url.searchParams.has('titles') ? 'batch' : 'search';
    log.push({ t: clock.now(), kind });
    clock.t += 100;
    if (kind === 'batch') return respond({ body: BATCH });
    if (clock.now() < busyUntil) {
      // While search is busy a page view asks for MT-03: it must be served by the batch pass now.
      if (!log.some((l) => l.kind === 'enqueued')) {
        log.push({ t: clock.now(), kind: 'enqueued' });
        qu.enqueue(['mt'], { priority: true });
      }
      return respond({ body: CIRRUS_BUSY });
    }
    return respond({ body: kind === 'commons' ? COMMONS_FUTURE : EMPTY });
  };
  qu = new ImageQueue(sql, silent, { enabled: true, fetchFn, clock });
  qu.enqueue(['fu']);
  await qu.idle();
  const firstBusy = log.find((l) => l.kind === 'commons')!.t;
  const mtBatch = log.filter((l) => l.kind === 'batch')[1];
  assert.ok(mtBatch.t < busyUntil, 'MT-03 title lookup ran while search was paused');
  assert.equal(updates[0].id, 'mt'); // MT-03 saved first, while Future was parked
  assert.match(String(updates[0].url), /Yamaha_MT-03/);
  const fu = updates.find((u) => u.id === 'fu')!;
  assert.equal(fu.credit, 'Wikimedia Commons · CC BY-SA 3.0'); // retried after the pause, found
  assert.equal(updates.length, 2); // no miss recorded in between
  assert.ok(qu.stats.searchBusy >= 1 && firstBusy < busyUntil);
});

test('ImageQueue: search busy for > 1 h → model deferred ~6 h, never recorded as a miss', async () => {
  const clock = fakeClock();
  const { sql, updates } = fakeSql({ fu: { name: 'Future', brand: 'Honda', style: 'underbone' } });
  const start = clock.now();
  const busyUntil = start + 3 * 3600_000;
  const searches: number[] = [];
  const infos: string[] = [];
  const fetchFn: FetchFn = async (u) => {
    const url = new URL(u);
    if (url.searchParams.has('titles')) return respond({ body: BATCH });
    searches.push(clock.now());
    if (clock.now() < busyUntil) return respond({ body: CIRRUS_BUSY });
    return respond({ body: url.host.startsWith('commons') ? COMMONS_FUTURE : EMPTY });
  };
  const qu = new ImageQueue(sql, { info: (m) => infos.push(m), warn: () => {} }, { enabled: true, fetchFn, clock });
  qu.enqueue(['fu']);
  await qu.idle();
  assert.equal(updates.length, 1);
  assert.equal(updates[0].credit, 'Wikimedia Commons · CC BY-SA 3.0');
  // Backoff 1,2,4,8,16,30 min … then (busy > 1 h) a ~6 h deferral: the successful retry is ≥ 6 h after start.
  const gaps = searches.slice(1).map((t, i) => t - searches[i]);
  assert.ok(gaps.some((g) => g >= 6 * 3600_000 - 60_000), JSON.stringify(gaps));
  assert.ok(searches.length < 12, `searches: ${searches.length}`);
  assert.ok(infos.some((m) => /progress: .*searchParked/.test(m)), 'periodic progress log');
});
