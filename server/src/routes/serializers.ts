/** DB row → API JSON (field names exactly as in API.md). */
import { maxFine } from '../legal/rules.js';
import { imageApiPath } from '../catalog/thumbs.js';

const iso = (d: Date | string | null | undefined) => (d == null ? null : new Date(d).toISOString());

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  created_at: Date;
}
export const toUser = (r: UserRow) => ({
  id: r.id,
  email: r.email,
  displayName: r.display_name,
  createdAt: iso(r.created_at),
});

export interface BikeRow {
  id: string;
  brand_name: string;
  model_name: string;
  model_id: string | null;
  year: number | null;
  color: string | null;
  nickname: string | null;
  cover_photo_id: string | null;
  style: string;
  model_image_url: string | null;
  model_image_kind?: string | null;
  model_image_credit?: string | null;
  model_image_by_me?: boolean | null;
  note_count: number;
  status?: string | null;
  expected_at?: string | null;
  sold_price?: number | null;
  sold_at?: string | null;
  created_at: Date;
  updated_at: Date;
}
export const toBike = (r: BikeRow) => ({
  id: r.id,
  brandName: r.brand_name,
  modelName: r.model_name,
  modelId: r.model_id,
  year: r.year,
  color: r.color,
  nickname: r.nickname,
  coverPhotoId: r.cover_photo_id,
  style: r.style ?? 'other',
  // v1.6: a member photo has no external original (internal marker) → only modelImageApiUrl.
  modelImageUrl: r.model_image_kind === 'user' ? null : r.model_image_url ?? null,
  modelImageApiUrl: imageApiPath(r.model_id, r.model_image_url),
  modelImageKind: r.model_image_kind ?? null,
  modelImageCredit: r.model_image_credit ?? null,
  modelImageUploadedByMe: Boolean(r.model_image_by_me),
  noteCount: Number(r.note_count ?? 0),
  // v1.8: status of the bike itself (owned | incoming | sold).
  status: r.status ?? 'owned',
  expectedAt: r.expected_at ?? null,
  soldPrice: r.sold_price == null ? null : Number(r.sold_price),
  soldAt: r.sold_at ?? null,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
});

export interface PartRow {
  id: string;
  note_id: string;
  name: string;
  category: string;
  price: number;
  quantity: number;
  shop: string | null;
  link: string | null;
  status: string;
  note: string | null;
  position: number;
  labor_cost: number;
  install_note: string | null;
  warranty_until: string | Date | null;
  stock_part: string | null;
  stock_note: string | null;
  legal_risk: string;
  legal_rule_key: string | null;
  legal_auto: boolean;
  expected_at?: string | Date | null;
  sold_price?: number | null;
  sold_at?: string | Date | null;
  stock_name?: string | null;
  created_at: Date;
  updated_at: Date;
}
const ymd = (d: string | Date | null | undefined): string | null => {
  if (d == null) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  // Fallback if a driver ever returns a Date: format the calendar date it was built from (local).
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
/** `photos` (kinds part + receipt) is included when given (Note detail, PATCH, POST → []). */
export const toPart = (r: PartRow, photos?: PhotoRow[]) => ({
  id: r.id,
  noteId: r.note_id,
  name: r.name,
  category: r.category,
  price: Number(r.price),
  quantity: r.quantity,
  shop: r.shop,
  link: r.link,
  status: r.status,
  note: r.note,
  position: r.position,
  laborCost: Number(r.labor_cost ?? 0),
  installNote: r.install_note ?? null,
  warrantyUntil: ymd(r.warranty_until),
  stockPart: r.stock_part ?? null,
  stockNote: r.stock_note ?? null,
  legalRisk: r.legal_risk ?? 'none',
  legalRuleKey: r.legal_rule_key ?? null,
  legalAuto: Boolean(r.legal_auto),
  // v1.7
  expectedAt: ymd(r.expected_at),
  soldPrice: r.sold_price == null ? null : Number(r.sold_price),
  soldAt: ymd(r.sold_at),
  stockName: r.stock_name ?? null,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
  ...(photos ? { photos: photos.map(toPhoto) } : {}),
});

export interface PhotoRow {
  id: string;
  note_id: string | null;
  part_id: string | null;
  kind: string;
  width: number | null;
  height: number | null;
  created_at: Date;
}
export const toPhoto = (r: PhotoRow) => ({
  id: r.id,
  noteId: r.note_id,
  partId: r.part_id,
  kind: r.kind,
  url: `/photos/${r.id}`,
  width: r.width,
  height: r.height,
  createdAt: iso(r.created_at),
});

export interface NoteSummaryRow {
  id: string;
  bike_id: string;
  title: string;
  body: string;
  status: string;
  status_auto: boolean;
  part_count: number;
  installed_count: number;
  bought_count: number;
  planned_count: number;
  ordered_count?: number;
  sold_count?: number;
  total: number;
  spent: number;
  installed_total: number;
  bought_total: number;
  planned_total: number;
  ordered_total?: number;
  sold_total?: number;
  recovered?: number;
  labor_total: number;
  high_count: number;
  low_count: number;
  high_rule_keys: (string | null)[] | null;
  stock_kept: number;
  stock_sold: number;
  stock_discarded: number;
  updated_at: Date;
}

/**
 * Auto note status. v1.7: sold parts are no longer on the bike and are ignored; ordered counts as progress.
 * No parts → planning; all (non-sold) parts planned → planning; all installed (or every part sold) → done;
 * otherwise in_progress.
 */
export function computeStatus(
  r: Pick<NoteSummaryRow, 'status' | 'status_auto' | 'part_count' | 'installed_count' | 'planned_count'> & { sold_count?: number },
): string {
  if (!r.status_auto) return r.status;
  const n = Number(r.part_count);
  if (n === 0) return 'planning';
  const active = n - Number(r.sold_count ?? 0);
  if (active === 0) return 'done';
  if (Number(r.planned_count) === active) return 'planning';
  if (Number(r.installed_count) === active) return 'done';
  return 'in_progress';
}

export const toNoteSummary = (r: NoteSummaryRow) => ({
  id: r.id,
  bikeId: r.bike_id,
  title: r.title,
  snippet: Array.from(r.body ?? '').slice(0, 140).join(''),
  status: computeStatus(r),
  partCount: Number(r.part_count),
  installedCount: Number(r.installed_count),
  boughtCount: Number(r.bought_count),
  plannedCount: Number(r.planned_count),
  orderedCount: Number(r.ordered_count ?? 0),
  soldCount: Number(r.sold_count ?? 0),
  total: Number(r.total),
  spent: Number(r.spent),
  recovered: Number(r.recovered ?? 0),
  netSpent: Number(r.spent) - Number(r.recovered ?? 0),
  laborTotal: Number(r.labor_total ?? 0),
  legal: {
    highCount: Number(r.high_count ?? 0),
    lowCount: Number(r.low_count ?? 0),
    maxFine: maxFine(r.high_rule_keys ?? []),
  },
  stockSummary: {
    kept: Number(r.stock_kept ?? 0),
    sold: Number(r.stock_sold ?? 0),
    discarded: Number(r.stock_discarded ?? 0),
  },
  updatedAt: iso(r.updated_at),
});
