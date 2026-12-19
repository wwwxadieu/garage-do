/** DB row → API JSON (field names exactly as in API.md). */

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
  note_count: number;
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
  modelImageUrl: r.model_image_url ?? null,
  noteCount: Number(r.note_count ?? 0),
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
  created_at: Date;
  updated_at: Date;
}
export const toPart = (r: PartRow) => ({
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
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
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
  total: number;
  spent: number;
  installed_total: number;
  bought_total: number;
  planned_total: number;
  updated_at: Date;
}

export function computeStatus(r: Pick<NoteSummaryRow, 'status' | 'status_auto' | 'part_count' | 'installed_count' | 'planned_count'>): string {
  if (!r.status_auto) return r.status;
  const n = Number(r.part_count);
  if (n === 0 || Number(r.planned_count) === n) return 'planning';
  if (Number(r.installed_count) === n) return 'done';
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
  total: Number(r.total),
  spent: Number(r.spent),
  updatedAt: iso(r.updated_at),
});
