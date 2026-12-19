/**
 * Curated seed catalog: popular brands/models on the Vietnam market.
 * Always loaded (idempotent upsert) so the app works even when the internet fetch fails.
 * Metadata (type/years/cc) is approximate and meant as a helpful hint, not a spec sheet.
 */

export interface SeedModel {
  name: string;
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

const m = (name: string, type: string | null, years: string | null, cc: number | null): SeedModel => ({
  name,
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
      m('Vision', 'Tay ga', '2011–nay', 110),
      m('Air Blade 125', 'Tay ga', '2013–nay', 125),
      m('Air Blade 160', 'Tay ga', '2022–nay', 160),
      m('Vario 125', 'Tay ga', '2018–nay', 125),
      m('Vario 160', 'Tay ga', '2022–nay', 160),
      m('SH Mode', 'Tay ga', '2013–nay', 125),
      m('SH 125i', 'Tay ga', '2012–nay', 125),
      m('SH 160i', 'Tay ga', '2020–nay', 160),
      m('Lead', 'Tay ga', '2009–nay', 125),
      m('Future', 'Xe số', '1999–nay', 125),
      m('Wave Alpha', 'Xe số', '2002–nay', 110),
      m('Wave RSX', 'Xe số', '2008–nay', 110),
      m('Blade', 'Xe số', '2013–nay', 110),
      m('Winner X', 'Côn tay', '2019–nay', 150),
      m('CB150R', 'Naked', '2018–nay', 150),
      m('CBR150R', 'Sport', '2016–nay', 150),
      m('Rebel 300', 'Cruiser', '2017–nay', 286),
      m('CB300R', 'Naked', '2018–nay', 286),
      m('CB500X', 'Adventure', '2013–nay', 471),
      m('CB650R', 'Naked', '2019–nay', 649),
      m('Monkey', 'Mini', '2018–nay', 125),
      m('MSX 125 (Grom)', 'Mini', '2013–nay', 125),
      m('ADV 160', 'Tay ga', '2022–nay', 157),
      m('PCX 160', 'Tay ga', '2021–nay', 157),
    ],
  },
  {
    name: 'Yamaha',
    nhtsaMakes: ['yamaha'],
    models: [
      m('Exciter 150', 'Côn tay', '2014–2021', 150),
      m('Exciter 155 VVA', 'Côn tay', '2021–nay', 155),
      m('Sirius', 'Xe số', '2002–nay', 110),
      m('Jupiter', 'Xe số', '2001–nay', 115),
      m('NVX 155', 'Tay ga', '2017–nay', 155),
      m('Grande', 'Tay ga', '2013–nay', 125),
      m('Janus', 'Tay ga', '2016–nay', 125),
      m('Freego', 'Tay ga', '2019–nay', 125),
      m('Latte', 'Tay ga', '2019–nay', 125),
      m('R15 V4', 'Sport', '2022–nay', 155),
      m('MT-15', 'Naked', '2019–nay', 155),
      m('XSR155', 'Classic', '2019–nay', 155),
      m('YZF-R3', 'Sport', '2015–nay', 321),
      m('MT-03', 'Naked', '2016–nay', 321),
      m('MT-07', 'Naked', '2014–nay', 689),
      m('MT-09', 'Naked', '2014–nay', 890),
      m('PG-1', 'Xe số', '2023–nay', 114),
    ],
  },
  {
    name: 'Suzuki',
    nhtsaMakes: ['suzuki'],
    models: [
      m('Raider R150', 'Côn tay', '2016–nay', 150),
      m('Satria F150', 'Côn tay', '2016–nay', 150),
      m('GSX-R150', 'Sport', '2017–nay', 150),
      m('GSX-S150', 'Naked', '2017–nay', 150),
      m('Burgman Street', 'Tay ga', '2020–nay', 125),
      m('Address', 'Tay ga', '2014–nay', 110),
      m('Axelo', 'Côn tay', '2013–nay', 125),
      m('V-Strom 250SX', 'Adventure', '2023–nay', 249),
    ],
  },
  {
    name: 'Kawasaki',
    nhtsaMakes: ['kawasaki'],
    models: [
      m('Z300', 'Naked', '2015–2019', 296),
      m('Z400', 'Naked', '2019–nay', 399),
      m('Ninja 400', 'Sport', '2018–nay', 399),
      m('Z650', 'Naked', '2017–nay', 649),
      m('Ninja 650', 'Sport', '2017–nay', 649),
      m('Z900', 'Naked', '2017–nay', 948),
      m('W175', 'Classic', '2017–nay', 177),
      m('Versys 650', 'Touring', '2015–nay', 649),
      m('ZX-10R', 'Sport', '2011–nay', 998),
    ],
  },
  {
    name: 'Piaggio',
    nhtsaMakes: ['piaggio', 'vespa'],
    models: [
      m('Vespa Sprint', 'Tay ga', '2014–nay', 125),
      m('Vespa Primavera', 'Tay ga', '2013–nay', 125),
      m('Vespa GTS', 'Tay ga', '2003–nay', 300),
      m('Liberty', 'Tay ga', '2009–nay', 125),
      m('Medley', 'Tay ga', '2016–nay', 125),
      m('Vespa LX', 'Tay ga', '2009–nay', 125),
    ],
  },
  {
    name: 'SYM',
    nhtsaMakes: ['sym'],
    models: [
      m('Attila', 'Tay ga', '2003–nay', 125),
      m('Elite', 'Tay ga', '2009–nay', 50),
      m('Galaxy', 'Xe số', '2006–nay', 110),
      m('Star SR', 'Côn tay', '2018–nay', 170),
      m('Husky', 'Classic', '2010–nay', 125),
    ],
  },
  {
    name: 'Ducati',
    nhtsaMakes: ['ducati'],
    models: [
      m('Monster', 'Naked', '1993–nay', 937),
      m('Scrambler Icon', 'Classic', '2015–nay', 803),
      m('Panigale V2', 'Sport', '2020–nay', 955),
      m('Panigale V4', 'Sport', '2018–nay', 1103),
      m('Streetfighter V4', 'Naked', '2020–nay', 1103),
      m('Multistrada V4', 'Adventure', '2021–nay', 1158),
      m('Diavel V4', 'Cruiser', '2023–nay', 1158),
    ],
  },
  {
    name: 'BMW Motorrad',
    nhtsaMakes: ['bmw'],
    models: [
      m('G 310 R', 'Naked', '2016–nay', 313),
      m('G 310 GS', 'Adventure', '2017–nay', 313),
      m('S 1000 RR', 'Sport', '2009–nay', 999),
      m('S 1000 R', 'Naked', '2014–nay', 999),
      m('R 1250 GS', 'Adventure', '2019–2023', 1254),
      m('R nineT', 'Classic', '2014–nay', 1170),
    ],
  },
  {
    name: 'KTM',
    nhtsaMakes: ['ktm'],
    models: [
      m('Duke 200', 'Naked', '2012–nay', 200),
      m('Duke 390', 'Naked', '2013–nay', 373),
      m('RC 390', 'Sport', '2014–nay', 373),
      m('390 Adventure', 'Adventure', '2020–nay', 373),
      m('890 Duke', 'Naked', '2020–nay', 889),
      m('1290 Super Duke R', 'Naked', '2014–nay', 1301),
    ],
  },
  {
    name: 'Triumph',
    nhtsaMakes: ['triumph'],
    models: [
      m('Speed 400', 'Naked', '2023–nay', 398),
      m('Scrambler 400 X', 'Classic', '2023–nay', 398),
      m('Trident 660', 'Naked', '2021–nay', 660),
      m('Street Triple', 'Naked', '2007–nay', 765),
      m('Bonneville T120', 'Classic', '2016–nay', 1200),
      m('Tiger 900', 'Adventure', '2020–nay', 888),
    ],
  },
  {
    name: 'Harley-Davidson',
    nhtsaMakes: ['harley davidson'],
    models: [
      m('Nightster', 'Cruiser', '2022–nay', 975),
      m('Sportster S', 'Cruiser', '2021–nay', 1252),
      m('Fat Boy', 'Cruiser', '1990–nay', 1868),
      m('Street Glide', 'Touring', '2006–nay', 1923),
      m('Pan America 1250', 'Adventure', '2021–nay', 1252),
      m('X350', 'Naked', '2023–nay', 353),
    ],
  },
  {
    name: 'Royal Enfield',
    nhtsaMakes: ['royal enfield'],
    models: [
      m('Classic 350', 'Classic', '2021–nay', 349),
      m('Hunter 350', 'Classic', '2022–nay', 349),
      m('Meteor 350', 'Cruiser', '2020–nay', 349),
      m('Himalayan', 'Adventure', '2016–nay', 411),
      m('Interceptor 650', 'Classic', '2018–nay', 648),
      m('Continental GT 650', 'Classic', '2018–nay', 648),
    ],
  },
];
