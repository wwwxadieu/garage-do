/**
 * v1.6 — sample photos set by members for catalog models without an image ("Ảnh mẫu do thành viên đặt").
 *
 * The upload is decoded with sharp, auto-rotated, stripped of ALL metadata (EXIF incl. GPS, XMP, IPTC,
 * ICC → sRGB), fitted inside 1600 px and stored as WebP in model_user_images. The model then gets
 * image_kind 'user', image_credit "Ảnh thành viên · <displayName>" and image_url = an internal marker
 * ("member:<model id>:<token>") so the existing serializers/thumbnail route work unchanged.
 * Automated sources (Wikimedia queue, official crawler) never overwrite such a model.
 */
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import type { Sql } from '../db.js';
import { MAX_INPUT_PIXELS } from './thumbs.js';

export const MEMBER_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MEMBER_MAX_SIDE = 1600;
export const MEMBER_WEBP_QUALITY = 80;
export const MEMBER_UPLOADS_PER_HOUR = 20;
export const MEMBER_CREDIT_PREFIX = 'Ảnh thành viên · ';

const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp', 'heif']);

export class MemberImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MemberImageError';
  }
}

/** ISO-BMFF HEIC/HEIF brands (iPhone photos). The prebuilt sharp decodes AVIF but not HEVC-coded HEIC. */
function isHeicContainer(buf: Buffer): boolean {
  if (buf.length < 12 || buf.toString('ascii', 4, 8) !== 'ftyp') return false;
  const brand = buf.toString('ascii', 8, 12);
  return ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand);
}

export interface ProcessedImage {
  bytes: Buffer;
  width: number;
  height: number;
}

/**
 * Decode → auto-rotate → fit inside 1600 px (never upscale) → WebP q80 with NO metadata.
 * Throws MemberImageError with a Vietnamese message for anything that is not a supported image.
 */
export async function processMemberImage(input: Buffer): Promise<ProcessedImage> {
  if (!input.length) throw new MemberImageError('Thiếu file ảnh');
  let format: string | undefined;
  try {
    format = (await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
  } catch {
    format = undefined;
  }
  if (!format || !ACCEPTED_FORMATS.has(format)) {
    if (isHeicContainer(input)) {
      throw new MemberImageError('Máy chủ chưa đọc được ảnh HEIC. Hãy chọn ảnh JPEG, PNG hoặc WebP.');
    }
    throw new MemberImageError('Chỉ hỗ trợ ảnh JPEG, PNG, WebP hoặc HEIC/AVIF');
  }
  try {
    // sharp drops EXIF/XMP/IPTC/ICC unless withMetadata()/keepExif() is called — we never call them.
    const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
      .rotate()
      .resize({ width: MEMBER_MAX_SIDE, height: MEMBER_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: MEMBER_WEBP_QUALITY, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: data, width: info.width, height: info.height };
  } catch (e) {
    if (isHeicContainer(input)) {
      throw new MemberImageError('Máy chủ chưa đọc được ảnh HEIC. Hãy chọn ảnh JPEG, PNG hoặc WebP.');
    }
    if (/pixel limit/i.test(String((e as Error).message))) throw new MemberImageError('Ảnh quá lớn (tối đa 50 megapixel)');
    throw new MemberImageError('Không đọc được ảnh này, hãy chọn ảnh khác');
  }
}

export const newMemberMarker = (modelId: string) => `member:${modelId.toLowerCase()}:${randomBytes(8).toString('hex')}`;

export type SetResult = { ok: true } | { ok: false; reason: 'not_found' | 'conflict' };

/**
 * Store the photo and make it the model's image — only when the model has no image or already has a
 * member image (any member may replace a member image; official/Wikimedia images are never replaced).
 * One transaction; the conditional UPDATE is the guard (no race with the automated sources).
 */
export async function setMemberImage(
  sql: Sql,
  modelId: string,
  userId: string,
  img: ProcessedImage,
): Promise<SetResult> {
  return sql.begin(async (tx) => {
    const [u] = await tx<{ display_name: string }[]>`SELECT display_name FROM users WHERE id = ${userId}`;
    const credit = `${MEMBER_CREDIT_PREFIX}${u?.display_name ?? 'Thành viên'}`;
    const marker = newMemberMarker(modelId);
    const res = await tx`
      UPDATE catalog_models SET image_url = ${marker}, image_credit = ${credit}, image_source_url = NULL,
        image_kind = 'user', image_checked_at = now(), updated_at = now()
      WHERE id = ${modelId} AND (image_kind = 'user' OR (image_url IS NULL AND image_kind IS NULL))`;
    if (!res.count) {
      const [m] = await tx`SELECT 1 FROM catalog_models WHERE id = ${modelId}`;
      return { ok: false, reason: m ? 'conflict' : 'not_found' } as const;
    }
    await tx`
      INSERT INTO model_user_images (model_id, user_id, bytes, width, height, size)
      VALUES (${modelId}, ${userId}, ${img.bytes}, ${img.width}, ${img.height}, ${img.bytes.length})
      ON CONFLICT (model_id) DO UPDATE SET user_id = EXCLUDED.user_id, bytes = EXCLUDED.bytes,
        width = EXCLUDED.width, height = EXCLUDED.height, size = EXCLUDED.size, created_at = now()`;
    // Variants of the previous photo are obsolete (they would also be ignored: source_url changed).
    await tx`DELETE FROM image_cache WHERE model_id = ${modelId}`;
    return { ok: true } as const;
  });
}

export type RemoveResult = 'ok' | 'not_found' | 'forbidden';

/** Only the uploader may remove a member image; the DB trigger resets the model (no image, lookup due). */
export async function removeMemberImage(sql: Sql, modelId: string, userId: string): Promise<RemoveResult> {
  const [row] = await sql<{ user_id: string }[]>`
    SELECT u.user_id FROM model_user_images u JOIN catalog_models m ON m.id = u.model_id
    WHERE u.model_id = ${modelId} AND m.image_kind = 'user'`;
  if (!row) return 'not_found';
  if (row.user_id !== userId) return 'forbidden';
  const res = await sql`DELETE FROM model_user_images WHERE model_id = ${modelId} AND user_id = ${userId}`;
  return res.count ? 'ok' : 'not_found';
}

/** Sliding-window limiter per user, shared by every endpoint that sets a member image. */
export class UploadLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private max = MEMBER_UPLOADS_PER_HOUR,
    private windowMs = 60 * 60_000,
    private now: () => number = Date.now,
  ) {}

  /** Records one attempt; returns seconds to wait when over the limit (attempt not recorded), else 0. */
  take(userId: string): number {
    const t = this.now();
    const list = (this.hits.get(userId) ?? []).filter((x) => t - x < this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(userId, list);
      return Math.max(1, Math.ceil((list[0] + this.windowMs - t) / 1000));
    }
    list.push(t);
    this.hits.set(userId, list);
    if (this.hits.size > 10_000) {
      for (const [k, v] of this.hits) if (!v.length || t - v[v.length - 1] >= this.windowMs) this.hits.delete(k);
    }
    return 0;
  }
}
