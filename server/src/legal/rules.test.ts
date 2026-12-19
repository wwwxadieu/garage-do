import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEGAL_META, LEGAL_RULES, LEGAL_SOURCE_URL, isLegalRuleKey, legalRule, maxFine, suggestLegal } from './rules.js';
import { CATEGORIES, guessCategory } from '../quickadd/parse.js';

test('seed rules match API.md verbatim (keys, risk, article, who, fines)', () => {
  const brief = LEGAL_RULES.map((r) => [r.key, r.risk, r.article, r.who, r.fineMin, r.fineMax]);
  assert.deepEqual(brief, [
    ['structure_change', 'high', 'Đ32 k8 điểm b', 'Chủ xe', 4_000_000, 6_000_000],
    ['exhaust', 'high', 'Đ14 k2 điểm d', 'Người điều khiển', 2_000_000, 3_000_000],
    ['horn', 'high', 'Đ14 k2 điểm đ', 'Người điều khiển', 2_000_000, 3_000_000],
    ['lights', 'low', 'Đ14 k1', 'Người điều khiển', 400_000, 600_000],
    ['light_sound_device', 'high', 'Đ32 k3 điểm c', 'Chủ xe', 800_000, 1_000_000],
    ['paint_color', 'low', 'Đ32 k1 điểm a', 'Chủ xe', 200_000, 300_000],
    ['plate', 'high', 'Đ14 k3 điểm b', 'Người điều khiển', 4_000_000, 6_000_000],
  ]);
  assert.equal(legalRule('plate')?.extra, 'Trừ 6 điểm GPLX');
  assert.deepEqual(legalRule('exhaust')?.keywords, ['pô', 'po', 'ống xả', 'lon pô', 'cổ pô', 'tiêu pô']);
  assert.deepEqual(legalRule('structure_change')?.categories, ['suspension', 'wheels', 'engine', 'body']);
  assert.deepEqual(legalRule('plate')?.categories, []);
  for (const r of LEGAL_RULES) {
    assert.equal(r.sourceUrl, LEGAL_SOURCE_URL);
    assert.ok(Number.isInteger(r.fineMin) && Number.isInteger(r.fineMax) && r.fineMin < r.fineMax);
    for (const c of r.categories) assert.ok((CATEGORIES as readonly string[]).includes(c));
  }
  assert.equal(LEGAL_META.updatedAt, '2026-12-19');
  assert.equal(LEGAL_META.disclaimer, 'Thông tin tham khảo, không phải tư vấn pháp lý.');
  assert.ok(isLegalRuleKey('horn') && !isLegalRuleKey('nope') && !isLegalRuleKey(null));
});

/** [name, category, expected rule key, expected risk] — category as quick-add would guess it. */
const cases: [string, string | null, string | null, string][] = [
  ['Pô', null, 'exhaust', 'high'],
  ['Pô độ inox', null, 'exhaust', 'high'],
  ['po SC Project', null, 'exhaust', 'high'],
  ['Lon pô Akrapovic', null, 'exhaust', 'high'],
  ['Ống xả titan', null, 'exhaust', 'high'],
  ['Đèn bi cầu', null, 'lights', 'low'],
  ['đèn bi cầu mini', 'electrical', 'lights', 'low'],
  ['Bi cầu LED X1', null, 'lights', 'low'],
  ['Gương gù', null, 'lights', 'low'],
  ['Xi nhan Spirit Beast', null, 'lights', 'low'],
  ['Bao tay', null, null, 'none'],
  ['Bao tay Domino', 'controls', null, 'none'],
  ['Gác chân sau', null, null, 'none'],
  ['Tay thắng CNC', null, null, 'none'],
  ['tem dán', null, null, 'none'],
  ['Tem dán', 'body', null, 'none'],
  ['Decal xe', 'body', null, 'none'],
  ['Tem đổi màu', 'body', 'paint_color', 'low'],
  ['Sơn dàn áo đen', null, 'paint_color', 'low'],
  ['son dan ao', 'body', 'paint_color', 'low'],
  ['cắt đuôi', null, 'structure_change', 'high'],
  ['Cắt đuôi + pát biển', null, 'structure_change', 'high'],
  ['Mâm RCB', null, 'structure_change', 'high'],
  ['Lốp to 140', null, 'structure_change', 'high'],
  ['Lên nòng 62', null, 'structure_change', 'high'],
  ['Còi Denso', null, 'horn', 'high'],
  ['Kèn sò', 'electrical', 'horn', 'high'],
  ['Đèn nháy stop', null, 'light_sound_device', 'high'],
  ['Stop nháy F1', 'electrical', 'light_sound_device', 'high'],
  ['Loa bluetooth', 'other', 'light_sound_device', 'high'],
  ['Pát biển số ngắn', 'body', 'plate', 'high'],
  ['Che biển số', 'other', 'plate', 'high'],
  // unknown: no keyword, rule only from category
  ['Phuộc YSS', null, 'structure_change', 'unknown'],
  ['Bugi Iridium', null, 'structure_change', 'unknown'],
  ['Mâm', 'wheels', 'structure_change', 'high'],
  ['Lốp Michelin', 'wheels', 'structure_change', 'unknown'],
  // electrical / body / exhaust(intake) without keyword → no hint
  ['Ắc quy GS', 'electrical', null, 'none'],
  ['Sạc điện thoại', 'electrical', null, 'none'],
  ['Cầu chì', 'electrical', null, 'none'],
  ['Yên độ', 'body', null, 'none'],
  ['Lọc gió K&N', null, null, 'none'],
  // no rule at all
  ['Má phanh Brembo', null, null, 'none'],
  ['Nhớt Motul', 'other', null, 'none'],
  ['Thứ gì đó', 'other', null, 'none'],
  ['', 'other', null, 'none'],
];

for (const [name, cat, key, risk] of cases) {
  const category = cat ?? guessCategory(name);
  test(`suggestLegal("${name}", ${category}) → ${key ?? 'null'} / ${risk}`, () => {
    assert.deepEqual(suggestLegal(name, category), { legalRuleKey: key, legalRisk: risk });
  });
}

test('diacritic-aware: "đen" (black) never matches "đèn", but unaccented "den" does', () => {
  assert.equal(suggestLegal('Ốp đen', 'other').legalRuleKey, null);
  assert.equal(suggestLegal('Den led', 'other').legalRuleKey, 'lights');
  assert.equal(suggestLegal('Pô đen', 'other').legalRuleKey, 'exhaust');
});

test('maxFine sums distinct high rules', () => {
  assert.equal(maxFine([]), 0);
  assert.equal(maxFine(['exhaust', 'exhaust', 'plate']), 9_000_000);
  assert.equal(maxFine(['exhaust', null, 'unknown_key']), 3_000_000);
});
