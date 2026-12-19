/** v1.5 thumbnails: resize, validation, cache (hit/miss/stale/LRU), coalescing, negative cache, route. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createSql, migrate } from '../db.js';
import {
  ImageThumbs,
  ThumbError,
  imageApiPath,
  imageVersion,
  parseWidth,
  toWebp,
  validateSource,
  type SourceFetch,
} from './thumbs.js';

const url = process.env.TEST_DATABASE_URL;

/** Photo-like 2363×1575 PNG (Honda 360° frame size): smooth gradients + fine noise. */
export async function bigPng(w = 2363, h = 1575): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const cx = x - w / 2;
      const cy = y - h / 2;
      const r = Math.sqrt(cx * cx + cy * cy);
      const n = rnd() * 24;
      raw[i] = Math.min(255, 60 + (x / w) * 120 + n);
      raw[i + 1] = Math.min(255, 50 + (r % 180) / 2 + n);
      raw[i + 2] = Math.min(255, 70 + (y / h) * 100 + Math.sin(x / 37) * 20 + n);
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

test('toWebp: WebP, width ≤ requested, never upscales, keeps aspect ratio; size report', async () => {
  const png = await bigPng();
  const sizes: Record<string, number> = { original: png.length };
  for (const w of [320, 640, 960]) {
    const out = await toWebp(png, w);
    const meta = await sharp(out).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, w);
    assert.equal(meta.height, Math.round((1575 * w) / 2363));
    assert.equal(meta.exif, undefined);
    sizes[`w${w}`] = out.length;
  }
  const small = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#c00' } }).jpeg().toBuffer();
  assert.equal((await sharp(await toWebp(small, 640)).metadata()).width, 200);
  assert.ok(sizes.w960 < sizes.original / 5, JSON.stringify(sizes));
  console.log(`# sizes (bytes): ${JSON.stringify(sizes)}`);
});

test('toWebp refuses garbage and decompression bombs', async () => {
  await assert.rejects(toWebp(Buffer.from('not an image'), 320));
  const bomb = await sharp({ create: { width: 10000, height: 6000, channels: 3, background: '#000' } }).png().toBuffer();
  await assert.rejects(toWebp(bomb, 320), /pixel limit/i);
});

test('parseWidth / imageApiPath / validateSource', () => {
  assert.equal(parseWidth(undefined), 640);
  assert.equal(parseWidth('320'), 320);
  assert.equal(parseWidth('960'), 960);
  for (const bad of ['100', '640px', '1280', '-1', 'abc', '0640']) assert.equal(parseWidth(bad), null, bad);
  assert.equal(imageApiPath('m1', 'https://upload.wikimedia.org/a.jpg'), `/catalog/models/m1/image?v=${imageVersion('https://upload.wikimedia.org/a.jpg')}`);
  assert.equal(imageApiPath('m1', null), null);
  assert.notEqual(imageVersion('a'), imageVersion('b'));
  assert.equal(validateSource('https://thumb.wikimedia.org/x/960px-a.jpg', 'wikimedia', 'honda'), 'wikimedia');
  assert.equal(validateSource('https://thumb.wikimedia.org/x/960px-a.jpg', null, 'honda'), 'wikimedia');
  assert.equal(validateSource('https://evil.example/a.jpg', 'wikimedia', 'honda'), null);
  assert.equal(validateSource('http://upload.wikimedia.org/a.jpg', 'wikimedia', 'honda'), null);
  assert.equal(validateSource('https://cdn.honda.com.vn/motorbike-versions/Image360/x/1.png', 'official', 'honda'), 'official');
  // Host of another brand / unknown brand / host not in the brand's list → refused.
  assert.equal(validateSource('https://yamaha-motor.com.vn/wp/a.png', 'official', 'honda'), null);
  assert.equal(validateSource('https://cdn.honda.com.vn/a.png', 'official', 'suzuki'), null);
  assert.equal(validateSource('https://images.ctfassets.net/x/a.png', 'official', 'ducati'), null); // missing ?w=640
  assert.equal(validateSource('https://images.ctfassets.net/x/a.png?w=640', 'official', 'ducati'), 'official');
});

