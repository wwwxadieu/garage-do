import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  IMAGE_CREDIT,
  IMAGE_USER_AGENT,
  brandAliases,
  findModelImage,
  pickImage,
  searchName,
  searchQueries,
  titleMatches,
  wikiSearchUrl,
} from './images.js';
import { AIR_BLADE, EMPTY, FOREIGN_HOST, G310, MT03, UNRELATED } from './images.fixtures.js';
import { ImageQueue } from './image-queue.js';
import type { Sql } from '../db.js';

test('wikiSearchUrl builds the documented query', () => {
  const u = new URL(wikiSearchUrl('"Yamaha MT-03" motorcycle'));
  assert.equal(u.origin + u.pathname, 'https://en.wikipedia.org/w/api.php');
  const p = Object.fromEntries(u.searchParams);
  assert.deepEqual(p, {
    action: 'query',
    generator: 'search',
    gsrsearch: '"Yamaha MT-03" motorcycle',
    gsrlimit: '3',
    prop: 'pageimages|info',
    piprop: 'thumbnail|name',
    pithumbsize: '640',
    inprop: 'url',
    format: 'json',
    origin: '*',
  });
});

test('search names: brand prefix, Motorrad dropped, Vespa stands alone, aliases stripped', () => {
  assert.equal(searchName('Yamaha', 'MT-03'), 'Yamaha MT-03');
  assert.equal(searchName('BMW Motorrad', 'G 310 R'), 'BMW G 310 R');
  assert.equal(searchName('Piaggio', 'Vespa GTS'), 'Vespa GTS');
  assert.equal(searchName('Honda', 'MSX 125 (Grom)'), 'Honda MSX 125');
  assert.deepEqual(searchQueries('Honda', 'Vision'), ['"Honda Vision" motorcycle', 'Honda Vision motorcycle']);
  assert.deepEqual(brandAliases('Harley-Davidson'), ['harleydavidson', 'harley']);
  assert.ok(brandAliases('Piaggio').includes('vespa'));
});

test('titleMatches accepts the model page and rejects lookalikes', () => {
  const yes: [string, string, string][] = [
    ['Yamaha MT-03', 'Yamaha', 'MT-03'],
    ['Honda Air Blade', 'Honda', 'Air Blade 125'],
    ['Yamaha Exciter', 'Yamaha', 'Exciter 155 VVA'],
    ['BMW G 310 R', 'BMW Motorrad', 'G 310 R'],
    ['Vespa GTS', 'Piaggio', 'Vespa GTS'],
    ['Kawasaki Ninja 400', 'Kawasaki', 'Ninja 400'],
    ['Honda CB150R Streetster', 'Honda', 'CB150R'],
    ['Royal Enfield Classic', 'Royal Enfield', 'Classic 350'],
    ['Harley-Davidson Fat Boy', 'Harley-Davidson', 'Fat Boy'],
    ['Ducati Panigale V4', 'Ducati', 'Panigale V4'],
  ];
  for (const [t, b, m] of yes) assert.ok(titleMatches(t, b, m), `${t} should match ${b} ${m}`);
  const no: [string, string, string][] = [
    ['Yamaha MT-07', 'Yamaha', 'MT-03'],
    ['Kawasaki Ninja 650R', 'Kawasaki', 'Ninja 400'],
    ['BMW G 310 GS', 'BMW Motorrad', 'G 310 R'],
    ['Suzuki Vision', 'Honda', 'Vision'],
    ['Honda', 'Honda', 'Vision'],
    ['List of Honda motorcycles', 'Honda', 'CB150R'],
    ['Honda Vision (disambiguation)', 'Honda', 'Vision'],
    ['Harley-Davidson Road Glide', 'Harley-Davidson', 'Street Glide'],
    ['Honda CBR150R', 'Honda', 'CB150R'],
    ['Honda Super Blackbird', 'Honda', 'Blade'],
  ];
  for (const [t, b, m] of no) assert.ok(!titleMatches(t, b, m), `${t} must not match ${b} ${m}`);
});

test('pickImage follows search order, skips unrelated pages, logos, foreign hosts', () => {
  const mt = pickImage(MT03, 'Yamaha', 'MT-03');
  assert.deepEqual(mt, {
    imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Yamaha_MT-03_2020.jpg/640px-Yamaha_MT-03_2020.jpg',
    imageCredit: IMAGE_CREDIT,
    imageSourceUrl: 'https://en.wikipedia.org/wiki/Yamaha_MT-03',
  });
  assert.equal(pickImage(MT03, 'Yamaha', 'MT-07')?.imageSourceUrl, 'https://en.wikipedia.org/wiki/Yamaha_MT-07');
  assert.equal(pickImage(AIR_BLADE, 'Honda', 'Air Blade 125')?.imageSourceUrl, 'https://en.wikipedia.org/wiki/Honda_Air_Blade');
  assert.equal(pickImage(G310, 'BMW Motorrad', 'G 310 R')?.imageSourceUrl, 'https://en.wikipedia.org/wiki/BMW_G_310_R');
  assert.equal(pickImage(UNRELATED, 'Honda', 'Vision'), null);
  assert.equal(pickImage(FOREIGN_HOST, 'Honda', 'Lead'), null);
  assert.equal(pickImage(EMPTY, 'Honda', 'Lead'), null);
  assert.equal(pickImage(null, 'Honda', 'Lead'), null);
  assert.equal(pickImage({ query: { pages: 'x' } }, 'Honda', 'Lead'), null);
});

