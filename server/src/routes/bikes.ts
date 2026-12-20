import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import { badRequest, notFound } from '../errors.js';
import { dateText, idParam, optText, parse, styleEnum, trimmed, uuid } from '../validate.js';
import { toBike, type BikeRow } from './serializers.js';

const year = z.number().int().min(1950).max(2100);
const MAX_PRICE = 100_000_000_000; // 100 tỷ VND — sanity cap (same as parts)

/** v1.8: status of the bike itself. */
export const BIKE_STATUSES = ['owned', 'incoming', 'sold'] as const;
/** v1.8 fields shared by create and patch (all optional; omitted = default on create / unchanged on patch). */
const v18 = {
  expectedAt: dateText,
  soldPrice: z.number().int().min(0).max(MAX_PRICE).nullish().transform((v) => (v === undefined ? undefined : v ?? null)),
  soldAt: dateText,
};
/** Bike-specific labels for validation messages ("Trạng thái xe không hợp lệ", …). */
export const BIKE_LABELS: Record<string, string> = {
  status: 'Trạng thái xe',
  expectedAt: 'Ngày xe về',
  soldPrice: 'Giá bán xe',
  soldAt: 'Ngày bán xe',
};

export const BikeCreate = z.object({
  brandName: trimmed(1, 60),
  modelName: trimmed(1, 80),
  modelId: uuid.nullish(),
  year: year.nullish(),
  color: optText(40),
  nickname: optText(40),
  style: styleEnum.optional(),
  status: z.enum(BIKE_STATUSES).default('owned'),
  ...v18,
});
export const BikePatch = z.object({
  brandName: trimmed(1, 60).optional(),
  modelName: trimmed(1, 80).optional(),
  modelId: uuid.nullish(),
  year: year.nullish(),
  color: optText(40),
  nickname: optText(40),
  style: styleEnum.optional(),
  status: z.enum(BIKE_STATUSES).optional(),
  ...v18,
});
const BikesQuery = z.object({ style: styleEnum.optional() });

/** Bike columns + note count + the linked catalog model's image. */
const BIKE_SELECT = `b.*, (SELECT count(*) FROM notes n WHERE n.bike_id = b.id) AS note_count,
  (SELECT m.image_url FROM catalog_models m WHERE m.id = b.model_id) AS model_image_url,
  (SELECT m.image_kind FROM catalog_models m WHERE m.id = b.model_id) AS model_image_kind,
  (SELECT m.image_credit FROM catalog_models m WHERE m.id = b.model_id) AS model_image_credit,
  EXISTS (SELECT 1 FROM model_user_images u JOIN catalog_models m ON m.id = u.model_id
          WHERE u.model_id = b.model_id AND u.user_id = b.owner_id AND m.image_kind = 'user') AS model_image_by_me`;

export async function getBike(sql: Sql, ownerId: string, id: string): Promise<BikeRow | undefined> {
  const [row] = await sql<BikeRow[]>`
    SELECT ${sql.unsafe(BIKE_SELECT)}
    FROM bikes b WHERE b.id = ${id} AND b.owner_id = ${ownerId}`;
  return row;
}

/** Validates modelId; returns the model's style (null when no model given). */
async function assertModel(sql: Sql, modelId: string | null | undefined): Promise<string | null> {
  if (!modelId) return null;
  const [m] = await sql<{ style: string }[]>`SELECT style FROM catalog_models WHERE id = ${modelId}`;
  if (!m) throw badRequest('Mẫu xe không tồn tại trong danh mục');
  return m.style;
}

export const bikeRoutes: FastifyPluginAsync<{ sql: Sql }> = async (app, { sql }) => {
  app.get('/bikes', async (req) => {
    const { style } = parse(BikesQuery, req.query);
    const rows = await sql<BikeRow[]>`
      SELECT ${sql.unsafe(BIKE_SELECT)}
      FROM bikes b WHERE b.owner_id = ${req.userId}
        AND (${style ?? null}::text IS NULL OR b.style = ${style ?? null}::text)
      ORDER BY b.created_at DESC`;
    return rows.map(toBike);
  });

  app.post('/bikes', async (req, reply) => {
    const b = parse(BikeCreate, req.body, BIKE_LABELS);
    const modelStyle = await assertModel(sql, b.modelId);
    // No explicit style: copy the catalog model's; manual bikes → 'other'.
    const style = b.style ?? modelStyle ?? 'other';
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO bikes (owner_id, brand_name, model_name, model_id, year, color, nickname, style,
                         status, expected_at, sold_price, sold_at)
      VALUES (${req.userId}, ${b.brandName}, ${b.modelName}, ${b.modelId ?? null}, ${b.year ?? null},
              ${b.color ?? null}, ${b.nickname ?? null}, ${style},
              ${b.status}, ${b.status === 'incoming' ? (b.expectedAt ?? null) : null}, ${b.soldPrice ?? null}, ${b.soldAt ?? null})
      RETURNING id`;
    return reply.status(201).send(toBike((await getBike(sql, req.userId, row.id))!));
  });

  app.patch('/bikes/:id', async (req) => {
    const id = idParam(req.params);
    const b = parse(BikePatch, req.body, BIKE_LABELS);
    const current = await getBike(sql, req.userId, id);
    if (!current) throw notFound('Không tìm thấy xe');
    const modelStyle = await assertModel(sql, b.modelId);
    const set: Record<string, unknown> = {};
    if (b.brandName !== undefined) set.brand_name = b.brandName;
    if (b.modelName !== undefined) set.model_name = b.modelName;
    if (b.modelId !== undefined) set.model_id = b.modelId;
    if (b.year !== undefined) set.year = b.year;
    if (b.color !== undefined) set.color = b.color;
    if (b.nickname !== undefined) set.nickname = b.nickname;
    if (b.status !== undefined) set.status = b.status;
    if (b.expectedAt !== undefined) set.expected_at = b.expectedAt;
    if (b.soldPrice !== undefined) set.sold_price = b.soldPrice;
    if (b.soldAt !== undefined) set.sold_at = b.soldAt;
    // v1.8 (like v1.7 parts): leaving "Hàng đang về" drops the stale arrival date unless one is sent explicitly.
    if (b.status !== undefined && b.status !== 'incoming' && b.expectedAt === undefined) set.expected_at = null;
    if (b.style !== undefined) set.style = b.style;
    // Switching to another catalog model without an explicit style → take the new model's style.
    else if (modelStyle && b.modelId !== current.model_id) set.style = modelStyle;
    const cols = Object.keys(set);
    if (cols.length) {
      await sql`UPDATE bikes SET ${sql(set, cols)}, updated_at = now() WHERE id = ${id} AND owner_id = ${req.userId}`;
    }
    return toBike((await getBike(sql, req.userId, id))!);
  });

  app.delete('/bikes/:id', async (req, reply) => {
    const id = idParam(req.params);
    const res = await sql`DELETE FROM bikes WHERE id = ${id} AND owner_id = ${req.userId}`;
    if (res.count === 0) throw notFound('Không tìm thấy xe');
    return reply.status(204).send();
  });
};
