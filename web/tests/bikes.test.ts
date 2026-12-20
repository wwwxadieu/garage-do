// Run: npm test — v1.8 pure helpers of src/lib/bikes.ts (status of the bike itself).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bikeBadge, bikeStatusOf, countBikeStatuses, dayMonth, sortBikesByStatus } from '../src/lib/bikes.ts';

// 2026-12-20 10:00 in Việt Nam (03:00 UTC)
const NOW = new Date('2026-12-20T03:00:00Z');

test('bikeStatusOf: missing/unknown → owned', () => {
  assert.equal(bikeStatusOf(undefined), 'owned');
  assert.equal(bikeStatusOf('lost'), 'owned');
  assert.equal(bikeStatusOf('incoming'), 'incoming');
  assert.equal(bikeStatusOf('sold'), 'sold');
});

test('sortBikesByStatus: owned → incoming → sold, stable inside a group', () => {
  const bikes = [
    { id: 'a', status: 'sold' as const },
    { id: 'b', status: 'owned' as const },
    { id: 'c', status: 'incoming' as const },
    { id: 'd' }, // old server: no status → owned
    { id: 'e', status: 'owned' as const },
  ];
  assert.deepEqual(sortBikesByStatus(bikes).map((b) => b.id), ['b', 'd', 'e', 'c', 'a']);
  assert.deepEqual(countBikeStatuses(bikes), { owned: 3, incoming: 1, sold: 1 });
});

test('dayMonth: dd/mm this year, dd/mm/yyyy otherwise', () => {
  assert.equal(dayMonth('2026-12-28', NOW), '28/12');
  assert.equal(dayMonth('2027-01-05', NOW), '05/01/2027');
  assert.equal(dayMonth(null, NOW), null);
});

test('bikeBadge: none for owned; incoming date / today / late; sold date · price', () => {
  assert.equal(bikeBadge({ status: 'owned' }, NOW), null);
  assert.equal(bikeBadge({}, NOW), null);
  assert.deepEqual(bikeBadge({ status: 'incoming', expectedAt: '2026-12-28' }, NOW), { status: 'incoming', label: 'Hàng đang về', detail: 'Về 28/12', late: false });
  assert.equal(bikeBadge({ status: 'incoming', expectedAt: '2026-12-20' }, NOW)!.detail, 'Về hôm nay');
  assert.deepEqual(bikeBadge({ status: 'incoming', expectedAt: '2026-12-17' }, NOW), { status: 'incoming', label: 'Hàng đang về', detail: 'Trễ 3 ngày', late: true });
  assert.equal(bikeBadge({ status: 'incoming', expectedAt: null }, NOW)!.detail, null);
  assert.equal(bikeBadge({ status: 'sold', soldAt: '2026-12-15', soldPrice: 38_000_000 }, NOW)!.detail, '15/12 · 38tr');
  assert.equal(bikeBadge({ status: 'sold', soldAt: '2026-12-15', soldPrice: null }, NOW)!.detail, '15/12');
  assert.equal(bikeBadge({ status: 'sold', soldPrice: 41_500_000 }, NOW)!.detail, '41,5tr');
  assert.equal(bikeBadge({ status: 'sold' }, NOW)!.detail, null);
});
