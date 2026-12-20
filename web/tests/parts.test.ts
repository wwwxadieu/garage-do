// Run: npm test (node --test --experimental-strip-types) — pure helpers of src/lib/parts.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, isOverdue, stockLine, stockNameOf, suggestStockName, STOCK_NAME_BY_CATEGORY } from '../src/lib/parts.ts';

test('suggestStockName: from the new part name first', () => {
  assert.equal(suggestStockName('Pô Akrapovic', 'exhaust'), 'Pô zin');
  assert.equal(suggestStockName('Po SC Project', 'other'), 'Pô zin');
  assert.equal(suggestStockName('Lọc gió K&N', 'exhaust'), 'Lọc gió zin');
  assert.equal(suggestStockName('Mâm RCB 5 cây', 'wheels'), 'Mâm zin');
  assert.equal(suggestStockName('Lốp Michelin Pilot Street', 'wheels'), 'Lốp zin');
  assert.equal(suggestStockName('Phuộc YSS G-Sport', 'suspension'), 'Phuộc zin');
  assert.equal(suggestStockName('Gương gù CNC', 'controls'), 'Gương zin');
  assert.equal(suggestStockName('Tay thắng Rizoma', 'controls'), 'Tay thắng zin');
  assert.equal(suggestStockName('Đèn hậu LED', 'electrical'), 'Đèn hậu zin');
  assert.equal(suggestStockName('Đèn bi cầu X-Light', 'electrical'), 'Đèn zin');
  assert.equal(suggestStockName('Xi nhan Spirit Beast', 'electrical'), 'Xi nhan zin');
  assert.equal(suggestStockName('Đĩa phanh 267mm', 'brakes'), 'Đĩa phanh zin');
  // "đen" (black) is not "đèn" (light): falls through to "dàn áo"
  assert.equal(suggestStockName('Sơn dàn áo đen', 'body'), 'Dàn áo zin');
});

test('suggestStockName: category fallback, then "Đồ zin"', () => {
  assert.equal(suggestStockName('Akrapovic Slip-on', 'exhaust'), 'Pô zin');
  assert.equal(suggestStockName('Ohlins', 'suspension'), 'Phuộc zin');
  assert.equal(suggestStockName('Brembo M4', 'brakes'), 'Phanh zin');
  assert.equal(suggestStockName('RCB 5 cây', 'wheels'), 'Mâm zin');
  assert.equal(suggestStockName('Uma Racing', 'engine'), 'Đồ máy zin');
  assert.equal(suggestStockName('Món gì đó', 'other'), 'Đồ zin');
  assert.equal(suggestStockName('Món gì đó', 'unknown-category'), 'Đồ zin');
  assert.equal(suggestStockName('', null), 'Đồ zin');
  for (const k of ['exhaust', 'suspension', 'brakes', 'wheels', 'controls', 'electrical', 'body', 'engine', 'other'])
    assert.ok(STOCK_NAME_BY_CATEGORY[k].endsWith('zin'), k);
});

test('stockLine: typed stock name wins, never shows the new part as the stock part', () => {
  const p = { name: 'Pô Akrapovic', category: 'exhaust', stockName: null };
  assert.equal(stockNameOf(p), 'Pô zin');
  assert.equal(stockLine(p), 'Pô zin · thay bằng Pô Akrapovic');
  assert.equal(stockLine({ ...p, stockName: 'Pô zin Winner X 2022' }), 'Pô zin Winner X 2022 · thay bằng Pô Akrapovic');
  assert.equal(stockLine({ ...p, stockName: '   ' }), 'Pô zin · thay bằng Pô Akrapovic');
});

test('isOverdue: only "Hàng đang về" with a past expected date', () => {
  const now = new Date(Date.UTC(2026, 11, 20, 8, 0)); // 15:00 in Việt Nam
  assert.equal(daysUntil('2026-12-24', now), 4);
  assert.equal(daysUntil('2026-12-20', now), 0);
  assert.equal(daysUntil('bad', now), null);
  assert.equal(isOverdue({ status: 'ordered', expectedAt: '2026-12-19' }, now), true);
  assert.equal(isOverdue({ status: 'ordered', expectedAt: '2026-12-20' }, now), false);
  assert.equal(isOverdue({ status: 'ordered', expectedAt: null }, now), false);
  assert.equal(isOverdue({ status: 'bought', expectedAt: '2026-12-01' }, now), false);
});

test('daysUntil uses Asia/Ho_Chi_Minh day boundaries regardless of device time zone', () => {
  // 2026-12-19 18:30 UTC = 2026-12-20 01:30 in Việt Nam.
  const now = new Date(Date.UTC(2026, 11, 19, 18, 30));
  assert.equal(daysUntil('2026-12-20', now), 0);
  assert.equal(isOverdue({ status: 'ordered', expectedAt: '2026-12-19' }, now), true);
  // 2026-12-20 16:59 UTC = 23:59 VN, still the 20th.
  assert.equal(daysUntil('2026-12-20', new Date(Date.UTC(2026, 11, 20, 16, 59))), 0);
});
