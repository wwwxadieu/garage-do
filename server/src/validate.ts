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

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const field = String(issue?.path?.[0] ?? '');
  const label = FIELD_VI[field] ?? field;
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
