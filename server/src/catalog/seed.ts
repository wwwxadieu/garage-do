/**
 * Curated seed catalog: popular brands/models on the Vietnam market.
 * Always loaded (idempotent upsert) so the app works even when the internet fetch fails.
 * Metadata (type/years/cc) is approximate and meant as a helpful hint, not a spec sheet.
 */

import type { Style } from './style.js';

export interface SeedModel {
  name: string;
  /** Curated style (API.md v1.1 enum). */
  style: Style;
  type: string | null;
  years: string | null;
  cc: number | null;
}

export interface SeedBrand {
  name: string;
  /** Make names to query on NHTSA vPIC (empty = skip live fetch). */
  nhtsaMakes: string[];
  models: SeedModel[];
}

const m = (name: string, type: string | null, years: string | null, cc: number | null, style: Style): SeedModel => ({
  name,
  style,
  type,
  years,
  cc,
});

/** Order = popularity order used by GET /catalog/brands. */
export const SEED_BRANDS: SeedBrand[] = [
  {
    name: 'Honda',
    nhtsaMakes: ['honda'],
    models: [
      m('Vision', 'Tay ga', '2011–nay', 110, 'scooter'),
      m('Air Blade 125', 'Tay ga', '2013–nay', 125, 'scooter'),
      m('Air Blade 160', 'Tay ga', '2022–nay', 160, 'scooter'),
      m('Vario 125', 'Tay ga', '2018–nay', 125, 'scooter'),
      m('Vario 160', 'Tay ga', '2022–nay', 160, 'scooter'),
      m('SH Mode', 'Tay ga', '2013–nay', 125, 'scooter'),
      m('SH 125i', 'Tay ga', '2012–nay', 125, 'scooter'),
      m('SH 160i', 'Tay ga', '2020–nay', 160, 'scooter'),
      m('Lead', 'Tay ga', '2009–nay', 125, 'scooter'),
      m('Future', 'Xe số', '1999–nay', 125, 'underbone'),
      m('Wave Alpha', 'Xe số', '2002–nay', 110, 'underbone'),
      m('Wave RSX', 'Xe số', '2008–nay', 110, 'underbone'),
      m('Blade', 'Xe số', '2013–nay', 110, 'underbone'),
      m('Winner X', 'Côn tay', '2019–nay', 150, 'underbone'),
      m('CB150R', 'Naked', '2018–nay', 150, 'naked'),
      m('CBR150R', 'Sport', '2016–nay', 150, 'sport'),
      m('Rebel 300', 'Cruiser', '2017–nay', 286, 'cruiser'),
      m('CB300R', 'Naked', '2018–nay', 286, 'naked'),
      m('CB500X', 'Adventure', '2013–nay', 471, 'adventure'),
      m('CB650R', 'Naked', '2019–nay', 649, 'naked'),
      m('Monkey', 'Mini', '2018–nay', 125, 'classic'),
      m('MSX 125 (Grom)', 'Mini', '2013–nay', 125, 'naked'),
      m('ADV 160', 'Tay ga', '2022–nay', 157, 'scooter'),
      m('PCX 160', 'Tay ga', '2021–nay', 157, 'scooter'),
    ],
  },
  {
    name: 'Yamaha',
    nhtsaMakes: ['yamaha'],
    models: [
      m('Exciter 150', 'Côn tay', '2014–2021', 150, 'underbone'),
      m('Exciter 155 VVA', 'Côn tay', '2021–nay', 155, 'underbone'),
      m('Sirius', 'Xe số', '2002–nay', 110, 'underbone'),
      m('Jupiter', 'Xe số', '2001–nay', 115, 'underbone'),
      m('NVX 155', 'Tay ga', '2017–nay', 155, 'scooter'),
      m('Grande', 'Tay ga', '2013–nay', 125, 'scooter'),
      m('Janus', 'Tay ga', '2016–nay', 125, 'scooter'),
      m('Freego', 'Tay ga', '2019–nay', 125, 'scooter'),
      m('Latte', 'Tay ga', '2019–nay', 125, 'scooter'),
      m('R15 V4', 'Sport', '2022–nay', 155, 'sport'),
      m('MT-15', 'Naked', '2019–nay', 155, 'naked'),
      m('XSR155', 'Classic', '2019–nay', 155, 'classic'),
      m('YZF-R3', 'Sport', '2015–nay', 321, 'sport'),
      m('MT-03', 'Naked', '2016–nay', 321, 'naked'),
      m('MT-07', 'Naked', '2014–nay', 689, 'naked'),
      m('MT-09', 'Naked', '2014–nay', 890, 'naked'),
      m('PG-1', 'Xe số', '2023–nay', 114, 'underbone'),
    ],
  },
  {
    name: 'Suzuki',
    nhtsaMakes: ['suzuki'],
    models: [
      m('Raider R150', 'Côn tay', '2016–nay', 150, 'underbone'),
      m('Satria F150', 'Côn tay', '2016–nay', 150, 'underbone'),
      m('GSX-R150', 'Sport', '2017–nay', 150, 'sport'),
      m('GSX-S150', 'Naked', '2017–nay', 150, 'naked'),
      m('Burgman Street', 'Tay ga', '2020–nay', 125, 'scooter'),
      m('Address', 'Tay ga', '2014–nay', 110, 'scooter'),
      m('Axelo', 'Côn tay', '2013–nay', 125, 'underbone'),
      m('V-Strom 250SX', 'Adventure', '2023–nay', 249, 'adventure'),
    ],
  },
  {
    name: 'Kawasaki',
    nhtsaMakes: ['kawasaki'],
    models: [
      m('Z300', 'Naked', '2015–2019', 296, 'naked'),
      m('Z400', 'Naked', '2019–nay', 399, 'naked'),
      m('Ninja 400', 'Sport', '2018–nay', 399, 'sport'),
      m('Z650', 'Naked', '2017–nay', 649, 'naked'),
      m('Ninja 650', 'Sport', '2017–nay', 649, 'sport'),
      m('Z900', 'Naked', '2017–nay', 948, 'naked'),
      m('W175', 'Classic', '2017–nay', 177, 'classic'),
      m('Versys 650', 'Touring', '2015–nay', 649, 'adventure'),
      m('ZX-10R', 'Sport', '2011–nay', 998, 'sport'),
    ],
  },
  {
    name: 'Piaggio',
    nhtsaMakes: ['piaggio', 'vespa'],
    models: [
      m('Vespa Sprint', 'Tay ga', '2014–nay', 125, 'scooter'),
      m('Vespa Primavera', 'Tay ga', '2013–nay', 125, 'scooter'),
      m('Vespa GTS', 'Tay ga', '2003–nay', 300, 'scooter'),
      m('Liberty', 'Tay ga', '2009–nay', 125, 'scooter'),
      m('Medley', 'Tay ga', '2016–nay', 125, 'scooter'),
      m('Vespa LX', 'Tay ga', '2009–nay', 125, 'scooter'),
    ],
  },
  {
    name: 'SYM',
    nhtsaMakes: ['sym'],
    models: [
      m('Attila', 'Tay ga', '2003–nay', 125, 'scooter'),
      m('Elite', 'Tay ga', '2009–nay', 50, 'scooter'),
      m('Galaxy', 'Xe số', '2006–nay', 110, 'underbone'),
      m('Star SR', 'Côn tay', '2018–nay', 170, 'underbone'),
      m('Husky', 'Classic', '2010–nay', 125, 'classic'),
    ],
  },
  {
    name: 'Ducati',
    nhtsaMakes: ['ducati'],
    models: [
      m('Monster', 'Naked', '1993–nay', 937, 'naked'),
      m('Scrambler Icon', 'Classic', '2015–nay', 803, 'classic'),
      m('Panigale V2', 'Sport', '2020–nay', 955, 'sport'),
      m('Panigale V4', 'Sport', '2018–nay', 1103, 'sport'),
      m('Streetfighter V4', 'Naked', '2020–nay', 1103, 'naked'),
      m('Multistrada V4', 'Adventure', '2021–nay', 1158, 'adventure'),
      m('Diavel V4', 'Cruiser', '2023–nay', 1158, 'cruiser'),
    ],
  },
  {
    name: 'BMW Motorrad',
    nhtsaMakes: ['bmw'],
    models: [
      m('G 310 R', 'Naked', '2016–nay', 313, 'naked'),
      m('G 310 GS', 'Adventure', '2017–nay', 313, 'adventure'),
      m('S 1000 RR', 'Sport', '2009–nay', 999, 'sport'),
      m('S 1000 R', 'Naked', '2014–nay', 999, 'naked'),
      m('R 1250 GS', 'Adventure', '2019–2023', 1254, 'adventure'),
      m('R nineT', 'Classic', '2014–nay', 1170, 'classic'),
    ],
  },
  {
    name: 'KTM',
    nhtsaMakes: ['ktm'],
    models: [
      m('Duke 200', 'Naked', '2012–nay', 200, 'naked'),
      m('Duke 390', 'Naked', '2013–nay', 373, 'naked'),
      m('RC 390', 'Sport', '2014–nay', 373, 'sport'),
      m('390 Adventure', 'Adventure', '2020–nay', 373, 'adventure'),
      m('890 Duke', 'Naked', '2020–nay', 889, 'naked'),
      m('1290 Super Duke R', 'Naked', '2014–nay', 1301, 'naked'),
    ],
  },
  {
    name: 'Triumph',
    nhtsaMakes: ['triumph'],
    models: [
      m('Speed 400', 'Naked', '2023–nay', 398, 'naked'),
      m('Scrambler 400 X', 'Classic', '2023–nay', 398, 'classic'),
      m('Trident 660', 'Naked', '2021–nay', 660, 'naked'),
      m('Street Triple', 'Naked', '2007–nay', 765, 'naked'),
      m('Bonneville T120', 'Classic', '2016–nay', 1200, 'classic'),
      m('Tiger 900', 'Adventure', '2020–nay', 888, 'adventure'),
    ],
  },
  {
    name: 'Harley-Davidson',
    nhtsaMakes: ['harley davidson'],
    models: [
      m('Nightster', 'Cruiser', '2022–nay', 975, 'cruiser'),
      m('Sportster S', 'Cruiser', '2021–nay', 1252, 'cruiser'),
      m('Fat Boy', 'Cruiser', '1990–nay', 1868, 'cruiser'),
      m('Street Glide', 'Touring', '2006–nay', 1923, 'touring'),
      m('Pan America 1250', 'Adventure', '2021–nay', 1252, 'adventure'),
      m('X350', 'Naked', '2023–nay', 353, 'naked'),
    ],
  },
  {
    name: 'Royal Enfield',
    nhtsaMakes: ['royal enfield'],
    models: [
      m('Classic 350', 'Classic', '2021–nay', 349, 'classic'),
      m('Hunter 350', 'Classic', '2022–nay', 349, 'classic'),
      m('Meteor 350', 'Cruiser', '2020–nay', 349, 'cruiser'),
      m('Himalayan', 'Adventure', '2016–nay', 411, 'adventure'),
      m('Interceptor 650', 'Classic', '2018–nay', 648, 'classic'),
      m('Continental GT 650', 'Classic', '2018–nay', 648, 'classic'),
    ],
  },
];