test('findModelImage: phrase query first, loose query as fallback, UA header, errors thrown', async () => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchFn = async (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    const q = new URL(url).searchParams.get('gsrsearch')!;
    return { ok: true, status: 200, json: async () => (q.startsWith('"') ? EMPTY : AIR_BLADE) };
  };
  const img = await findModelImage('Honda', 'Air Blade 125', fetchFn);
  assert.equal(img?.imageSourceUrl, 'https://en.wikipedia.org/wiki/Honda_Air_Blade');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].headers['user-agent'], IMAGE_USER_AGENT);
  assert.equal(IMAGE_USER_AGENT, 'GarageDo/1.1 (https://github.com/wwwxadieu/garage-do)');

  const none = await findModelImage('Honda', 'Vision', async () => ({ ok: true, status: 200, json: async () => UNRELATED }));
  assert.equal(none, null);
  await assert.rejects(findModelImage('Honda', 'Vision', async () => ({ ok: false, status: 429, json: async () => ({}) })), /HTTP 429/);
  await assert.rejects(
    findModelImage('Honda', 'Vision', async () => {
      throw new TypeError('fetch failed');
    }),
    /fetch failed/,
  );
});

/** Minimal fake of the two queries ImageQueue runs (select one model / update it). */
function fakeSql(models: Record<string, { name: string; brand: string }>) {
  const updates: { id: string; url: unknown }[] = [];
  const selects: number[] = [];
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?');
    if (text.includes('SELECT m.name')) {
      selects.push(Date.now());
      const m = models[values[0] as string];
      return m ? [m] : [];
    }
    if (text.includes('UPDATE catalog_models')) {
      const id = values[values.length - 1] as string;
      updates.push({ id, url: text.includes('image_url = NULL') ? null : values[0] });
      delete models[id]; // now checked
      return [];
    }
    throw new Error('unexpected query: ' + text);
  }) as unknown as Sql;
  return { sql, updates, selects };
}
const silent = { info: () => {}, warn: () => {} };

test('ImageQueue: dedupes, max 2 concurrent, spaced starts, records hits and misses', async () => {
  const { sql, updates, selects } = fakeSql({
    a: { name: 'MT-03', brand: 'Yamaha' },
    b: { name: 'Vision', brand: 'Honda' },
    c: { name: 'Air Blade 125', brand: 'Honda' },
  });
  let active = 0;
  let peak = 0;
  const starts: number[] = [];
  const fetchFn = async (url: string) => {
    starts.push(Date.now());
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 40));
    active--;
    const q = new URL(url).searchParams.get('gsrsearch')!;
    const body = q.includes('MT-03') ? MT03 : q.includes('Air Blade') ? AIR_BLADE : UNRELATED;
    return { ok: true, status: 200, json: async () => body };
  };
  const qu = new ImageQueue(sql, silent, { enabled: true, fetchFn, spacingMs: 20 });
  qu.enqueue(['a', 'b', 'a', 'c', 'missing']);
  qu.enqueue(['b']);
  await qu.idle();
  assert.ok(peak <= 2, `peak ${peak}`);
  // Job starts are ≥ spacing apart (timer slack 3 ms); 'missing' still takes a slot but does no lookup.
  assert.equal(selects.length, 4);
  for (let i = 1; i < selects.length; i++) assert.ok(selects[i] - selects[i - 1] >= 17, `gap ${selects[i] - selects[i - 1]}`);
  assert.ok(starts.length >= 3);
  assert.deepEqual(updates.map((u) => u.id).sort(), ['a', 'b', 'c']);
  assert.equal(updates.find((u) => u.id === 'b')?.url, null);
  assert.match(String(updates.find((u) => u.id === 'a')?.url), /^https:\/\/upload\.wikimedia\.org\/.*MT-03/);
  assert.deepEqual(qu.stats, { found: 2, missing: 1, errors: 0 });
});

test('ImageQueue: offline → nothing recorded, pauses after 3 failures, never throws', async () => {
  const models: Record<string, { name: string; brand: string }> = {};
  for (let i = 0; i < 6; i++) models[`m${i}`] = { name: `Model ${i}`, brand: 'Honda' };
  const { sql, updates } = fakeSql(models);
  const warnings: string[] = [];
  let calls = 0;
  const qu = new ImageQueue(sql, { info: () => {}, warn: (m) => warnings.push(m) }, {
    enabled: true,
    spacingMs: 0,
    concurrency: 1,
    fetchFn: async () => {
      calls++;
      throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    },
  });
  qu.enqueue(Object.keys(models));
  await qu.idle();
  assert.equal(updates.length, 0);
  assert.equal(calls, 3);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /pausing/);
  // Paused: further enqueues are ignored.
  qu.enqueue(['m5']);
  assert.equal(qu.size, 0);
});

test('ImageQueue: disabled queue ignores work', async () => {
  const { sql } = fakeSql({ a: { name: 'Vision', brand: 'Honda' } });
  const qu = new ImageQueue(sql, silent, { enabled: false });
  qu.enqueue(['a']);
  assert.equal(qu.size, 0);
  assert.equal(await qu.enqueueDue(), 0);
});
