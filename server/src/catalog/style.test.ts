import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, STYLE_LABELS, classifyStyle, isStyle, styleFromType } from './style.js';
import { SEED_BRANDS } from './seed.js';

test('style enum order and Vietnamese labels match API.md', () => {
  assert.deepEqual([...STYLES], ['sport', 'naked', 'scooter', 'underbone', 'adventure', 'touring', 'cruiser', 'classic', 'offroad', 'other']);
  assert.equal(STYLE_LABELS.scooter, 'Tay ga');
  assert.equal(STYLE_LABELS.underbone, 'Xe số / Côn tay');
  assert.equal(STYLE_LABELS.classic, 'Classic / Cafe racer');
  assert.equal(STYLE_LABELS.offroad, 'Cào cào / Offroad');
  assert.equal(STYLE_LABELS.other, 'Khác');
  assert.ok(isStyle('sport') && !isStyle('rocket') && !isStyle(undefined));
});

test('styleFromType maps seed type hints', () => {
  assert.equal(styleFromType('Tay ga'), 'scooter');
  assert.equal(styleFromType('Côn tay'), 'underbone');
  assert.equal(styleFromType('Xe số'), 'underbone');
  assert.equal(styleFromType('Naked'), 'naked');
  assert.equal(styleFromType('Mini'), null);
  assert.equal(styleFromType(null), null);
});

const CASES: [string, string, string][] = [
  // [brand, model, expected]
  ['Honda', 'CBR600RR', 'sport'],
  ['Honda', 'CBR1000RR-R Fireblade SP', 'sport'],
  ['Yamaha', 'YZF-R1', 'sport'],
  ['Yamaha', 'YZF-R6', 'sport'],
  ['Yamaha', 'R1M', 'sport'],
  ['Suzuki', 'GSX-R750', 'sport'],
  ['Suzuki', 'GSX1300R Hayabusa', 'sport'],
  ['Kawasaki', 'Ninja ZX-6R', 'sport'],
  ['Kawasaki', 'ZX-10R', 'sport'],
  ['KTM', 'RC 390', 'sport'],
  ['Ducati', 'Panigale V4 S', 'sport'],
  ['BMW', 'S 1000 RR', 'sport'],
  ['Yamaha', 'MT-07', 'naked'],
  ['Yamaha', 'MT-09 SP', 'naked'],
  ['Kawasaki', 'Z900', 'naked'],
  ['Kawasaki', 'Z650', 'naked'],
  ['KTM', '1290 Super Duke R', 'naked'],
  ['KTM', '390 Duke', 'naked'],
  ['Triumph', 'Street Triple RS', 'naked'],
  ['Ducati', 'Monster 937', 'naked'],
  ['Honda', 'CB650R', 'naked'],
  ['Suzuki', 'GSX-S1000', 'naked'],
  ['Piaggio', 'Vespa GTS 300', 'scooter'],
  ['Honda', 'PCX150', 'scooter'],
  ['Yamaha', 'NMAX', 'scooter'],
  ['Yamaha', 'XMAX 300', 'scooter'],
  ['Yamaha', 'TMAX', 'scooter'],
  ['Suzuki', 'Burgman 400', 'scooter'],
  ['Honda', 'ADV 160', 'scooter'],
  ['Honda', 'Metropolitan', 'scooter'],
  ['BMW', 'R 1250 GS Adventure', 'adventure'],
  ['BMW', 'F 850 GS', 'adventure'],
  ['Triumph', 'Tiger 900 Rally', 'adventure'],
  ['Royal Enfield', 'Himalayan', 'adventure'],
  ['Honda', 'CRF1100L Africa Twin', 'adventure'],
  ['Kawasaki', 'Versys 650', 'adventure'],
  ['Suzuki', 'V-Strom 650', 'adventure'],
  ['Suzuki', 'DL650 V-Strom', 'adventure'],
  ['KTM', '890 Adventure R', 'adventure'],
  ['Honda', 'Gold Wing Tour', 'touring'],
  ['Harley-Davidson', 'Electra Glide Ultra Classic', 'touring'],
  ['Harley-Davidson', 'Road Glide Special', 'touring'],
  ['Harley-Davidson', 'Road King', 'touring'],
  ['Honda', 'Rebel 500', 'cruiser'],
  ['Kawasaki', 'Vulcan S', 'cruiser'],
  ['Harley-Davidson', 'Softail Standard', 'cruiser'],
  ['Harley-Davidson', 'Heritage Softail Classic', 'cruiser'],
  ['Harley-Davidson', 'Sportster Iron 883', 'cruiser'],
  ['Harley-Davidson', 'Fat Boy 114', 'cruiser'],
  ['Honda', 'Shadow Aero', 'cruiser'],
  ['Suzuki', 'Boulevard M109R', 'cruiser'],
  ['Triumph', 'Bonneville T120', 'classic'],
  ['Triumph', 'Bobber', 'cruiser'],
  ['Yamaha', 'XSR900', 'classic'],
  ['Royal Enfield', 'Classic 350', 'classic'],
  ['Ducati', 'Scrambler Icon', 'classic'],
  ['Kawasaki', 'W800 Cafe', 'classic'],
  ['Kawasaki', 'W175', 'classic'],
  ['Kawasaki', 'Z900RS', 'classic'],
  ['BMW', 'R nineT', 'classic'],
  ['Honda', 'CRF450R', 'offroad'],
  ['Honda', 'CRF250L', 'offroad'],
  ['Kawasaki', 'KLX300', 'offroad'],
  ['Kawasaki', 'KX450', 'offroad'],
  ['Yamaha', 'WR250F', 'offroad'],
  ['Yamaha', 'YZ450F', 'offroad'],
  ['KTM', '300 EXC TPI', 'offroad'],
  ['Suzuki', 'DR-Z400S', 'offroad'],
  ['Honda', 'XR650L', 'offroad'],
  ['Honda', 'Super Cub C125', 'underbone'],
  ['Yamaha', 'Exciter 155 VVA', 'underbone'],
  ['Honda', 'Wave Alpha', 'underbone'],
  ['Honda', 'Winner X', 'underbone'],
  ['Suzuki', 'Raider R150', 'underbone'],
  ['Honda', 'XYZ 123', 'other'],
  ['Harley-Davidson', 'LiveWire', 'other'],
];