/**
 * v1.3 — extra English-Wikipedia article titles for models whose article uses another name
 * ("Brand|Model" as in SEED_BRANDS → titles). These titles are *trusted* by the image matcher
 * (they skip the brand+model word check, but must still contain the brand), so only list
 * articles about the very same bike sold under another name. A title that does not exist on
 * Wikipedia is harmless (the batch lookup just reports it missing); a wrong one is not — keep it small.
 */
export const IMAGE_TITLE_ALIASES: Record<string, string[]> = {
  'Honda|Wave Alpha': ['Honda Wave series', 'Honda Wave'],
  'Honda|Wave RSX': ['Honda Wave series', 'Honda Wave'],
  'Honda|Vario 125': ['Honda Click'], // same scooter, sold as Click in TH/PH
  'Honda|Vario 160': ['Honda Click'],
  'Honda|SH 125i': ['Honda SH'],
  'Honda|SH 160i': ['Honda SH'],
  'Honda|MSX 125 (Grom)': ['Honda Grom'],
  'Yamaha|R15 V4': ['Yamaha YZF-R15'],
  'Yamaha|Exciter 150': ['Yamaha Y15ZR'], // Exciter 150 = Y15ZR / MX King 150 / Sniper 150
  'Yamaha|Exciter 155 VVA': ['Yamaha Y16ZR'], // Exciter 155 = Y16ZR / MX King 155
  'Suzuki|Raider R150': ['Suzuki Satria F150'], // same bike, Indonesian name
  'Suzuki|Satria F150': ['Suzuki Raider R150'],
  'KTM|Duke 200': ['KTM 200 Duke'],
  'KTM|Duke 390': ['KTM 390 Duke'],
};
