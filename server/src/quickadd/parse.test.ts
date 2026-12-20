import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuickAdd, guessCategory } from './parse.js';

test('contract example: "Gương gù 350k shop ABC"', () => {
  assert.deepEqual(parseQuickAdd('Gương gù 350k shop ABC'), {
    name: 'Gương gù',
    price: 350000,
    quantity: 1,
    shop: 'ABC',
    status: 'planned',
    category: 'controls',
    laborCost: 0,
  });
});

// ---------- every price format listed in API.md ----------
const priceCases: [string, number][] = [
  ['Gương gù 350k', 350_000],
  ['Gương gù 350K', 350_000],
  ['Pô SC 1tr2', 1_200_000],
  ['Pô SC 1.2tr', 1_200_000],
  ['Phuộc YSS 1,5 triệu', 1_500_000],
  ['Phuộc YSS 1,5triệu', 1_500_000],
  ['Pô SC 2tr', 2_000_000],
  ['Bao tay 350.000', 350_000],
  ['Bao tay 350000đ', 350_000],
  ['Bao tay 350000 vnd', 350_000],
  ['Bao tay 350000 VND', 350_000],
  // extra variants
  ['Mâm RCB 4tr5', 4_500_000],
  ['Mâm RCB 4tr25', 4_250_000],
  ['Đèn bi cầu 1.250.000đ', 1_250_000],
  ['Tem xe 150 nghìn', 150_000],
  ['Tem xe 85000', 85_000],
  ['Bugi 1.5k', 1_500],
];
for (const [input, price] of priceCases) {
  test(`price: "${input}" → ${price}`, () => {
    const r = parseQuickAdd(input);
    assert.equal(r.price, price);
    assert.ok(r.name.length > 0, 'name kept');
    assert.ok(!/\d/.test(r.name) || /bugi|tem|mâm|đèn/i.test(r.name), `price removed from name: ${r.name}`);
  });
}

test('names keep model numbers that are not prices', () => {
  assert.equal(parseQuickAdd('Pô Yoshimura R77 cho CB150R 6tr').name, 'Pô Yoshimura R77 cho CB150R');
  assert.equal(parseQuickAdd('Pô Yoshimura R77 cho CB150R 6tr').price, 6_000_000);
  assert.equal(parseQuickAdd('Lốp Michelin 120/70-17').price, 0);
  assert.equal(parseQuickAdd('Phuộc 300mm').price, 0);
  assert.equal(parseQuickAdd('Phuộc 300mm').name, 'Phuộc 300mm');
});

test('no price → 0', () => {
  const r = parseQuickAdd('Gương gù');
  assert.equal(r.price, 0);
  assert.equal(r.name, 'Gương gù');
});

// ---------- shop markers ----------
test('shop: "shop "', () => {
  const r = parseQuickAdd('Pô SC Project 4tr shop Hùng Motor');
  assert.equal(r.shop, 'Hùng Motor');
  assert.equal(r.name, 'Pô SC Project');
});
test('shop: "tại "', () => {
  const r = parseQuickAdd('Phuộc YSS 3tr tại Shop2Banh');
  assert.equal(r.shop, 'Shop2Banh');
  assert.equal(r.name, 'Phuộc YSS');
});
test('shop: "ở "', () => {
  const r = parseQuickAdd('Đèn bi cầu 900k ở Đèn Xe Sài Gòn');
  assert.equal(r.shop, 'Đèn Xe Sài Gòn');
  assert.equal(r.name, 'Đèn bi cầu');
  assert.equal(r.category, 'electrical');
});
test('shop: "@" with and without space', () => {
  assert.equal(parseQuickAdd('Heo Brembo 2tr5 @Thắng Racing').shop, 'Thắng Racing');
  assert.equal(parseQuickAdd('Heo Brembo 2tr5 @ Thắng Racing').shop, 'Thắng Racing');
  assert.equal(parseQuickAdd('Heo Brembo 2tr5 @Thắng Racing').price, 2_500_000);
});
test('shop: "Shop" capitalised', () => {
  assert.equal(parseQuickAdd('Gương gù 350k Shop ABC').shop, 'ABC');
});
test('price after the shop name is still found', () => {
  const r = parseQuickAdd('Gương gù shop ABC 350k');
  assert.equal(r.price, 350_000);
  assert.equal(r.shop, 'ABC');
  assert.equal(r.name, 'Gương gù');
});
test('punctuation between parts is trimmed', () => {
  const r = parseQuickAdd('Gương gù - 350k - shop ABC.');
  assert.equal(r.name, 'Gương gù');
  assert.equal(r.shop, 'ABC');
});
test('no shop → null', () => {
  assert.equal(parseQuickAdd('Gương gù 350k').shop, null);
});

