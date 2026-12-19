import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  IMAGE_CREDIT,
  IMAGE_USER_AGENT,
  brandAliases,
  pickImage,
  searchName,
  searchQueries,
  titleMatches,
  wikiSearchUrl,
} from './images.js';
import { AIR_BLADE, EMPTY, FOREIGN_HOST, G310, MT03, UNRELATED } from './images.fixtures.js';

test('wikiSearchUrl builds the documented query', () => {
  const u = new URL(wikiSearchUrl('"Yamaha MT-03" motorcycle'));
  assert.equal(u.origin + u.pathname, 'https://en.wikipedia.org/w/api.php');
  const p = Object.fromEntries(u.searchParams);
  assert.deepEqual(p, {
    action: 'query',
    generator: 'search',
    gsrsearch: '"Yamaha MT-03" motorcycle',
    gsrlimit: '3',
    prop: 'pageimages|info',
    piprop: 'thumbnail|name',
    pithumbsize: '640',
    inprop: 'url',
    maxlag: '5',
    format: 'json',
    formatversion: '2',
  });
});

test('search names: brand prefix, Motorrad dropped, Vespa stands alone, aliases stripped', () => {
  assert.equal(searchName('Yamaha', 'MT-03'), 'Yamaha MT-03');
  assert.equal(searchName('BMW Motorrad', 'G 310 R'), 'BMW G 310 R');
  assert.equal(searchName('Piaggio', 'Vespa GTS'), 'Vespa GTS');
  assert.equal(searchName('Honda', 'MSX 125 (Grom)'), 'Honda MSX 125');
  assert.deepEqual(searchQueries('Honda', 'Vision'), ['"Honda Vision" motorcycle', 'Honda Vision motorcycle']);
  assert.deepEqual(brandAliases('Harley-Davidson'), ['harleydavidson', 'harley']);
  assert.ok(brandAliases('Piaggio').includes('vespa'));
});

test('titleMatches accepts the model page and rejects lookalikes', () => {
  const yes: [string, string, string][] = [
    ['Yamaha MT-03', 'Yamaha', 'MT-03'],
    ['Honda Air Blade', 'Honda', 'Air Blade 125'],
    ['Yamaha Exciter', 'Yamaha', 'Exciter 155 VVA'],
    ['BMW G 310 R', 'BMW Motorrad', 'G 310 R'],
    ['Vespa GTS', 'Piaggio', 'Vespa GTS'],
    ['Kawasaki Ninja 400', 'Kawasaki', 'Ninja 400'],
    ['Honda CB150R Streetster', 'Honda', 'CB150R'],
    ['Royal Enfield Classic', 'Royal Enfield', 'Classic 350'],
    ['Harley-Davidson Fat Boy', 'Harley-Davidson', 'Fat Boy'],
    ['Ducati Panigale V4', 'Ducati', 'Panigale V4'],
  ];
  for (const [t, b, m] of yes) assert.ok(titleMatches(t, b, m), `${t} should match ${b} ${m}`);
  const no: [string, string, string][] = [
    ['Yamaha MT-07', 'Yamaha', 'MT-03'],
    ['Kawasaki Ninja 650R', 'Kawasaki', 'Ninja 400'],
    ['BMW G 310 GS', 'BMW Motorrad', 'G 310 R'],
    ['Suzuki Vision', 'Honda', 'Vision'],
    ['Honda', 'Honda', 'Vision'],
    ['List of Honda motorcycles', 'Honda', 'CB150R'],
    ['Honda Vision (disambiguation)', 'Honda', 'Vision'],
    ['Harley-Davidson Road Glide', 'Harley-Davidson', 'Street Glide'],
    ['Honda CBR150R', 'Honda', 'CB150R'],
    ['Honda Super Blackbird', 'Honda', 'Blade'],
  ];
  for (const [t, b, m] of no) assert.ok(!titleMatches(t, b, m), `${t} must not match ${b} ${m}`);
});

test('pickImage follows search order, skips unrelated pages, logos, foreign hosts', () => {
  const mt = pickImage(MT03, 'Yamaha', 'MT-03');
  assert.deepEqual(mt, {
    imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Yamaha_MT-03_2020.jpg/640px-Yamaha_MT-03_2020.jpg',
    imageCredit: IMAGE_CREDIT,
    imageSourceUrl: 'https://en.wikipedia.org/wiki/Yamaha_MT-03',
  });
  assert.equal(pickImage(MT03, 'Yamaha', 'MT-07')?.imageSourceUrl, 'https://en.wikipedia.org/wiki/Yamaha_MT-07');
  assert.equal(pickImage(AIR_BLADE, 'Honda', 'Air Blade 125')?.imageSourceUrl, 'https://en.wikipedia.org/wiki/Honda_Air_Blade');
  assert.equal(pickImage(G310, 'BMW Motorrad', 'G 310 R')?.imageSourceUrl, 'https://en.wikipedia.org/wiki/BMW_G_310_R');
  assert.equal(pickImage(UNRELATED, 'Honda', 'Vision'), null);
  assert.equal(pickImage(FOREIGN_HOST, 'Honda', 'Lead'), null);
  assert.equal(pickImage(EMPTY, 'Honda', 'Lead'), null);
  assert.equal(pickImage(null, 'Honda', 'Lead'), null);
  assert.equal(pickImage({ query: { pages: 'x' } }, 'Honda', 'Lead'), null);
});

