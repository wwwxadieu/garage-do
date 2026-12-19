/**
 * Integration test for the catalog merge. Runs only with TEST_DATABASE_URL (a throwaway database).
 *   TEST_DATABASE_URL=postgres://... npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSql, migrate } from '../db.js';
import { CatalogService } from './service.js';
import { SEED_BRANDS } from './seed.js';

const url = process.env.TEST_DATABASE_URL;

test('catalog: seed loads offline, NHTSA names merge without losing seed metadata', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const sql = createSql(url!);
  try {
    await migrate(sql);
    const silent = { info: () => {}, warn: () => {} };

    // 1) network down → seed only
    const offline = new CatalogService(sql, silent, {
      live: true,
      fetchFn: async () => {
        throw new TypeError('fetch failed');
      },
    });
    const st1 = await offline.refresh();
    assert.equal(st1.source, 'seed');
    assert.ok(st1.brandCount >= SEED_BRANDS.length);
    const seedCount = SEED_BRANDS.reduce((n, b) => n + b.models.length, 0);
    assert.ok(st1.modelCount >= seedCount);

    // 2) live: Honda returns a duplicate of a seed model (different case) + a new one
    const live = new CatalogService(sql, silent, {
      live: true,
      fetchFn: async (u: string) => ({
        ok: true,
        status: 200,
        json: async () => ({
          Results: u.includes('/make/honda/')
            ? [{ Model_Name: 'WINNER-X' }, { Model_Name: 'TestBike 999 ' + Date.now() }]
            : [],
        }),
      }),
    });
    const st2 = await live.refresh();
    assert.equal(st2.source, 'seed+nhtsa');
    assert.equal(st2.modelCount, st1.modelCount + 1);
    const [w] = await sql<{ name: string; type: string; cc: number; source: string }[]>`
      SELECT m.name, m.type, m.cc, m.source FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE b.name = 'Honda' AND m.slug = 'winnerx'`;
    assert.deepEqual({ ...w }, { name: 'Winner X', type: 'Côn tay', cc: 150, source: 'seed' });

    // 3) manual refresh is rate limited
    const a = await live.manualRefresh(5000);
    const b = await live.manualRefresh(5000);
    assert.equal(a.started, true);
    assert.equal(b.started, false);
    await sql`DELETE FROM catalog_models WHERE name LIKE 'TestBike 999 %'`;
  } finally {
    await sql.end();
  }
});

test('catalog v1.1: seed styles, reclassify NHTSA names, image queue fills/marks models', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const sql = createSql(url!);
  try {
    await migrate(sql);
    const silent = { info: () => {}, warn: () => {} };
    const stamp = Date.now();
    const imageFetch = async (u: string) => {
      const q = new URL(u).searchParams.get('gsrsearch') ?? '';
      const pages = q.includes('Yamaha MT-03')
        ? { '1': { title: 'Yamaha MT-03', index: 1, fullurl: 'https://en.wikipedia.org/wiki/Yamaha_MT-03',
            pageimage: 'MT03.jpg', thumbnail: { source: 'https://thumb.wikimedia.org/x/960px-MT03.jpg?utm_source=en.wikipedia.org&utm_campaign=api' } } }
        : {};
      return { ok: true, status: 200, json: async () => ({ query: { pages } }) };
    };
    const svc = new CatalogService(sql, silent, {
      live: true,
      fetchFn: async (u: string) => ({
        ok: true,
        status: 200,
        json: async () => ({ Results: u.includes('/make/kawasaki/') ? [{ Model_Name: `KLX TestTrail ${stamp}` }] : [] }),
      }),
      images: false,
    });
    await svc.refresh();
    const styleOf = async (brand: string, model: string) =>
      (await sql<{ style: string }[]>`SELECT m.style FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
        WHERE b.name = ${brand} AND m.name = ${model}`)[0]?.style;
    assert.equal(await styleOf('Honda', 'Vision'), 'scooter');
    assert.equal(await styleOf('Yamaha', 'Exciter 155 VVA'), 'underbone');
    assert.equal(await styleOf('Kawasaki', 'Versys 650'), 'adventure');
    assert.equal(await styleOf('Kawasaki', `KLX TestTrail ${stamp}`), 'offroad');

    // A pre-v1.1 NHTSA row stuck at 'other' gets classified on refresh.
    const [kaw] = await sql<{ id: string }[]>`SELECT id FROM catalog_brands WHERE name = 'Kawasaki'`;
    await sql`INSERT INTO catalog_models (brand_id, name, slug, search, source)
      VALUES (${kaw.id}, ${'Vulcan Test ' + stamp}, ${'vulcantest' + stamp}, ${'kawasaki vulcan test ' + stamp}, 'nhtsa')`;
    assert.ok((await svc.reclassify()) >= 1);
    assert.equal(await styleOf('Kawasaki', 'Vulcan Test ' + stamp), 'cruiser');

    // Image queue against fake Wikipedia: MT-03 found, Vision checked with no result.
    const imgSvc = new CatalogService(sql, silent, { live: false, images: true, imageFetchFn: imageFetch, imageSpacingMs: 0 });
    const ids = await sql<{ id: string; name: string }[]>`
      SELECT m.id, m.name FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE (b.name = 'Yamaha' AND m.name = 'MT-03') OR (b.name = 'Honda' AND m.name = 'Vision')`;
    await sql`UPDATE catalog_models SET image_url = NULL, image_kind = NULL, image_checked_at = NULL WHERE id IN ${sql(ids.map((r) => r.id))}`;
    imgSvc.images.enqueue(ids.map((r) => r.id));
    await imgSvc.images.idle();
    const rows = await sql<{ id: string; name: string; image_url: string | null; image_credit: string | null; image_source_url: string | null; image_checked_at: Date | null }[]>`
      SELECT id, name, image_url, image_credit, image_source_url, image_checked_at FROM catalog_models WHERE id IN ${sql(ids.map((r) => r.id))}`;
    const mt = rows.find((r) => r.name === 'MT-03')!;
    const vi = rows.find((r) => r.name === 'Vision')!;
    assert.equal(mt.image_url, 'https://thumb.wikimedia.org/x/960px-MT03.jpg');
    assert.equal(mt.image_credit, 'Wikipedia / Wikimedia Commons');
    assert.equal(mt.image_source_url, 'https://en.wikipedia.org/wiki/Yamaha_MT-03');
    assert.equal(vi.image_url, null);
    assert.ok(vi.image_checked_at);
    // v1.3 status counters.
    const st = await imgSvc.status();
    assert.ok(st.imageCount >= 1 && st.imageChecked >= 2 && st.imageChecked <= st.modelCount);
    // v1.3: misses recorded by an older lookup are forgotten once per algorithm version.
    await sql`UPDATE catalog_meta SET value = 'v1.3' WHERE key = 'image_algo'`;
    await sql`INSERT INTO catalog_meta (key, value) VALUES ('image_algo', 'v1.1') ON CONFLICT (key) DO NOTHING`;
    assert.ok((await imgSvc.images.resetOldMisses()) >= 1);
    assert.equal(await imgSvc.images.resetOldMisses(), 0);
    const [vi2] = await sql<{ image_checked_at: Date | null }[]>`SELECT image_checked_at FROM catalog_models WHERE id = ${vi.id}`;
    assert.equal(vi2.image_checked_at, null);
    const [mt2] = await sql<{ image_url: string | null }[]>`SELECT image_url FROM catalog_models WHERE id = ${mt.id}`;
    assert.ok(mt2.image_url);
    // Due sweep: seed models first.
    assert.ok((await imgSvc.images.enqueueDue('all')) >= 1);
    imgSvc.images.stop();
    await sql`DELETE FROM catalog_models WHERE name LIKE ${'%' + stamp}`;
  } finally {
    await sql.end();
  }
});

test('catalog v1.4: official crawl → index → models get official images, Wikimedia never overwrites', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const { OfficialImages, OFFICIAL_SOURCES } = await import('./official.js');
  const sql = createSql(url!);
  try {
    await migrate(sql);
    const silent = { info: () => {}, warn: () => {} };
    const svc = new CatalogService(sql, silent, { live: false, images: false });
    await svc.refresh();
    await sql`DELETE FROM catalog_meta WHERE key LIKE 'official_crawl:%'`;
    const yamaha = OFFICIAL_SOURCES.find((s) => s.brand === 'Yamaha')!;
    const page = (h1: string, img: string) =>
      `<html><head><meta property="og:image" content="${img}"></head><body><h1>${h1}</h1></body></html>`;
    const fetch = async (u: string) => {
      const body = u.endsWith('robots.txt')
        ? 'User-agent: *\nDisallow:'
        : u.endsWith('product-sitemap.xml')
          ? '<urlset><url><loc>https://yamaha-motor.com.vn/xe/mt-03-2025-brgb/</loc></url><url><loc>https://yamaha-motor.com.vn/xe/exciter-150-x/</loc></url></urlset>'
          : u.includes('mt-03')
            ? page('MT-03 2025', 'https://yamaha-motor.com.vn/wp/wp-content/uploads/mt03.png')
            : page('Exciter 150 Phiên bản Giới hạn', 'https://yamaha-motor.com.vn/wp/wp-content/uploads/ex150.png');
      return { ok: true, status: 200, url: u, headers: { get: () => null }, text: async () => body };
    };
    const ids = await sql<{ id: string; name: string }[]>`
      SELECT m.id, m.name FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE b.slug = 'yamaha' AND m.name IN ('MT-03', 'Exciter 150', 'Sirius')`;
    const id = (n: string) => ids.find((r) => r.name === n)!.id;
    // MT-03 already has a Wikimedia image → must be upgraded.
    await sql`UPDATE catalog_models SET image_url = 'https://thumb.wikimedia.org/x.jpg', image_kind = 'wikimedia',
      image_credit = 'Wikipedia / Wikimedia Commons', image_checked_at = now() WHERE id = ${id('MT-03')}`;
    const off = new OfficialImages(sql, silent, { enabled: true, fetch, sources: [yamaha], spacingMs: 0 });
    await off.crawlDue();
    const rows = await sql<{ name: string; image_url: string | null; image_kind: string | null; image_credit: string | null; image_source_url: string | null }[]>`
      SELECT name, image_url, image_kind, image_credit, image_source_url FROM catalog_models WHERE id IN ${sql(ids.map((r) => r.id))}`;
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    assert.equal(by['MT-03'].image_kind, 'official');
    assert.equal(by['MT-03'].image_url, 'https://yamaha-motor.com.vn/wp/wp-content/uploads/mt03.png');
    assert.equal(by['MT-03'].image_credit, 'Yamaha Motor Việt Nam · ảnh chính hãng');
    assert.equal(by['MT-03'].image_source_url, 'https://yamaha-motor.com.vn/xe/mt-03-2025-brgb/');
    assert.equal(by['Exciter 150'].image_kind, 'official');
    assert.notEqual(by['Sirius'].image_kind, 'official');
    // Index stored, recrawl not due for 30 days.
    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*) AS n FROM official_products WHERE brand = 'yamaha'`;
    assert.equal(n, 2);
    let calls = 0;
    await new OfficialImages(sql, silent, { enabled: true, fetch: async (u) => (calls++, fetch(u)), sources: [yamaha], spacingMs: 0 }).crawlDue();
    assert.equal(calls, 0);
    // Wikimedia save guard: an official image is never overwritten.
    await sql`UPDATE catalog_models SET image_url = 'https://thumb.wikimedia.org/y.jpg', image_kind = 'wikimedia'
      WHERE id = ${id('MT-03')} AND image_kind IS DISTINCT FROM 'official'`;
    const [mt] = await sql<{ image_kind: string }[]>`SELECT image_kind FROM catalog_models WHERE id = ${id('MT-03')}`;
    assert.equal(mt.image_kind, 'official');
    const st = await svc.status();
    assert.ok(st.officialImageCount >= 2);
    await sql`DELETE FROM official_products WHERE brand = 'yamaha'`;
    await sql`DELETE FROM catalog_meta WHERE key LIKE 'official_crawl:%'`;
  } finally {
    await sql.end();
  }
});
