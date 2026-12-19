import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_BRANDS } from './seed.js';
import { modelKey } from './service.js';
import { fetchMakeModels, mapLimit, nhtsaUrl } from './nhtsa.js';

test('seed: no duplicate model keys inside a brand, no duplicate brands', () => {
  const brandKeys = new Set<string>();
  for (const b of SEED_BRANDS) {
    assert.ok(!brandKeys.has(b.name.toLowerCase()), b.name);
    brandKeys.add(b.name.toLowerCase());
    const keys = new Set<string>();
    for (const md of b.models) {
      const k = modelKey(b.name, md.name);
      assert.ok(k.length > 0);
      assert.ok(!keys.has(k), `${b.name} / ${md.name} duplicates ${k}`);
      keys.add(k);
    }
  }
});

test('seed: brand order starts with Honda, Yamaha, Suzuki, Kawasaki, Piaggio, SYM', () => {
  assert.deepEqual(SEED_BRANDS.slice(0, 6).map((b) => b.name), ['Honda', 'Yamaha', 'Suzuki', 'Kawasaki', 'Piaggio', 'SYM']);
});

test('modelKey dedupes case/diacritics/punctuation and brand prefix', () => {
  assert.equal(modelKey('Honda', 'Winner X'), modelKey('Honda', 'WINNER-X'));
  assert.equal(modelKey('Honda', 'CB150R'), modelKey('Honda', 'Honda CB150R'));
  assert.equal(modelKey('Piaggio', 'Vespa GTS'), modelKey('Piaggio', 'GTS'));
  assert.equal(modelKey('SYM', 'Symphony'), 'symphony');
  assert.equal(modelKey('Yamaha', 'Exciter 155 VVA'), modelKey('Yamaha', 'exciter 155 vva'));
});

test('nhtsaUrl', () => {
  assert.equal(
    nhtsaUrl('harley davidson'),
    'https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/harley%20davidson/vehicletype/motorcycle?format=json',
  );
});

test('fetchMakeModels parses Results and rejects bad responses', async () => {
  const ok = async () => ({ ok: true, status: 200, json: async () => ({ Results: [{ Model_Name: ' CBR600RR ' }, { Model_Name: 5 }, {}] }) });
  assert.deepEqual(await fetchMakeModels('honda', ok), ['CBR600RR']);
  const http = async () => ({ ok: false, status: 503, json: async () => ({}) });
  await assert.rejects(fetchMakeModels('honda', http), /HTTP 503/);
  const shape = async () => ({ ok: true, status: 200, json: async () => ({ nope: 1 }) });
  await assert.rejects(fetchMakeModels('honda', shape), /shape/);
});

test('mapLimit respects concurrency and never rejects', async () => {
  let active = 0;
  let peak = 0;
  const res = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    if (n === 4) throw new Error('boom');
    return n * 2;
  });
  assert.equal(peak, 3);
  assert.equal(res[3].status, 'rejected');
  assert.deepEqual(res[6], { status: 'fulfilled', value: 14 });
});
