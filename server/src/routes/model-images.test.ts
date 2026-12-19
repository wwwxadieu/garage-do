/** v1.6 member sample photos: processing (metadata stripped, resize, rotate), permissions, guards, rate limit, routes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createSql, migrate } from '../db.js';
import { UploadLimiter, processMemberImage, MemberImageError } from '../catalog/member-images.js';
import { isMemberMarker, validateSource, type SourceFetch } from '../catalog/thumbs.js';

const url = process.env.TEST_DATABASE_URL;

/** 2400×1200 JPEG with EXIF orientation 6 (rotate 90°), camera make, artist and GPS position. */
async function gpsJpeg(): Promise<Buffer> {
  return sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#468' } })
    .jpeg()
    .withExif({
      IFD0: { Make: 'TestCam', Artist: 'Secret Person' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '10/1 46/1 30/1', GPSLongitudeRef: 'E', GPSLongitude: '106/1 41/1 0/1' },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer();
}
const hasGpsPointer = (exif: Buffer) => exif.includes(Buffer.from([0x88, 0x25])) || exif.includes(Buffer.from([0x25, 0x88]));

test('processMemberImage: EXIF/GPS stripped, auto-rotated, fitted inside 1600 px, WebP', async () => {
  const input = await gpsJpeg();
  const inMeta = await sharp(input).metadata();
  assert.ok(inMeta.exif && hasGpsPointer(inMeta.exif), 'fixture carries a GPS IFD');
  assert.equal(inMeta.orientation, 6);
  assert.ok(input.includes(Buffer.from('Secret Person')));

  const out = await processMemberImage(input);
  const meta = await sharp(out.bytes).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.exif, undefined, 'no EXIF at all (GPS gone)');
  assert.equal(meta.xmp, undefined);
  assert.equal(meta.iptc, undefined);
  assert.equal(meta.icc, undefined);
  assert.equal(meta.orientation, undefined);
  assert.ok(!out.bytes.includes(Buffer.from('Secret Person')));
  assert.ok(!out.bytes.includes(Buffer.from('TestCam')));
  // Rotated by the EXIF orientation (portrait), longest side 1600.
  assert.deepEqual([meta.width, meta.height, out.width, out.height], [800, 1600, 800, 1600]);

  // Small images are never upscaled; PNG + WebP accepted.
  const small = await sharp({ create: { width: 300, height: 200, channels: 4, background: '#0a0' } }).png().toBuffer();
  const s = await processMemberImage(small);
  assert.deepEqual([s.width, s.height], [300, 200]);
  const webp = await sharp({ create: { width: 500, height: 400, channels: 3, background: '#00a' } }).webp().toBuffer();
  assert.equal((await processMemberImage(webp)).width, 500);
});

test('processMemberImage refuses garbage, GIF/SVG, HEIC it cannot decode, decompression bombs', async () => {
  await assert.rejects(processMemberImage(Buffer.from('hello world, not an image')), MemberImageError);
  await assert.rejects(processMemberImage(Buffer.alloc(0)), MemberImageError);
  const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).gif().toBuffer();
  await assert.rejects(processMemberImage(gif), /JPEG, PNG, WebP/);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  await assert.rejects(processMemberImage(svg), MemberImageError);
  // Fake HEIC container (ftypheic) → clear message.
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(40)]);
  await assert.rejects(processMemberImage(heic), /HEIC/);
  const bomb = await sharp({ create: { width: 10000, height: 6000, channels: 3, background: '#000' } }).png().toBuffer();
  await assert.rejects(processMemberImage(bomb), MemberImageError);
});

test('UploadLimiter: 20 per hour per user, sliding window', () => {
  let now = 0;
  const l = new UploadLimiter(20, 3600_000, () => now);
  for (let i = 0; i < 20; i++) assert.equal(l.take('a'), 0);
  assert.ok(l.take('a') > 0);
  assert.equal(l.take('b'), 0, 'other users unaffected');
  now = 3600_000;
  assert.equal(l.take('a'), 0, 'window slid');
});

test('member marker validation', () => {
  const m = 'member:0e8a3c1c-1f2b-4c5d-9e6f-0123456789ab:0123456789abcdef';
  assert.ok(isMemberMarker(m));
  assert.equal(validateSource(m, 'user', 'honda'), 'user');
  assert.equal(validateSource('https://upload.wikimedia.org/a.jpg', 'user', 'honda'), null);
  assert.equal(validateSource(m, 'wikimedia', 'honda'), null);
  assert.ok(!isMemberMarker('member:x:y'));
});

