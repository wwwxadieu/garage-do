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