// ---------- status ----------
test('status: "đã lắp" → installed', () => {
  const r = parseQuickAdd('Pô SC 4tr đã lắp');
  assert.equal(r.status, 'installed');
  assert.equal(r.name, 'Pô SC');
});
test('status: "đã mua" → bought', () => {
  const r = parseQuickAdd('Phuộc YSS 3tr đã mua shop ABC');
  assert.equal(r.status, 'bought');
  assert.equal(r.shop, 'ABC');
  assert.equal(r.name, 'Phuộc YSS');
});
test('status keyword after shop is not part of the shop name', () => {
  const r = parseQuickAdd('Phuộc YSS 3tr shop ABC đã lắp');
  assert.equal(r.status, 'installed');
  assert.equal(r.shop, 'ABC');
});
test('status: no diacritics', () => {
  assert.equal(parseQuickAdd('Po SC 4tr da lap').status, 'installed');
  assert.equal(parseQuickAdd('Po SC 4tr da mua').status, 'bought');
});
test('status default planned', () => {
  assert.equal(parseQuickAdd('Pô SC 4tr').status, 'planned');
});

// ---------- quantity ----------
test('quantity x2 / 2 cái', () => {
  assert.equal(parseQuickAdd('Bugi NGK x2 120k').quantity, 2);
  assert.equal(parseQuickAdd('Bugi NGK x2 120k').name, 'Bugi NGK');
  assert.equal(parseQuickAdd('Đèn trợ sáng 2 cái 600k').quantity, 2);
});

// ---------- categories (every keyword family in API.md) ----------
const categoryCases: [string, string][] = [
  ['Pô SC Project', 'exhaust'],
  ['Lọc gió K&N', 'exhaust'],
  ['Phuộc Ohlins', 'suspension'],
  ['Đĩa Brembo 267mm', 'brakes'],
  ['Heo dầu RCB', 'brakes'],
  ['Thắng ABS', 'brakes'],
  ['Phanh sau', 'brakes'],
  ['Bố thắng Elig', 'brakes'],
  ['Lốp Michelin Pilot Street', 'wheels'],
  ['Vỏ Pirelli', 'wheels'],
  ['Mâm RCB', 'wheels'],
  ['Vành nhôm', 'wheels'],
  ['Tay thắng Rizoma', 'controls'],
  ['Gương gù', 'controls'],
  ['Bao tay Domino', 'controls'],
  ['Đèn bi cầu', 'electrical'],
  ['Xi nhan Spirit Beast', 'electrical'],
  ['Còi Denso', 'electrical'],
  ['Dàn áo Winner X', 'body'],
  ['Sơn xám xi măng', 'body'],
  ['Đuôi gắn biển số', 'body'],
  ['Dè chắn bùn', 'body'],
  ['Ốp pô carbon', 'body'],
  ['Tem đấu', 'body'],
  ['Nồi Kitaco', 'engine'],
  ['Côn tay', 'engine'],
  ['Bugi Iridium', 'engine'],
  ['ECU Aracer', 'engine'],
  ['Xy lanh 62mm', 'engine'],
  ['Kính hậu', 'controls'],
  ['Cái gì đó lạ', 'other'],
];
for (const [name, cat] of categoryCases) {
  test(`category: "${name}" → ${cat}`, () => {
    assert.equal(guessCategory(name), cat);
  });
}

test('earliest keyword wins: "Ốp pô" is body, "Pô + ốp" is exhaust', () => {
  assert.equal(guessCategory('Ốp pô carbon'), 'body');
  assert.equal(guessCategory('Pô kèm ốp'), 'exhaust');
});

test('full line with everything', () => {
  assert.deepEqual(parseQuickAdd('  Phuộc YSS G-Sport 1,5 triệu tại Shop2Banh đã mua '), {
    name: 'Phuộc YSS G-Sport',
    price: 1_500_000,
    quantity: 1,
    shop: 'Shop2Banh',
    status: 'bought',
    category: 'suspension',
    laborCost: 0,
  });
});

test('only a price → empty name (route rejects it)', () => {
  assert.equal(parseQuickAdd('350k').name, '');
});

// ---------- v1.2: labor cost ----------
test('labor: "công 200k" / "tiền công 200k" go to laborCost, not price', () => {
  const a = parseQuickAdd('Pô SC 4tr5 công 200k');
  assert.equal(a.name, 'Pô SC');
  assert.equal(a.price, 4_500_000);
  assert.equal(a.laborCost, 200_000);

  const b = parseQuickAdd('Phuộc YSS 3tr tiền công 300k shop Hùng Motor đã lắp');
  assert.deepEqual(b, {
    name: 'Phuộc YSS',
    price: 3_000_000,
    quantity: 1,
    shop: 'Hùng Motor',
    status: 'installed',
    category: 'suspension',
    laborCost: 300_000,
  });
});

