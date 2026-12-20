/** v1.8: status of the bike itself (owned / incoming / sold), migration 008, stats, backward compatibility. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSql, migrate } from '../db.js';
import { parse } from '../validate.js';
import { BIKE_LABELS, BikeCreate, BikePatch } from './bikes.js';
import type { ApiError } from '../errors.js';

const url = process.env.TEST_DATABASE_URL;
const MIGRATIONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');

const msgOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as ApiError).message;
  }
  return null;
};

test('validation: bike status/expectedAt/soldPrice/soldAt; old payloads default to owned', () => {
  const old = parse(BikeCreate, { brandName: 'Honda', modelName: 'Winner X' }, BIKE_LABELS);
  assert.equal(old.status, 'owned');
  assert.equal(old.expectedAt, undefined);
  for (const s of ['owned', 'incoming', 'sold']) assert.equal(parse(BikePatch, { status: s }, BIKE_LABELS).status, s);
  // an old PATCH (v1.0 shape) leaves the status untouched
  assert.equal(parse(BikePatch, { nickname: 'Bé Xanh' }, BIKE_LABELS).status, undefined);
  const inc = parse(BikeCreate, { brandName: 'Yamaha', modelName: 'R15', status: 'incoming', expectedAt: '2026-12-28' }, BIKE_LABELS);
  assert.equal(inc.expectedAt, '2026-12-28');
  const sold = parse(BikePatch, { status: 'sold', soldPrice: 45_000_000, soldAt: '2026-12-10' }, BIKE_LABELS);
  assert.deepEqual([sold.soldPrice, sold.soldAt], [45_000_000, '2026-12-10']);
  assert.equal(msgOf(() => parse(BikePatch, { status: 'lost' }, BIKE_LABELS)), 'Trạng thái xe không hợp lệ');
  assert.equal(msgOf(() => parse(BikePatch, { status: 'ordered' }, BIKE_LABELS)), 'Trạng thái xe không hợp lệ');
  assert.equal(msgOf(() => parse(BikePatch, { expectedAt: '2026-02-30' }, BIKE_LABELS)), 'Ngày xe về không hợp lệ');
  assert.equal(msgOf(() => parse(BikePatch, { soldAt: '10/12/2026' }, BIKE_LABELS)), 'Ngày bán xe không hợp lệ');
  assert.equal(msgOf(() => parse(BikePatch, { soldPrice: -1 }, BIKE_LABELS)), 'Giá bán xe không hợp lệ');
  assert.equal(msgOf(() => parse(BikePatch, { soldPrice: 1.5 }, BIKE_LABELS)), 'Giá bán xe không hợp lệ');
  const cleared = parse(BikePatch, { expectedAt: '', soldPrice: null, soldAt: null }, BIKE_LABELS);
  assert.deepEqual([cleared.expectedAt, cleared.soldPrice, cleared.soldAt], [null, null, null]);
});

test('migration 008 on existing v1.7 data: bikes → owned, constraints, idempotent', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const sql = createSql(url!);
  const ROLLBACK = new Error('rollback');
  try {
    await sql
      .begin(async (tx) => {
        await tx`CREATE SCHEMA v18mig`;
        await tx`SET LOCAL search_path TO v18mig, public`;
        const files = ['001_init.sql', '002_styles_images.sql', '003_part_fields.sql', '004_official_images.sql', '005_image_cache.sql', '006_member_images.sql', '007_part_status_v17.sql'];
        for (const f of files) await tx.unsafe(await readFile(path.join(MIGRATIONS, f), 'utf8'));
        const [u] = await tx<{ id: string }[]>`INSERT INTO users (email, password_hash, display_name) VALUES ('m@v18.test', 'x', 'M') RETURNING id`;
        await tx`INSERT INTO bikes (owner_id, brand_name, model_name, nickname) VALUES (${u.id}, 'Honda', 'Winner X', 'A'), (${u.id}, 'Yamaha', 'Exciter 155', 'B')`;
        const [b] = await tx<{ id: string }[]>`SELECT id FROM bikes WHERE nickname = 'A'`;
        const [n] = await tx<{ id: string }[]>`INSERT INTO notes (owner_id, bike_id, title) VALUES (${u.id}, ${b.id}, 'Gói') RETURNING id`;
        await tx`INSERT INTO parts (owner_id, note_id, name, price, status) VALUES (${u.id}, ${n.id}, 'Pô', 8000000, 'installed')`;

        const m008 = await readFile(path.join(MIGRATIONS, '008_bike_status_v18.sql'), 'utf8');
        await tx.unsafe(m008);
        await tx.unsafe(m008); // idempotent

        const rows = await tx<{ nickname: string; status: string; expected_at: string | null; sold_price: number | null; sold_at: string | null }[]>`
          SELECT nickname, status, expected_at, sold_price, sold_at FROM bikes ORDER BY nickname`;
        assert.deepEqual(rows.map((r) => [r.nickname, r.status, r.expected_at, r.sold_price, r.sold_at]), [
          ['A', 'owned', null, null, null],
          ['B', 'owned', null, null, null],
        ]);
        assert.equal((await tx`SELECT 1 FROM parts`).length, 1); // notes/parts untouched
        const checks = await tx<{ conname: string }[]>`
          SELECT conname FROM pg_constraint WHERE conrelid = 'bikes'::regclass AND contype = 'c' AND conname IN ('bikes_status_check', 'bikes_sold_price_check')`;
        assert.equal(checks.length, 2);
        // an old INSERT without status still works and gets 'owned'
        await tx`INSERT INTO bikes (owner_id, brand_name, model_name, nickname) VALUES (${u.id}, 'Suzuki', 'Raider', 'C')`;
        assert.equal((await tx<{ status: string }[]>`SELECT status FROM bikes WHERE nickname = 'C'`)[0].status, 'owned');
        await tx`UPDATE bikes SET status = 'sold', sold_price = 40000000, sold_at = '2026-12-01' WHERE nickname = 'B'`;
        await tx`UPDATE bikes SET status = 'incoming', expected_at = '2026-12-28' WHERE nickname = 'C'`;
        await assert.rejects(tx.savepoint((sp) => sp`UPDATE bikes SET status = 'lost'`), /bikes_status_check/);
        await assert.rejects(tx.savepoint((sp) => sp`UPDATE bikes SET sold_price = -1`), /bikes_sold_price_check/);
        await assert.rejects(tx.savepoint((sp) => sp`UPDATE bikes SET status = NULL`), /null value/);
        throw ROLLBACK;
      })
      .catch((e) => {
        if (e !== ROLLBACK) throw e;
      });
  } finally {
    await sql.end();
  }
});

test('v1.8 routes against Postgres: bike status, stale date clearing, stats, sold bike keeps notes', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const sql = createSql(url!);
  const silent = { info: () => {}, warn: () => {} };
  try {
    await migrate(sql);
    await sql`DELETE FROM users WHERE email LIKE '%@v18.test'`;
    const { buildApp } = await import('../app.js');
    const { CatalogService } = await import('../catalog/service.js');
    const catalog = new CatalogService(sql, silent, { live: false, images: false, thumbWarm: false });
    const app = await buildApp({
      sql,
      catalog,
      isReady: () => true,
      config: { port: 0, host: '127.0.0.1', databaseUrl: url!, jwtSecret: 'x'.repeat(40), isProduction: false, catalogFetch: false, logLevel: 'silent' },
    });
    try {
      const reg = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: 'a@v18.test', password: 'matkhau123', displayName: 'A' } });
      const auth = { authorization: `Bearer ${reg.json().token}` };
      const call = async (method: 'GET' | 'POST' | 'PATCH', u: string, payload?: object) => {
        const r = await app.inject({ method, url: u, headers: auth, payload });
        return { code: r.statusCode, body: r.body ? r.json() : null };
      };
      // Old client (v1.0 create payload) → owned, new fields null
      const owned = (await call('POST', '/bikes', { brandName: 'Honda', modelName: 'Winner X' })).body;
      assert.deepEqual([owned.status, owned.expectedAt, owned.soldPrice, owned.soldAt], ['owned', null, null, null]);
      const incoming = await call('POST', '/bikes', { brandName: 'Yamaha', modelName: 'R15 V4', status: 'incoming', expectedAt: '2026-12-28' });
      assert.equal(incoming.code, 201);
      assert.deepEqual([incoming.body.status, incoming.body.expectedAt], ['incoming', '2026-12-28']);
      // expectedAt on a non-incoming create is not stored
      const toSell = (await call('POST', '/bikes', { brandName: 'Suzuki', modelName: 'Raider', status: 'owned', expectedAt: '2026-12-28' })).body;
      assert.equal(toSell.expectedAt, null);
      assert.equal((await call('POST', '/bikes', { brandName: 'X', modelName: 'Y', status: 'lost' })).code, 400);

      // the sold bike has a note with parts → stays in the spending history
      const note = (await call('POST', `/bikes/${toSell.id}/notes`, { title: 'Gói cũ' })).body;
      await call('POST', `/notes/${note.id}/parts`, { name: 'Pô', price: 5_000_000, status: 'installed' });
      const sold = await call('PATCH', `/bikes/${toSell.id}`, { status: 'sold', soldPrice: 38_000_000, soldAt: '2026-12-15' });
      assert.equal(sold.code, 200);
      assert.deepEqual([sold.body.status, sold.body.soldPrice, sold.body.soldAt, sold.body.noteCount], ['sold', 38_000_000, '2026-12-15', 1]);
      // old-client PATCH without status keeps it
      assert.equal((await call('PATCH', `/bikes/${toSell.id}`, { nickname: 'Xe cũ' })).body.status, 'sold');
      // notes of a sold bike stay readable and writable
      assert.equal((await call('GET', `/bikes/${toSell.id}/notes`)).body.length, 1);
      assert.equal((await call('POST', `/bikes/${toSell.id}/notes`, { title: 'Ghi chú sau khi bán' })).code, 201);

      const stats = (await call('GET', '/me/stats')).body;
      assert.deepEqual(stats, {
        bikes: 3, notes: 2, spent: 5_000_000, recovered: 0, netSpent: 5_000_000,
        bikesOwned: 1, bikesIncoming: 1, bikesSold: 1, bikeSoldRecovered: 38_000_000,
      });

      // leaving incoming without expectedAt drops the stale date; with an explicit one it is kept
      const arrived = (await call('PATCH', `/bikes/${incoming.body.id}`, { status: 'owned' })).body;
      assert.deepEqual([arrived.status, arrived.expectedAt], ['owned', null]);
      const again = (await call('PATCH', `/bikes/${incoming.body.id}`, { status: 'incoming', expectedAt: '2027-01-05' })).body;
      assert.equal(again.expectedAt, '2027-01-05');
      assert.equal((await call('PATCH', `/bikes/${incoming.body.id}`, { color: 'Xanh' })).body.expectedAt, '2027-01-05');
      // sold price/date are kept when the status changes back (only counted while sold)
      const unsold = (await call('PATCH', `/bikes/${toSell.id}`, { status: 'owned' })).body;
      assert.deepEqual([unsold.status, unsold.soldPrice, unsold.soldAt], ['owned', 38_000_000, '2026-12-15']);
      const s2 = (await call('GET', '/me/stats')).body;
      assert.deepEqual([s2.bikesOwned, s2.bikesIncoming, s2.bikesSold, s2.bikeSoldRecovered], [2, 1, 0, 0]);
      // clearing
      const cl = (await call('PATCH', `/bikes/${toSell.id}`, { soldPrice: null, soldAt: '' })).body;
      assert.deepEqual([cl.soldPrice, cl.soldAt], [null, null]);
      assert.equal((await call('PATCH', `/bikes/${toSell.id}`, { soldPrice: -5 })).body.error.message, 'Giá bán xe không hợp lệ');
      // list carries the fields
      const list = (await call('GET', '/bikes')).body;
      assert.ok(list.every((b: { status: string }) => ['owned', 'incoming', 'sold'].includes(b.status)));
    } finally {
      await app.close();
    }
    await sql`DELETE FROM users WHERE email LIKE '%@v18.test'`;
  } finally {
    await sql.end();
  }
});