test('thumbs + route against Postgres: hit/miss/stale/LRU/coalescing/negative cache/400/404', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const sql = createSql(url!);
  try {
    await migrate(sql);
    await sql`DELETE FROM image_cache`;
    const silent = { info: () => {}, warn: () => {} };
    const png = await bigPng(1200, 800);
    const [brand] = await sql<{ id: string }[]>`
      INSERT INTO catalog_brands (name, slug, rank, source) VALUES ('Thumbtest', 'thumbtest', 999, 'seed')
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
    const mk = async (name: string, img: string | null, kind: string | null) =>
      (
        await sql<{ id: string }[]>`
          INSERT INTO catalog_models (brand_id, name, slug, search, source, image_url, image_kind)
          VALUES (${brand.id}, ${name}, ${name.toLowerCase()}, ${name.toLowerCase()}, 'seed', ${img}, ${kind})
          ON CONFLICT (brand_id, slug) DO UPDATE SET image_url = EXCLUDED.image_url, image_kind = EXCLUDED.image_kind
          RETURNING id`
      )[0].id;
    const a = await mk('A', 'https://upload.wikimedia.org/a.png', 'wikimedia');
    const b = await mk('B', 'https://upload.wikimedia.org/b.png', 'wikimedia');
    const bad = await mk('Bad', 'https://evil.example/x.png', 'wikimedia');
    const none = await mk('None', null, null);
    const broken = await mk('Broken', 'https://upload.wikimedia.org/broken.png', 'wikimedia');

    const calls: string[] = [];
    let release: () => void = () => {};
    let gate: Promise<void> | null = null;
    const fetchSource: SourceFetch = async (u) => {
      calls.push(u);
      if (gate) await gate;
      if (u.includes('broken')) throw new Error('HTTP 404');
      return png;
    };
    const t = new ImageThumbs(sql, silent, { fetchSource, maxCacheBytes: 10_000_000 });

    // Coalescing: 5 concurrent requests for the same key → one download, one resize.
    gate = new Promise((r) => (release = r));
    const many = Array.from({ length: 5 }, () => t.get(a, 320));
    await new Promise((r) => setTimeout(r, 50));
    release();
    gate = null;
    const res = await Promise.all(many);
    assert.equal(calls.length, 1);
    assert.ok(res.every((r) => r.etag === res[0].etag));
    assert.equal((await sharp(res[0].bytes).metadata()).width, 320);
    // Other width of the same image reuses the original (memo), cache hit afterwards.
    await t.get(a, 640);
    assert.equal(calls.length, 1);
    const hit = await t.get(a, 320);
    assert.equal(hit.etag, res[0].etag);
    assert.equal(t.stats.hits, 1);

    // Stale: the model's image changes → cached row ignored and replaced.
    await sql`UPDATE catalog_models SET image_url = 'https://upload.wikimedia.org/a2.png' WHERE id = ${a}`;
    await t.get(a, 320);
    assert.equal(calls.at(-1), 'https://upload.wikimedia.org/a2.png');
    const [row] = await sql<{ source_url: string }[]>`SELECT source_url FROM image_cache WHERE model_id = ${a} AND width = 320`;
    assert.equal(row.source_url, 'https://upload.wikimedia.org/a2.png');

    // 404s and refused hosts.
    await assert.rejects(t.get('00000000-0000-0000-0000-000000000000', 640), (e: ThumbError) => e.status === 404);
    await assert.rejects(t.get(none, 640), (e: ThumbError) => e.status === 404);
    const before = calls.length;
    await assert.rejects(t.get(bad, 640), (e: ThumbError) => e.status === 404);
    assert.equal(calls.length, before); // never fetched

    // Fetch failure → 502, then negative-cached (no second download).
    await assert.rejects(t.get(broken, 640), (e: ThumbError) => e.status === 502);
    await assert.rejects(t.get(broken, 320), (e: ThumbError) => e.status === 502);
    assert.equal(calls.filter((c) => c.includes('broken')).length, 1);

    // LRU: cap so only ~2 rows fit; least recently used goes first.
    const [{ total }] = await sql<{ total: number }[]>`SELECT sum(size)::int AS total FROM image_cache`;
    await sql`UPDATE image_cache SET last_used_at = now() - interval '2 days' WHERE model_id = ${a} AND width = 640`;
    const small = new ImageThumbs(sql, silent, { fetchSource, maxCacheBytes: total });
    await small.get(b, 320); // pushes the total over the cap
    const left = await sql<{ model_id: string; width: number }[]>`SELECT model_id, width FROM image_cache`;
    assert.ok(!left.some((r) => r.model_id === a && r.width === 640), 'oldest evicted');
    assert.ok(left.some((r) => r.model_id === b && r.width === 320), 'newest kept');

    // Route: public, 400 for bad width, 404 unknown model, webp + cache headers + 304.
    const { buildApp } = await import('../app.js');
    const { CatalogService } = await import('./service.js');
    const catalog = new CatalogService(sql, silent, { live: false, images: false, thumbFetch: fetchSource });
    const app = await buildApp({
      sql,
      catalog,
      isReady: () => true,
      config: { port: 0, host: '127.0.0.1', databaseUrl: url!, jwtSecret: 'x'.repeat(40), isProduction: false, catalogFetch: false, logLevel: 'silent' },
    });
    try {
      assert.equal((await app.inject(`/catalog/models/${a}/image?w=123`)).statusCode, 400);
      assert.equal((await app.inject(`/catalog/models/not-a-uuid/image`)).statusCode, 404);
      assert.equal((await app.inject(`/catalog/models/00000000-0000-0000-0000-000000000000/image`)).statusCode, 404);
      const ok = await app.inject(`/catalog/models/${b}/image?w=640&v=abc`);
      assert.equal(ok.statusCode, 200);
      assert.equal(ok.headers['content-type'], 'image/webp');
      assert.equal(ok.headers['cache-control'], 'public, max-age=300', 'stale/unknown v= → short cache');
      const [{ image_url: bUrl }] = await sql<{ image_url: string }[]>`SELECT image_url FROM catalog_models WHERE id = ${b}`;
      const cur = await app.inject(`/catalog/models/${b}/image?w=640&v=${imageVersion(bUrl)}`);
      assert.match(String(cur.headers['cache-control']), /max-age=2592000, immutable/);
      assert.equal((await sharp(ok.rawPayload).metadata()).width, 640);
      const again = await app.inject({ url: `/catalog/models/${b}/image?w=640`, headers: { 'if-none-match': String(ok.headers.etag) } });
      assert.equal(again.statusCode, 304);
      const fail = await app.inject(`/catalog/models/${broken}/image?w=320`);
      assert.equal(fail.statusCode, 502);
      assert.equal(fail.json().error.code, 'image_unavailable');
      // Catalog list exposes the API path with a version of the current source URL.
      catalog.stop();
    } finally {
      await app.close();
    }
    await sql`DELETE FROM catalog_models WHERE brand_id = ${brand.id}`;
    await sql`DELETE FROM catalog_brands WHERE id = ${brand.id}`;
  } finally {
    await sql.end();
  }
});
