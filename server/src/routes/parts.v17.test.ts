/** v1.7: part statuses ordered/sold, expected/sold fields, stock name, totals, backward compatibility, migration 007. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSql, migrate } from '../db.js';
import { parse } from '../validate.js';
import { PartCreate, PartPatch } from './parts.js';
import { computeStatus } from './serializers.js';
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

test('validation: all 5 statuses accepted, unknown status refused, old payloads unchanged', () => {
  for (const s of ['planned', 'ordered', 'bought', 'installed', 'sold'])
    assert.equal(parse(PartCreate, { name: 'Pô', status: s }).status, s);
  assert.equal(parse(PartCreate, { name: 'Pô' }).status, 'planned');
  assert.equal(msgOf(() => parse(PartCreate, { name: 'Pô', status: 'lost' })), 'Trạng thái không hợp lệ');
  assert.equal(msgOf(() => parse(PartPatch, { status: 'shipping' })), 'Trạng thái không hợp lệ');
  // An old client (v1.0 shape) still parses, new fields stay undefined (= unchanged on PATCH).
  const old = parse(PartPatch, { status: 'bought' });
  assert.equal(old.expectedAt, undefined);
  assert.equal(old.soldPrice, undefined);
  assert.equal(old.stockName, undefined);
});

test('validation: expectedAt / soldAt dates, soldPrice ≥ 0 integer, stockName ≤ 120', () => {
  const ok = parse(PartCreate, { name: 'Phuộc', status: 'ordered', expectedAt: '2026-12-24' });
  assert.equal(ok.expectedAt, '2026-12-24');
  const sold = parse(PartPatch, { status: 'sold', soldPrice: 2_500_000, soldAt: '2026-12-01' });
  assert.equal(sold.soldPrice, 2_500_000);
  assert.equal(sold.soldAt, '2026-12-01');
  assert.equal(msgOf(() => parse(PartPatch, { expectedAt: '2026-02-30' })), 'Ngày dự kiến về không hợp lệ');
  assert.equal(msgOf(() => parse(PartPatch, { soldAt: '01/12/2026' })), 'Ngày bán không hợp lệ');
  assert.equal(msgOf(() => parse(PartPatch, { soldPrice: -1 })), 'Giá bán lại không hợp lệ');
  assert.equal(msgOf(() => parse(PartPatch, { soldPrice: 1.5 })), 'Giá bán lại không hợp lệ');
  assert.equal(msgOf(() => parse(PartPatch, { stockName: 'x'.repeat(121) })), 'Tên đồ zin không hợp lệ');
  // clear with null / ""
  const cleared = parse(PartPatch, { expectedAt: '', soldPrice: null, soldAt: null, stockName: '  ' });
  assert.deepEqual([cleared.expectedAt, cleared.soldPrice, cleared.soldAt, cleared.stockName], [null, null, null, null]);
  assert.equal(parse(PartPatch, { stockName: '  Pô zin ' }).stockName, 'Pô zin');
});

test('computeStatus: sold parts ignored, ordered counts as progress', () => {
  const base = { status: 'planning', status_auto: true };
  const st = (part_count: number, planned_count: number, installed_count: number, sold_count = 0) =>
    computeStatus({ ...base, part_count, planned_count, installed_count, sold_count });
  assert.equal(st(0, 0, 0), 'planning');
  assert.equal(st(2, 2, 0), 'planning');
  assert.equal(st(3, 2, 0, 1), 'planning'); // 2 planned + 1 sold
  assert.equal(st(3, 0, 2, 1), 'done'); // 2 installed + 1 sold
  assert.equal(st(2, 0, 0, 2), 'done'); // everything sold
  assert.equal(st(2, 1, 0), 'in_progress'); // 1 planned + 1 ordered
  assert.equal(st(2, 0, 1), 'in_progress'); // 1 installed + 1 ordered/bought
  // old rows without sold_count behave as before
  assert.equal(computeStatus({ ...base, part_count: 2, planned_count: 0, installed_count: 2 }), 'done');
  assert.equal(computeStatus({ ...base, status: 'done', status_auto: false, part_count: 0, planned_count: 0, installed_count: 0 }), 'done');
});

test('migration 007 on existing v1.6 data: widens CHECK, keeps rows, idempotent', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const sql = createSql(url!);
  const ROLLBACK = new Error('rollback');
  try {
    await sql
      .begin(async (tx) => {
        // A private schema holding a v1.6 database (migrations 001–006), all rolled back at the end.
        await tx`CREATE SCHEMA v17mig`;
        await tx`SET LOCAL search_path TO v17mig, public`;
        const files = ['001_init.sql', '002_styles_images.sql', '003_part_fields.sql', '004_official_images.sql', '005_image_cache.sql', '006_member_images.sql'];
        for (const f of files) await tx.unsafe(await readFile(path.join(MIGRATIONS, f), 'utf8'));
        const [u] = await tx<{ id: string }[]>`INSERT INTO users (email, password_hash, display_name) VALUES ('m@v17.test', 'x', 'M') RETURNING id`;
        const [b] = await tx<{ id: string }[]>`INSERT INTO bikes (owner_id, brand_name, model_name) VALUES (${u.id}, 'Honda', 'Winner X') RETURNING id`;
        const [n] = await tx<{ id: string }[]>`INSERT INTO notes (owner_id, bike_id, title) VALUES (${u.id}, ${b.id}, 'Gói') RETURNING id`;
        await tx`INSERT INTO parts (owner_id, note_id, name, category, price, status, stock_part)
                 VALUES (${u.id}, ${n.id}, 'Pô Akrapovic', 'exhaust', 8000000, 'installed', 'kept'),
                        (${u.id}, ${n.id}, 'Phuộc YSS', 'suspension', 3000000, 'bought', NULL),
                        (${u.id}, ${n.id}, 'Gương gù', 'controls', 350000, 'planned', NULL)`;
        // v1.6 schema refuses the new statuses
        await assert.rejects(tx.savepoint((sp) => sp`UPDATE parts SET status = 'sold' WHERE name = 'Gương gù'`), /check constraint/);

        const m007 = await readFile(path.join(MIGRATIONS, '007_part_status_v17.sql'), 'utf8');
        await tx.unsafe(m007);
        await tx.unsafe(m007); // idempotent

        const rows = await tx<{ name: string; status: string; stock_part: string | null; stock_name: string | null; expected_at: string | null; sold_price: number | null }[]>`
          SELECT name, status, stock_part, stock_name, expected_at, sold_price FROM parts ORDER BY price DESC`;
        assert.deepEqual(rows.map((r) => [r.name, r.status, r.stock_part, r.stock_name, r.expected_at, r.sold_price]), [
          ['Pô Akrapovic', 'installed', 'kept', null, null, null],
          ['Phuộc YSS', 'bought', null, null, null, null],
          ['Gương gù', 'planned', null, null, null, null],
        ]);
        const checks = await tx<{ conname: string }[]>`
          SELECT conname FROM pg_constraint WHERE conrelid = 'parts'::regclass AND contype = 'c' AND conname LIKE 'parts_%' ORDER BY conname`;
        assert.equal(checks.filter((c) => c.conname === 'parts_status_check').length, 1);
        await tx`UPDATE parts SET status = 'sold', sold_price = 5000000, sold_at = '2026-12-01' WHERE name = 'Pô Akrapovic'`;
        await tx`UPDATE parts SET status = 'ordered', expected_at = '2026-12-24' WHERE name = 'Phuộc YSS'`;
        await assert.rejects(tx.savepoint((sp) => sp`UPDATE parts SET status = 'lost'`), /parts_status_check/);
        await assert.rejects(tx.savepoint((sp) => sp`UPDATE parts SET sold_price = -1`), /parts_sold_price_check/);
        await assert.rejects(tx.savepoint((sp) => sp`UPDATE parts SET stock_name = ${'x'.repeat(121)}`), /parts_stock_name_check/);
        throw ROLLBACK;
      })
      .catch((e) => {
        if (e !== ROLLBACK) throw e;
      });
  } finally {
    await sql.end();
  }
});

test('v1.7 routes against Postgres: statuses, totals, legal exclusion, stock name, old clients', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  const sql = createSql(url!);
  const silent = { info: () => {}, warn: () => {} };
  try {
    await migrate(sql);
    await sql`DELETE FROM users WHERE email LIKE '%@v17.test'`;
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
      const reg = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: 'a@v17.test', password: 'matkhau123', displayName: 'A' } });
      const auth = { authorization: `Bearer ${reg.json().token}` };
      const call = async (method: 'GET' | 'POST' | 'PATCH', u: string, payload?: object) => {
        const r = await app.inject({ method, url: u, headers: auth, payload });
        return { code: r.statusCode, body: r.body ? r.json() : null };
      };
      const bike = (await call('POST', '/bikes', { brandName: 'Honda', modelName: 'Winner X' })).body;
      const note = (await call('POST', `/bikes/${bike.id}/notes`, { title: 'Gói v1.7' })).body;
      const add = async (p: object) => {
        const r = await call('POST', `/notes/${note.id}/parts`, p);
        assert.equal(r.code, 201, JSON.stringify(r.body));
        return r.body;
      };
      // planned 350k · ordered 3tr + 200k công · bought 1tr · installed 2tr · sold 8tr (bán lại 5tr)
      const planned = await add({ name: 'Gương gù', category: 'controls', price: 350_000 });
      const ordered = await add({ name: 'Phuộc YSS', category: 'suspension', price: 3_000_000, laborCost: 200_000, status: 'ordered', expectedAt: '2026-12-24' });
      const bought = await add({ name: 'Bao tay', category: 'controls', price: 500_000, quantity: 2, status: 'bought' });
      const installed = await add({ name: 'Đèn bi cầu', category: 'electrical', price: 2_000_000, status: 'installed' });
      const sold = await add({
        name: 'Pô Akrapovic', category: 'exhaust', price: 8_000_000, status: 'sold', soldPrice: 5_000_000, soldAt: '2026-12-01',
        stockPart: 'kept', stockName: 'Pô zin',
      });
      assert.equal(planned.expectedAt, null);
      assert.equal(ordered.status, 'ordered');
      assert.equal(ordered.expectedAt, '2026-12-24');
      assert.equal(sold.soldPrice, 5_000_000);
      assert.equal(sold.soldAt, '2026-12-01');
      assert.equal(sold.stockName, 'Pô zin');
      assert.equal(sold.legalRisk, 'high'); // the hint stays on the part…

      const n = (await call('GET', `/notes/${note.id}`)).body;
      // …but a sold part is no longer on the bike → not counted in the note's legal summary.
      assert.deepEqual(n.legal, { highCount: 0, lowCount: 2, maxFine: 0 }); // gương gù + đèn bi cầu = low
      assert.equal(n.partCount, 5);
      assert.deepEqual([n.plannedCount, n.orderedCount, n.boughtCount, n.installedCount, n.soldCount], [1, 1, 1, 1, 1]);
      assert.equal(n.total, 350_000 + 3_200_000 + 1_000_000 + 2_000_000 + 8_000_000);
      assert.equal(n.spent, 3_200_000 + 1_000_000 + 2_000_000 + 8_000_000);
      assert.equal(n.plannedTotal, 350_000);
      assert.equal(n.orderedTotal, 3_200_000);
      assert.equal(n.boughtTotal, 1_000_000);
      assert.equal(n.installedTotal, 2_000_000);
      assert.equal(n.soldTotal, 8_000_000);
      assert.equal(n.plannedTotal + n.orderedTotal + n.boughtTotal + n.installedTotal + n.soldTotal, n.total);
      assert.equal(n.recovered, 5_000_000);
      assert.equal(n.netSpent, n.spent - 5_000_000);
      assert.equal(n.status, 'in_progress');
      assert.equal(n.parts.find((p: { id: string }) => p.id === sold.id).stockName, 'Pô zin');
      const list = (await call('GET', `/bikes/${bike.id}/notes`)).body;
      assert.equal(list[0].recovered, 5_000_000);
      assert.equal(list[0].orderedCount, 1);

      const stats = (await call('GET', '/me/stats')).body;
      assert.deepEqual(stats, {
        bikes: 1, notes: 1, spent: n.spent, recovered: 5_000_000, netSpent: n.spent - 5_000_000,
        bikesOwned: 1, bikesIncoming: 0, bikesSold: 0, bikeSoldRecovered: 0, // v1.8
      });

      // sold_price is only counted while the part is sold
      await call('PATCH', `/parts/${sold.id}`, { status: 'installed' });
      const n2 = (await call('GET', `/notes/${note.id}`)).body;
      assert.equal(n2.recovered, 0);
      assert.equal(n2.legal.highCount, 1);
      assert.equal(n2.legal.maxFine, 3_000_000);

      // Old client: v1.0 PATCH bodies with planned/bought/installed keep working, new fields untouched.
      const p1 = (await call('PATCH', `/parts/${ordered.id}`, { status: 'bought' })).body;
      assert.equal(p1.status, 'bought');
      // leaving "Hàng đang về" drops the stale expected date (chip tap = editor behaviour)
      assert.equal(p1.expectedAt, null);
      const back = (await call('PATCH', `/parts/${ordered.id}`, { status: 'ordered', expectedAt: '2026-12-26' })).body;
      assert.equal(back.expectedAt, '2026-12-26');
      assert.equal((await call('PATCH', `/parts/${ordered.id}`, { price: 3_000_000 })).body.expectedAt, '2026-12-26');
      await call('PATCH', `/parts/${ordered.id}`, { status: 'bought' });
      const p2 = (await call('PATCH', `/parts/${ordered.id}`, { status: 'installed', price: 3_100_000 })).body;
      assert.equal(p2.status, 'installed');
      assert.equal((await call('PATCH', `/parts/${ordered.id}`, { status: 'planned' })).body.status, 'planned');
      assert.equal((await call('POST', `/notes/${note.id}/parts`, { name: 'Tay thắng', status: 'installed' })).code, 201);
      // invalid
      assert.equal((await call('PATCH', `/parts/${ordered.id}`, { status: 'lost' })).code, 400);
      assert.equal((await call('PATCH', `/parts/${ordered.id}`, { soldPrice: -5 })).code, 400);
      // clear the new fields
      const cl = (await call('PATCH', `/parts/${sold.id}`, { soldPrice: null, soldAt: '', stockName: null })).body;
      assert.deepEqual([cl.soldPrice, cl.soldAt, cl.stockName], [null, null, null]);

      // Quick-add maps the new keywords
      const q1 = await call('POST', `/notes/${note.id}/quick-add`, { text: 'Lốp Michelin 1tr5 đang về' });
      assert.equal(q1.body.status, 'ordered');
      const q2 = await call('POST', `/notes/${note.id}/quick-add`, { text: 'Mâm RCB 4tr đã bán' });
      assert.equal(q2.body.status, 'sold');

      // Duplicate resets everything to planned and drops stock/sold info
      await call('PATCH', `/parts/${sold.id}`, { status: 'sold', soldPrice: 4_000_000, stockName: 'Pô zin' });
      const dup = await call('POST', `/notes/${note.id}/duplicate`);
      assert.equal(dup.code, 201);
      assert.ok(dup.body.parts.every((p: { status: string; soldPrice: null; stockName: null }) => p.status === 'planned' && p.soldPrice === null && p.stockName === null));
      assert.equal(dup.body.recovered, 0);
    } finally {
      await app.close();
    }
    await sql`DELETE FROM users WHERE email LIKE '%@v17.test'`;
  } finally {
    await sql.end();
  }
});