test('labor before the price, after the shop, without diacritics and with units', () => {
  assert.deepEqual(
    [parseQuickAdd('Đèn bi cầu công 150k 1tr2').laborCost, parseQuickAdd('Đèn bi cầu công 150k 1tr2').price],
    [150_000, 1_200_000],
  );
  const c = parseQuickAdd('Gương gù 350k shop ABC công 50k');
  assert.equal(c.shop, 'ABC');
  assert.equal(c.price, 350_000);
  assert.equal(c.laborCost, 50_000);
  assert.equal(parseQuickAdd('Mam RCB 4tr tien cong 1tr').laborCost, 1_000_000);
  assert.equal(parseQuickAdd('Mam RCB 4tr tien cong 1tr').price, 4_000_000);
  assert.equal(parseQuickAdd('Nồi Kitaco 2tr công lắp: 250.000đ').laborCost, 250_000);
  assert.equal(parseQuickAdd('Nồi Kitaco 2tr công lắp: 250.000đ').name, 'Nồi Kitaco');
  assert.equal(parseQuickAdd('Sên nhông công 80 nghìn').laborCost, 80_000);
});

test('labor: no price after the marker → not labor, default 0', () => {
  const a = parseQuickAdd('Pô công nghệ mới 2tr');
  assert.equal(a.laborCost, 0);
  assert.equal(a.price, 2_000_000);
  assert.equal(a.name, 'Pô công nghệ mới');
  assert.equal(parseQuickAdd('Gương gù 350k').laborCost, 0);
  // only labor, no part price
  const b = parseQuickAdd('Thay nhớt công 50k');
  assert.equal(b.price, 0);
  assert.equal(b.laborCost, 50_000);
  assert.equal(b.name, 'Thay nhớt');
});

test('labor-only line has no name → route rejects it', () => {
  assert.equal(parseQuickAdd('công 200k').name, '');
});

// ---------- v1.7 statuses ----------
test('v1.7 status: "đang về" / "đã đặt" / "chờ hàng" → ordered', () => {
  assert.equal(parseQuickAdd('Phuộc YSS 3tr đang về').status, 'ordered');
  assert.equal(parseQuickAdd('Phuộc YSS 3tr hàng đang về shop ABC').name, 'Phuộc YSS');
  assert.equal(parseQuickAdd('Phuộc YSS 3tr hàng đang về shop ABC').shop, 'ABC');
  assert.equal(parseQuickAdd('Pô SC 4tr đã đặt').status, 'ordered');
  assert.equal(parseQuickAdd('Po SC 4tr da dat hang').status, 'ordered');
  assert.equal(parseQuickAdd('Po SC 4tr dang ve').status, 'ordered');
  assert.equal(parseQuickAdd('Đèn bi cầu 1tr2 chờ hàng').status, 'ordered');
  assert.equal(parseQuickAdd('Đèn bi cầu 1tr2 chờ hàng').name, 'Đèn bi cầu');
});

test('v1.7 status: "đã bán" / "bán rồi" → sold, wins over installed', () => {
  const r = parseQuickAdd('Pô Akrapovic 8tr đã bán');
  assert.equal(r.status, 'sold');
  assert.equal(r.name, 'Pô Akrapovic');
  assert.equal(r.price, 8_000_000);
  assert.equal(parseQuickAdd('Po Akra 8tr da ban').status, 'sold');
  assert.equal(parseQuickAdd('Pô Akra 8tr đã lắp, bán rồi').status, 'sold');
});

test('v1.7 status: old keywords unchanged (backward compatible)', () => {
  assert.equal(parseQuickAdd('Phuộc YSS 3tr đã mua').status, 'bought');
  assert.equal(parseQuickAdd('Phuộc YSS 3tr mua rồi').status, 'bought');
  assert.equal(parseQuickAdd('Phuộc YSS 3tr đã lắp').status, 'installed');
  assert.equal(parseQuickAdd('Phuộc YSS 3tr chưa mua').status, 'planned');
  // "đã mua" + "đang về" → the further one along the flow (bought) wins
  assert.equal(parseQuickAdd('Phuộc YSS 3tr đang về đã mua').status, 'bought');
  // "ban" inside words / "về" alone are not statuses
  assert.equal(parseQuickAdd('Bàn đạp Rizoma 900k').status, 'planned');
  assert.equal(parseQuickAdd('Tem về đích 50k').status, 'planned');
});