test('classifyStyle keyword heuristic', () => {
  for (const [brand, model, expected] of CASES) {
    assert.equal(classifyStyle(model, brand), expected, `${brand} ${model}`);
  }
});

test('classifyStyle: word boundaries (GS ≠ GSX, Blade ≠ Fireblade, CB…X ≠ CB…R)', () => {
  assert.equal(classifyStyle('GSX-S750', 'Suzuki'), 'naked');
  assert.equal(classifyStyle('GS500', 'Suzuki'), 'other');
  assert.equal(classifyStyle('CB500X', 'Honda'), 'adventure');
  assert.equal(classifyStyle('CB500F', 'Honda'), 'other');
  assert.equal(classifyStyle('Blade', 'Honda'), 'underbone');
});

test('classifyStyle: type hint wins, unknown type falls back to the name', () => {
  assert.equal(classifyStyle('Something', 'Honda', 'Tay ga'), 'scooter');
  assert.equal(classifyStyle('Ninja 400', 'Kawasaki', 'Mini'), 'sport');
});

test('seed: every model has a curated style, and the name heuristic mostly agrees', () => {
  let agree = 0;
  let total = 0;
  const disagree: string[] = [];
  for (const b of SEED_BRANDS) {
    for (const md of b.models) {
      assert.ok(isStyle(md.style), `${b.name} ${md.name}`);
      assert.notEqual(md.style, 'other', `${b.name} ${md.name} should have a real style`);
      total++;
      if (classifyStyle(md.name, b.name) === md.style) agree++;
      else disagree.push(`${b.name} ${md.name}: ${classifyStyle(md.name, b.name)} ≠ ${md.style}`);
    }
  }
  assert.ok(agree / total >= 0.85, `heuristic agrees on ${agree}/${total}:\n${disagree.join('\n')}`);
});
