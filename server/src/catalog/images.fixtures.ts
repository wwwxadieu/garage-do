/** Recorded-shape responses of the Wikipedia search API (generator=search, prop=pageimages|info). */

const page = (pageid: number, index: number, title: string, file: string | null, extra: Record<string, unknown> = {}) => ({
  pageid,
  ns: 0,
  title,
  index,
  ...(file
    ? {
        thumbnail: {
          source: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}/640px-${file}`,
          width: 640,
          height: 427,
        },
        pageimage: file,
      }
    : {}),
  contentmodel: 'wikitext',
  pagelanguage: 'en',
  touched: '2026-11-30T10:00:00Z',
  lastrevid: 1234567,
  length: 23456,
  fullurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
  editurl: `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(title.replace(/ /g, '_'))}&action=edit`,
  canonicalurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
  ...extra,
});

/** "Yamaha MT-03" motorcycle — the MT-07 page ranks first, must not be picked for MT-03. */
export const MT03 = {
  batchcomplete: '',
  continue: { gsroffset: 3, continue: 'gsroffset||' },
  query: {
    pages: {
      '4400001': page(4400001, 2, 'Yamaha MT-03', 'Yamaha_MT-03_2020.jpg'),
      '4400002': page(4400002, 1, 'Yamaha MT-07', 'Yamaha_MT-07_2018.jpg'),
      '4400003': page(4400003, 3, 'Yamaha YZF-R3', 'Yamaha_YZF-R3.jpg'),
    },
  },
};

/** "Honda Air Blade 125" — page title has no displacement. */
export const AIR_BLADE = {
  batchcomplete: '',
  query: {
    pages: {
      '1': page(1, 1, 'Honda Air Blade', 'Honda_Air_Blade_125_2020.jpg'),
      '2': page(2, 2, 'Honda Click', 'Honda_Click_125i.jpg'),
    },
  },
};

/** Only unrelated / unusable pages: logo, other brand, list, page without image. */
export const UNRELATED = {
  batchcomplete: '',
  query: {
    pages: {
      '10': page(10, 1, 'Honda', 'Honda_Logo.svg'),
      '11': page(11, 2, 'List of Honda motorcycles', 'Honda_CB750.jpg'),
      '12': page(12, 3, 'Suzuki Vision', 'Suzuki_Vision.jpg'),
      '13': page(13, 4, 'Honda Vision (disambiguation)', null),
    },
  },
};

/** Right page but its thumbnail is not on upload.wikimedia.org (must be ignored). */
export const FOREIGN_HOST = {
  query: {
    pages: {
      '20': {
        ...page(20, 1, 'Honda Lead', null),
        thumbnail: { source: 'http://example.com/lead.jpg', width: 640, height: 480 },
        pageimage: 'lead.jpg',
      },
    },
  },
};

/** No hits: the API omits `query` entirely. */
export const EMPTY = { batchcomplete: '' };

/** BMW Motorrad G 310 R — must not pick the G 310 GS page. */
export const G310 = {
  query: {
    pages: {
      '30': page(30, 1, 'BMW G 310 GS', 'BMW_G310GS.jpg'),
      '31': page(31, 2, 'BMW G 310 R', 'BMW_G310R.jpg'),
    },
  },
};

// ---------------------------------------------------------------- v1.3 (formatversion=2)

/** Live 2026 shape: thumbnails on thumb.wikimedia.org with utm_* parameters. */
const thumb = (file: string) => ({
  source: `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}/960px-${file}?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail`,
  width: 640,
  height: 427,
});
const v2page = (pageid: number, title: string, file: string | null, extra: Record<string, unknown> = {}) => ({
  pageid,
  ns: 0,
  title,
  ...(file ? { thumbnail: thumb(file), pageimage: file } : {}),
  contentmodel: 'wikitext',
  pagelanguage: 'en',
  pagelanguagehtmlcode: 'en',
  pagelanguagedir: 'ltr',
  touched: '2026-12-01T10:00:00Z',
  lastrevid: 1,
  length: 1000,
  fullurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
  editurl: `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(title.replace(/ /g, '_'))}&action=edit`,
  canonicalurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
  ...extra,
});
const missing = (title: string) => ({ ns: 0, title, missing: true });

/**
 * action=query&titles=…&redirects=1&formatversion=2 — normalized + (chained) redirects + missing pages.
 * Requested (among others): "honda Click" (normalized), "Honda Wave" → "Honda Wave (motorcycle)" →
 * "Honda Wave series" (chain), "Honda Air Blade 125 (scooter)" → a list page (must be ignored).
 */
export const BATCH = {
  batchcomplete: true,
  query: {
    normalized: [{ fromencoded: false, from: 'honda Click', to: 'Honda Click' }],
    redirects: [
      { from: 'Honda Wave', to: 'Honda Wave (motorcycle)' },
      { from: 'Honda Wave (motorcycle)', to: 'Honda Wave series' },
      { from: 'Honda Wave Alpha', to: 'Honda Wave series', tofragment: 'Wave Alpha' },
      { from: 'Honda Air Blade 125 (scooter)', to: 'List of Honda motorcycles' },
      { from: 'Honda MSX 125', to: 'Honda Grom' },
      { from: 'Yamaha MT-03 (motorcycle)', to: 'Yamaha MT-07' },
    ],
    pages: [
      v2page(101, 'Honda Air Blade', 'Honda_Air_Blade_125_2020.jpg'),
      missing('Honda Air Blade 125'),
      missing('Honda Air Blade 125 (motorcycle)'),
      v2page(102, 'List of Honda motorcycles', 'Honda_CB750.jpg'),
      v2page(103, 'Honda Grom', 'Honda_Grom_2021.jpg'),
      v2page(104, 'Yamaha MT-03', 'Yamaha_MT-03_2020.jpg'),
      v2page(105, 'Yamaha MT-07', 'Yamaha_MT-07_2018.jpg'),
      v2page(106, 'Honda Wave series', 'Honda_Wave_110i.jpg'),
      v2page(107, 'Honda Click', 'Honda_Click_125i.jpg'),
      v2page(108, 'Yamaha Y15ZR', 'Yamaha_Y15ZR_2016.jpg'), // (live: missing — kept to test trusted aliases)
      v2page(111, 'Yamaha YZF-R15', 'Yamaha_YZF-R15_V4.jpg'),
      missing('Yamaha Exciter 150'),
      missing('Yamaha Exciter'),
      v2page(109, 'Honda Vision', null, { pageprops: { disambiguation: '' } }),
      v2page(110, 'Honda Future', 'Honda_logo.svg'),
      { title: 'Bad|Title', invalidreason: 'The requested page title contains invalid characters: "|".', invalid: true },
    ],
  },
};

const fileInfo = (file: string, mime: string, lic: string | null, extra: Record<string, unknown> = {}) => ({
  thumburl: `https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1a/${file}/960px-${file}?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail`,
  thumbwidth: 640,
  thumbheight: 480,
  url: `https://upload.wikimedia.org/wikipedia/commons/1/1a/${file}`,
  descriptionurl: `https://commons.wikimedia.org/wiki/File:${file}`,
  descriptionshorturl: 'https://commons.wikimedia.org/w/index.php?curid=1',
  mime,
  extmetadata: lic ? { LicenseShortName: { value: lic, source: 'commons-desc-page', hidden: '' } } : {},
  ...extra,
});
const filePage = (pageid: number, index: number, file: string, info: Record<string, unknown>) => ({
  pageid,
  ns: 6,
  title: `File:${file.replace(/_/g, ' ')}`,
  index,
  imagerepository: 'local',
  imageinfo: [info],
});

