/** Bike style enum (API.md v1.1) + heuristic classifier for catalog names without curated metadata. */
import { fold } from '../text.js';

export const STYLES = [
  'sport',
  'naked',
  'scooter',
  'underbone',
  'adventure',
  'touring',
  'cruiser',
  'classic',
  'offroad',
  'other',
] as const;
export type Style = (typeof STYLES)[number];

export const STYLE_LABELS: Record<Style, string> = {
  sport: 'Sport',
  naked: 'Naked',
  scooter: 'Tay ga',
  underbone: 'Xe số / Côn tay',
  adventure: 'Adventure',
  touring: 'Touring',
  cruiser: 'Cruiser',
  classic: 'Classic / Cafe racer',
  offroad: 'Cào cào / Offroad',
  other: 'Khác',
};

export const isStyle = (v: unknown): v is Style => typeof v === 'string' && (STYLES as readonly string[]).includes(v);

/** Seed `type` hint (Vietnamese/English) → style. Unknown → null. */
const TYPE_TO_STYLE: Record<string, Style> = {
  'tay ga': 'scooter',
  scooter: 'scooter',
  'xe so': 'underbone',
  'con tay': 'underbone',
  underbone: 'underbone',
  naked: 'naked',
  sport: 'sport',
  touring: 'touring',
  cruiser: 'cruiser',
  adventure: 'adventure',
  classic: 'classic',
  offroad: 'offroad',
  'cao cao': 'offroad',
};

export function styleFromType(type: string | null | undefined): Style | null {
  if (!type) return null;
  return TYPE_TO_STYLE[fold(type)] ?? null;
}

/**
 * Ordered keyword rules, matched against the folded (lowercase, no diacritics) "brand model" text.
 * Order matters: more specific families first (touring "Electra Glide Classic" before classic,
 * adventure "CRF1100L Africa Twin" before offroad "crf", sport "GSX-R"/"CBR" before naked "GSX-S"/"CB…R", offroad "DR-Z400" before naked "Z400").
 */
const RULES: [Style, RegExp][] = [
  ['touring', /\b(gold ?wing|touring|electra ?glide|road ?glide|street ?glide|road ?king|ultra limited|k ?1600|rt\b|fjr)/],
  ['scooter', /\b(adv ?\d{3}|silver ?wing|forza|burgman|[nxt]-?max\w*|pcx\w*)\b/],
  [
    'adventure',
    /\b(gs|gsa|adventure|tiger|himalayan|africa ?twin|versys|v-?strom|tenere|multistrada|pan america|desert ?x|transalp|cb ?\d{3}x|nc ?\d{3}x)\b/,
  ],
  ['classic', /\b(z ?\d{3,4} ?rs)\b/],
  [
    'sport',
    /\b(ninja|cbr\w*|yzf\w*|gsx-?r\w*|zx-?\d+\w*|rc ?\d{0,3}|panigale|superleggera|hayabusa|fireblade|daytona|rsv ?4|supersport|(yzf-?)?r ?(1|3|6|7|9|15|25|125)m?|s ?1000 ?rr|\d* ?rr)\b/,
  ],
  [
    'offroad',
    /\b(crf ?\d*[a-z]*|klx ?\d*|kx ?\d+|wr ?\d{3}[a-z]?|yz ?\d{2,3}[a-z]*|\d{2,3} ?exc|exc|xr ?\d{2,3}[a-z]*|dr-?z ?\w*|enduro|motocross|dirt|trail)\b/,
  ],
  [
    'naked',
    /\b(mt-? ?\d{2,3}\w*|z ?\d{2,4}\w*|duke|street ?triple|speed ?triple|monster|streetfighter|cb ?\d{2,4} ?r|gsx-? ?s ?\d*|trident|tuono|brutale|hornet|naked|fz ?\d*|sv ?\d{3}|grom|msx ?\d*|[fgks] ?\d{3,4} ?r|speed ?\d{3,4})\b/,
  ],
  [
    'cruiser',
    /\b(rebel|vulcan|softail|sportster|nightster|cruiser|shadow|boulevard|bobber|fat ?boy|fat ?bob|breakout|intruder|v ?star|bolt|diavel|meteor|low ?rider|street ?bob|dyna)\b/,
  ],
  [
    'classic',
    /\b(bonneville|xsr ?\w*|classic|cafe|scrambler|thruxton|w ?(800|650|175)|nine ?t|sr ?400|interceptor|continental ?gt|hunter ?\d*|monkey|husky|speed twin)\b/,
  ],
  [
    'scooter',
    /\b(vespa|scooter|vision|air ?blade|vario|sh ?(mode|\d{2,3}i?)|lead|grande|janus|freego|latte|nvx|liberty|medley|attila|elite|address|metropolitan|ruckus|zuma|majesty|primavera)\b/,
  ],
  ['underbone', /\b(wave|future|exciter|sirius|jupiter|winner|raider|satria|super ?cub|cub|blade|axelo|galaxy|pg-?1)\b/],
];

/** Pure heuristic: style for a model name (brand optional). `type` (seed hint) wins when it maps to a style. */
export function classifyStyle(name: string, brand = '', type: string | null = null): Style {
  const fromType = styleFromType(type);
  if (fromType) return fromType;
  const text = fold(`${brand} ${name}`).replace(/_/g, ' ');
  for (const [style, re] of RULES) {
    if (re.test(text)) return style;
  }
  return 'other';
}