/** multipart/form-data body with one `file` part. */
function multipart(file: Buffer, filename = 'photo.jpg', type = 'image/jpeg', field = 'file') {
  const boundary = '----gdtest' + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

test('v1.6 routes against Postgres: upload, serve, permissions, delete, guards, rate limit, use-as-model-image', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const sql = createSql(url!);
  const silent = { info: () => {}, warn: () => {} };
  try {
    await migrate(sql);
    await sql`DELETE FROM users WHERE email LIKE '%@v16.test'`;
    const [brand] = await sql<{ id: string }[]>`
      INSERT INTO catalog_brands (name, slug, rank, source) VALUES ('Membertest', 'membertest', 998, 'seed')
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
    await sql`DELETE FROM catalog_models WHERE brand_id = ${brand.id}`;
    const mk = async (name: string, img: string | null, kind: string | null) =>
      (
        await sql<{ id: string }[]>`
          INSERT INTO catalog_models (brand_id, name, slug, search, source, image_url, image_kind, image_checked_at)
          VALUES (${brand.id}, ${name}, ${name.toLowerCase()}, ${'membertest ' + name.toLowerCase()}, 'seed', ${img}, ${kind}, now())
          RETURNING id`
      )[0].id;
    const empty = await mk('Empty', null, null);
    const empty2 = await mk('Empty2', null, null);
    const empty3 = await mk('Empty3', null, null);
    const fresh = await mk('Fresh', null, null);
    const wiki = await mk('Wiki', 'https://upload.wikimedia.org/w.jpg', 'wikimedia');
    const official = await mk('Official', 'https://cdn.honda.com.vn/motorbike-versions/Image360/x/1.png', 'official');

    const fetched: string[] = [];
    const thumbFetch: SourceFetch = async (u) => {
      fetched.push(u);
      throw new Error('no network in tests');
    };
    const { buildApp } = await import('../app.js');
    const { CatalogService } = await import('../catalog/service.js');
    const catalog = new CatalogService(sql, silent, { live: false, images: false, thumbFetch, thumbWarm: false });
    const app = await buildApp({
      sql,
      catalog,
      isReady: () => true,
      config: { port: 0, host: '127.0.0.1', databaseUrl: url!, jwtSecret: 'x'.repeat(40), isProduction: false, catalogFetch: false, logLevel: 'silent' },
    });
    try {
      const register = async (name: string) => {
        const r = await app.inject({
          method: 'POST',
          url: '/auth/register',
          payload: { email: `${name.toLowerCase()}@v16.test`, password: 'matkhau123', displayName: name },
        });
        assert.equal(r.statusCode, 201, r.body);
        return { auth: { authorization: `Bearer ${r.json().token}` }, id: r.json().user.id as string };
      };
      const alice = await register('Alice');
      const bob = await register('Bob');
      const jpeg = await gpsJpeg();
      const upload = (id: string, who: { auth: Record<string, string> }, body = jpeg, filename?: string) => {
        const mp = multipart(body, filename);
        return app.inject({ method: 'POST', url: `/catalog/models/${id}/image`, payload: mp.payload, headers: { ...mp.headers, ...who.auth } });
      };

      // Auth required.
      const mp0 = multipart(jpeg);
      assert.equal((await app.inject({ method: 'POST', url: `/catalog/models/${empty}/image`, payload: mp0.payload, headers: mp0.headers })).statusCode, 401);

      // Upload → model DTO with member image.
      const up = await upload(empty, alice);
      assert.equal(up.statusCode, 200, up.body);
      const m1 = up.json();
      assert.equal(m1.imageKind, 'user');
      assert.equal(m1.imageCredit, 'Ảnh thành viên · Alice');
      assert.equal(m1.imageUrl, null);
      assert.equal(m1.imageSourceUrl, null);
      assert.equal(m1.imageUploadedByMe, true);
      assert.match(m1.imageApiUrl, new RegExp(`^/catalog/models/${empty}/image\\?v=[0-9a-f]{10}$`));
      const [stored] = await sql<{ bytes: Buffer; width: number; height: number; user_id: string }[]>`
        SELECT bytes, width, height, user_id FROM model_user_images WHERE model_id = ${empty}`;
      assert.equal(stored.user_id, alice.id);
      assert.deepEqual([stored.width, stored.height], [800, 1600]);
      const sm = await sharp(Buffer.from(stored.bytes)).metadata();
      assert.equal(sm.format, 'webp');
      assert.equal(sm.exif, undefined, 'stored copy has no EXIF/GPS');

      // Everyone sees it; only the uploader has imageUploadedByMe.
      const listBob = (await app.inject({ url: '/catalog/models?q=membertest', headers: bob.auth })).json();
      const seen = listBob.find((x: { id: string }) => x.id === empty);
      assert.equal(seen.imageKind, 'user');
      assert.equal(seen.imageUploadedByMe, false);
      assert.equal(seen.imageApiUrl, m1.imageApiUrl);
      const listAlice = (await app.inject({ url: '/catalog/models?q=membertest', headers: alice.auth })).json();
      assert.equal(listAlice.find((x: { id: string }) => x.id === empty).imageUploadedByMe, true);
      assert.equal(listAlice.find((x: { id: string }) => x.id === wiki).imageUploadedByMe, false);

      // Public GET serves resized WebP from the stored bytes (no network), cached, immutable with v=.
      const v = m1.imageApiUrl.split('v=')[1];
      for (const w of [320, 640, 960]) {
        const g = await app.inject(`/catalog/models/${empty}/image?w=${w}&v=${v}`);
        assert.equal(g.statusCode, 200, g.body);
        assert.equal(g.headers['content-type'], 'image/webp');
        assert.match(String(g.headers['cache-control']), /immutable/);
        const gm = await sharp(g.rawPayload).metadata();
        assert.equal(gm.width, Math.min(w, 800), `w=${w}`);
        assert.equal(gm.exif, undefined);
      }
      assert.equal(fetched.length, 0, 'member images are never fetched over the network');
      const [{ n: cached }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM image_cache WHERE model_id = ${empty}`;
      assert.equal(cached, 3);

      // Replace by another member: new version, old cache rows dropped, credit + uploader change.
      const up2 = await upload(empty, bob, await sharp({ create: { width: 1000, height: 700, channels: 3, background: '#a40' } }).jpeg().toBuffer());
      assert.equal(up2.statusCode, 200, up2.body);
      assert.notEqual(up2.json().imageApiUrl, m1.imageApiUrl, 'v= changes on every upload');
      assert.equal(up2.json().imageCredit, 'Ảnh thành viên · Bob');
      const [{ n: cached2 }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM image_cache WHERE model_id = ${empty}`;
      assert.equal(cached2, 0);
      const g2 = await app.inject(`${up2.json().imageApiUrl}&w=640`);
      assert.equal((await sharp(g2.rawPayload).metadata()).width, 640);

      // Official / Wikimedia images can't be replaced (409), unknown model 404, bad file 400, >10 MB 413.
      assert.equal((await upload(wiki, alice)).statusCode, 409);
      assert.equal((await upload(official, alice)).statusCode, 409);
      assert.equal((await upload('00000000-0000-0000-0000-000000000000', alice)).statusCode, 404);
      const bad = await upload(empty2, alice, Buffer.from('definitely not an image'));
      assert.equal(bad.statusCode, 400);
      assert.equal(bad.json().error.code, 'validation');
      const huge = await upload(empty2, alice, Buffer.concat([jpeg, Buffer.alloc(10 * 1024 * 1024)]));
      assert.equal(huge.statusCode, 413);
      assert.match(huge.json().error.message, /10 MB/);
      const [w2] = await sql<{ image_kind: string | null }[]>`SELECT image_kind FROM catalog_models WHERE id = ${empty2}`;
      assert.equal(w2.image_kind, null, 'failed uploads change nothing');
      // 5–10 MB is accepted: the per-route 10 MB limit overrides the global 5 MB photo limit.
      const noise = Buffer.alloc(1700 * 1500 * 3);
      for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
      const bigPng = await sharp(noise, { raw: { width: 1700, height: 1500, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
      assert.ok(bigPng.length > 5 * 1024 * 1024 && bigPng.length < 10 * 1024 * 1024, String(bigPng.length));
      const big = await upload(empty2, alice, bigPng);
      assert.equal(big.statusCode, 200, big.body);
      await sql`DELETE FROM model_user_images WHERE model_id = ${empty2}`;

      // Automated sources never overwrite a member image (Wikimedia queue save, both found and miss; official apply).
      await sql`
        UPDATE catalog_models SET image_url = 'https://upload.wikimedia.org/x.jpg', image_kind = 'wikimedia'
        WHERE id = ${empty} AND image_kind IS DISTINCT FROM 'official' AND image_kind IS DISTINCT FROM 'user'`;
      const queue = catalog.images as unknown as { save(id: string, img: unknown): Promise<void> };
      await queue.save(empty, { imageUrl: 'https://upload.wikimedia.org/y.jpg', imageCredit: 'Wikimedia Commons', imageSourceUrl: 'https://commons.wikimedia.org/wiki/File:y.jpg' });
      await queue.save(empty, null);
      await sql`INSERT INTO official_products (url, brand, title, image_url, position)
                VALUES ('https://www.honda.com.vn/xe-may/empty', 'membertest', 'Membertest Empty', 'https://cdn.honda.com.vn/motorbike-versions/Image360/e/1.png', 1),
                       ('https://www.honda.com.vn/xe-may/fresh', 'membertest', 'Membertest Fresh', 'https://cdn.honda.com.vn/motorbike-versions/Image360/f/1.png', 2)
                ON CONFLICT (url) DO NOTHING`;
      const { OFFICIAL_SOURCES } = await import('../catalog/official.js');
      const honda = OFFICIAL_SOURCES.find((s) => s.brand === 'Honda')!;
      const appliedOther = await catalog.official.applyBrand({ ...honda, brand: 'Membertest' });
      const [after] = await sql<{ image_kind: string; image_credit: string }[]>`SELECT image_kind, image_credit FROM catalog_models WHERE id = ${empty}`;
      assert.deepEqual([after.image_kind, after.image_credit], ['user', 'Ảnh thành viên · Bob']);
      assert.equal(appliedOther, 1, 'official matcher applied to the model without image only');
      const [fr] = await sql<{ image_kind: string }[]>`SELECT image_kind FROM catalog_models WHERE id = ${fresh}`;
      assert.equal(fr.image_kind, 'official', 'control: the same product index does apply to a model without image');
      await sql`DELETE FROM official_products WHERE brand = 'membertest'`;

      // Delete: only the uploader (Bob now); others 403; model without member image 404.
      assert.equal((await app.inject({ method: 'DELETE', url: `/catalog/models/${empty}/image`, headers: alice.auth })).statusCode, 403);
      assert.equal((await app.inject({ method: 'DELETE', url: `/catalog/models/${wiki}/image`, headers: alice.auth })).statusCode, 404);
      const del = await app.inject({ method: 'DELETE', url: `/catalog/models/${empty}/image`, headers: bob.auth });
      assert.equal(del.statusCode, 200, del.body);
      assert.equal(del.json().imageKind, null);
      assert.equal(del.json().imageApiUrl, null);
      const [reset] = await sql<{ image_url: string | null; image_kind: string | null; image_checked_at: Date | null }[]>`
        SELECT image_url, image_kind, image_checked_at FROM catalog_models WHERE id = ${empty}`;
      assert.deepEqual(reset, { image_url: null, image_kind: null, image_checked_at: null }, 'back to no image, due for lookup');
      assert.equal((await sql`SELECT 1 FROM model_user_images WHERE model_id = ${empty}`).length, 0);
      assert.equal((await app.inject(`/catalog/models/${empty}/image?w=320`)).statusCode, 404);

      // use-as-model-image: owner only, photo must belong to that bike, bike must have a model.
      const bikeRes = await app.inject({ method: 'POST', url: '/bikes', headers: alice.auth, payload: { brandName: 'Membertest', modelName: 'Empty3', modelId: empty3 } });
      assert.equal(bikeRes.statusCode, 201, bikeRes.body);
      const bike = bikeRes.json();
      assert.equal(bike.modelImageKind, null);
      const photoMp = multipart(jpeg);
      const boundary = photoMp.headers['content-type'].split('boundary=')[1];
      const photoBody = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\nbike\r\n--${boundary}\r\nContent-Disposition: form-data; name="bikeId"\r\n\r\n${bike.id}\r\n`),
        photoMp.payload,
      ]);
      const ph = await app.inject({ method: 'POST', url: '/photos', payload: photoBody, headers: { ...photoMp.headers, ...alice.auth } });
      assert.equal(ph.statusCode, 201, ph.body);
      const photoId = ph.json().id;
      const useUrl = `/bikes/${bike.id}/photos/${photoId}/use-as-model-image`;
      assert.equal((await app.inject({ method: 'POST', url: useUrl, headers: bob.auth })).statusCode, 404, "not Bob's bike");
      const bobBike = (await app.inject({ method: 'POST', url: '/bikes', headers: bob.auth, payload: { brandName: 'Membertest', modelName: 'Empty3', modelId: empty3 } })).json();
      assert.equal(
        (await app.inject({ method: 'POST', url: `/bikes/${bobBike.id}/photos/${photoId}/use-as-model-image`, headers: bob.auth })).statusCode,
        404,
        "Alice's photo through Bob's bike",
      );
      const manual = (await app.inject({ method: 'POST', url: '/bikes', headers: alice.auth, payload: { brandName: 'X', modelName: 'Tự chế' } })).json();
      assert.equal((await app.inject({ method: 'POST', url: `/bikes/${manual.id}/photos/${photoId}/use-as-model-image`, headers: alice.auth })).statusCode, 400, 'bike without catalog model');
      const other = (await app.inject({ method: 'POST', url: '/bikes', headers: alice.auth, payload: { brandName: 'Membertest', modelName: 'Empty2', modelId: empty2 } })).json();
      assert.equal((await app.inject({ method: 'POST', url: `/bikes/${other.id}/photos/${photoId}/use-as-model-image`, headers: alice.auth })).statusCode, 404, 'photo of another bike');
      const used = await app.inject({ method: 'POST', url: useUrl, headers: alice.auth });
      assert.equal(used.statusCode, 200, used.body);
      assert.equal(used.json().model.imageKind, 'user');
      assert.equal(used.json().model.imageUploadedByMe, true);
      assert.equal(used.json().bike.modelImageKind, 'user');
      assert.equal(used.json().bike.modelImageUrl, null);
      assert.equal(used.json().bike.modelImageCredit, 'Ảnh thành viên · Alice');
      assert.equal(used.json().bike.modelImageUploadedByMe, true);
      assert.ok(used.json().bike.modelImageApiUrl);
      const [st] = await sql<{ bytes: Buffer }[]>`SELECT bytes FROM model_user_images WHERE model_id = ${empty3}`;
      assert.equal((await sharp(Buffer.from(st.bytes)).metadata()).exif, undefined, 'bike photo copy stripped too');
      // Bob's bike on the same model sees it, not as his.
      const bobBikes = (await app.inject({ url: '/bikes', headers: bob.auth })).json();
      assert.equal(bobBikes[0].modelImageKind, 'user');
      assert.equal(bobBikes[0].modelImageUploadedByMe, false);
      // Bike linked to a Wikimedia model → 409.
      const wikiBike = (await app.inject({ method: 'POST', url: '/bikes', headers: alice.auth, payload: { brandName: 'Membertest', modelName: 'Wiki', modelId: wiki } })).json();
      await sql`UPDATE photos SET bike_id = ${wikiBike.id} WHERE id = ${photoId}`;
      assert.equal((await app.inject({ method: 'POST', url: `/bikes/${wikiBike.id}/photos/${photoId}/use-as-model-image`, headers: alice.auth })).statusCode, 409);

      // Account deletion removes the member's photos and resets the models (trigger).
      await sql`DELETE FROM users WHERE id = ${alice.id}`;
      const [gone] = await sql<{ image_kind: string | null }[]>`SELECT image_kind FROM catalog_models WHERE id = ${empty3}`;
      assert.equal(gone.image_kind, null);

      // Rate limit: 20 uploads / hour / user (shared by both endpoints) → 21st is 429 with Retry-After.
      const tiny = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#333' } }).jpeg().toBuffer();
      let ok = 0;
      for (let i = 0; i < 20; i++) if ((await upload(empty2, bob, tiny)).statusCode === 200) ok++;
      assert.equal(ok, 20 - 1, 'one of Bob\'s 20 attempts was spent above');
      const limited = await upload(empty2, bob, tiny);
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.json().error.code, 'rate_limited');
      assert.ok(Number(limited.headers['retry-after']) > 0);
      catalog.stop();
    } finally {
      await app.close();
    }
    await sql`DELETE FROM users WHERE email LIKE '%@v16.test'`;
    await sql`DELETE FROM catalog_models WHERE brand_id = ${brand.id}`;
    await sql`DELETE FROM catalog_brands WHERE id = ${brand.id}`;
  } finally {
    await sql.end();
  }
});