/** Commons generator=search for "Honda Wave Alpha" filetype:bitmap — only index 5 is usable. */
export const COMMONS_WAVE = {
  batchcomplete: true,
  continue: { gsroffset: 5, continue: 'gsroffset||' },
  query: {
    pages: [
      filePage(201, 5, 'Honda_Wave_Alpha_110_(2017),_Hanoi.jpg', fileInfo('Honda_Wave_Alpha_110_(2017),_Hanoi.jpg', 'image/jpeg', 'CC BY-SA 4.0')),
      filePage(202, 1, 'Honda_Wave_Alpha_engine.jpg', fileInfo('Honda_Wave_Alpha_engine.jpg', 'image/jpeg', 'CC BY 2.0')),
      filePage(203, 2, 'Honda_Future_125_2019.jpg', fileInfo('Honda_Future_125_2019.jpg', 'image/jpeg', 'CC0')),
      filePage(204, 3, 'Honda_Wave_Alpha_2015.tif', fileInfo('Honda_Wave_Alpha_2015.tif', 'image/tiff', 'CC BY-SA 3.0')),
      filePage(205, 4, 'Honda_Wave_Alpha_red.jpg', {
        ...fileInfo('Honda_Wave_Alpha_red.jpg', 'image/jpeg', 'CC BY-SA 3.0'),
        thumburl: 'https://example.com/640px-Honda_Wave_Alpha_red.jpg',
      }),
    ],
  },
};

/** Commons hit whose licence carries HTML markup, and a Public domain one. */
export const COMMONS_HTML_LICENCE = {
  query: {
    pages: [
      filePage(301, 1, 'Yamaha_Exciter_150_Vietnam.jpg', fileInfo('Yamaha_Exciter_150_Vietnam.jpg', 'image/jpeg', '<span>CC BY-SA 2.0</span>')),
    ],
  },
};

/** Live result for "Honda Future 125" (unordered pages, index 1 = best): brandless file first, Supra X second. */
export const COMMONS_FUTURE = {
  batchcomplete: true,
  continue: { gsroffset: 5, continue: 'gsroffset||' },
  query: {
    pages: [
      filePage(402, 2, 'Honda_Supra_X_125_FI_-_Jakarta_Fair_2016.jpg', fileInfo('Honda_Supra_X_125_FI_-_Jakarta_Fair_2016.jpg', 'image/jpeg', 'CC BY-SA 4.0')),
      filePage(401, 1, 'Future_125_FI.jpg', fileInfo('Future_125_FI.jpg', 'image/jpeg', 'CC BY-SA 3.0')),
      filePage(403, 3, 'Yamaha_Future_125.jpg', fileInfo('Yamaha_Future_125.jpg', 'image/jpeg', 'CC0')),
    ],
  },
};

/** Live HTTP-200 error body from Commons search. */
export const CIRRUS_BUSY = {
  error: { code: 'cirrussearch-too-busy-error', info: 'Search is currently too busy. Please try again later.' },
  servedby: 'mw-api-ext.eqiad.main-0',
};
