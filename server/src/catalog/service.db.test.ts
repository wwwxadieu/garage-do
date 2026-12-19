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
