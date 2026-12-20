import { z, type ZodTypeAny } from 'zod';
import { ApiError, notFound } from './errors.js';
import { STYLES } from './catalog/style.js';

const FIELD_VI: Record<string, string> = {
  email: 'Email',
  password: 'Mật khẩu',
  displayName: 'Tên hiển thị',
  brandName: 'Hãng xe',
  modelName: 'Dòng xe',
  modelId: 'Mẫu xe',
  year: 'Năm',
  color: 'Màu',
  nickname: 'Biệt danh',
  title: 'Tiêu đề',
  body: 'Nội dung',
  name: 'Tên món đồ',
  category: 'Nhóm',
  price: 'Giá',
  quantity: 'Số lượng',
  shop: 'Cửa hàng',
  link: 'Link',
  status: 'Trạng thái',
  note: 'Ghi chú',
  position: 'Vị trí',
  text: 'Nội dung',
  kind: 'Loại ảnh',
  style: 'Kiểu xe',
  laborCost: 'Tiền công',
  installNote: 'Ghi chú lắp đặt',
  warrantyUntil: 'Ngày hết bảo hành',
  stockPart: 'Tình trạng đồ zin',
  stockNote: 'Ghi chú đồ zin',
  legalRisk: 'Mức rủi ro pháp lý',
  legalRuleKey: 'Quy định',
  legalAuto: 'Gợi ý pháp lý',
  expectedAt: 'Ngày dự kiến về',
  soldPrice: 'Giá bán lại',
  soldAt: 'Ngày bán',
  stockName: 'Tên đồ zin',
};

/** `labels` overrides FIELD_VI for one schema (e.g. bike `soldPrice` = "Giá bán xe", part `soldPrice` = "Giá bán lại"). */
export function parse<S extends ZodTypeAny>(schema: S, data: unknown, labels?: Record<string, string>): z.infer<S> {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const field = String(issue?.path?.[0] ?? '');
  const label = labels?.[field] ?? FIELD_VI[field] ?? field;
  const msg = label ? `${label} không hợp lệ` : 'Dữ liệu không hợp lệ';
  throw new ApiError(400, 'validation', msg);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Path ids: malformed → 404 (indistinguishable from "not yours"). */
export function idParam(params: unknown, key = 'id'): string {
  const v = (params as Record<string, unknown> | undefined)?.[key];
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw notFound();
  return v.toLowerCase();
}

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

// Common field schemas
export const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
export const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v));
export const uuid = z.string().regex(UUID_RE);
/** Bike style enum (API.md v1.1). Invalid → 400 "Kiểu xe không hợp lệ". */
export const styleEnum = z.enum(STYLES);

/** 'YYYY-MM-DD' (a real calendar date) | null | '' (→ null). */
export const dateText = z
  .string()
  .trim()
  .nullish()
  .refine((v) => {
    if (!v) return true;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 1950 && +m[1] <= 2200;
  })
  .transform((v) => (v === undefined ? undefined : v ? v : null));
