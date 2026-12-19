import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import { badRequest, notFound } from '../errors.js';
import { idParam, optText, parse, trimmed, uuid } from '../validate.js';
import { toBike, type BikeRow } from './serializers.js';

const year = z.number().int().min(1950).max(2100);
const BikeCreate = z.object({
  brandName: trimmed(1, 60),
  modelName: trimmed(1, 80),
  modelId: uuid.nullish(),
  year: year.nullish(),
  color: optText(40),
  nickname: optText(40),
});
const BikePatch = z.object({
  brandName: trimmed(1, 60).optional(),
  modelName: trimmed(1, 80).optional(),
  modelId: uuid.nullish(),
  year: year.nullish(),
  color: optText(40),
  nickname: optText(40),
});

export async function getBike(sql: Sql, ownerId: string, id: string): Promise<BikeRow | undefined> {
  const [row] = await sql<BikeRow[]>`
    SELECT b.*, (SELECT count(*) FROM notes n WHERE n.bike_id = b.id) AS note_count
    FROM bikes b WHERE b.id = ${id} AND b.owner_id = ${ownerId}`;
  return row;
}

async function assertModel(sql: Sql, modelId: string | null | undefined) {
  if (!modelId) return;
  const [m] = await sql`SELECT 1 FROM catalog_models WHERE id = ${modelId}`;
  if (!m) throw badRequest('Mẫu xe không tồn tại trong danh mục');
}

export const bikeRoutes: FastifyPluginAsync<{ sql: Sql }> = async (app, { sql }) => {
  app.get('/bikes', async (req) => {
    const rows = await sql<BikeRow[]>`
      SELECT b.*, (SELECT count(*) FROM notes n WHERE n.bike_id = b.id) AS note_count
      FROM bikes b WHERE b.owner_id = ${req.userId}
      ORDER BY b.created_at DESC`;
    return rows.map(toBike);
  });

  app.post('/bikes', async (req, reply) => {
    const b = parse(BikeCreate, req.body);
    await assertModel(sql, b.modelId);
    const [row] = await sql<BikeRow[]>`
      INSERT INTO bikes (owner_id, brand_name, model_name, model_id, year, color, nickname)
      VALUES (${req.userId}, ${b.brandName}, ${b.modelName}, ${b.modelId ?? null}, ${b.year ?? null},
              ${b.color ?? null}, ${b.nickname ?? null})
      RETURNING *, 0::int8 AS note_count`;
    return reply.status(201).send(toBike(row));
  });

  app.patch('/bikes/:id', async (req) => {
    const id = idParam(req.params);
    const b = parse(BikePatch, req.body);
    if (!(await getBike(sql, req.userId, id))) throw notFound('Không tìm thấy xe');
    await assertModel(sql, b.modelId);
    const set: Record<string, unknown> = {};
    if (b.brandName !== undefined) set.brand_name = b.brandName;
    if (b.modelName !== undefined) set.model_name = b.modelName;
    if (b.modelId !== undefined) set.model_id = b.modelId;
    if (b.year !== undefined) set.year = b.year;
    if (b.color !== undefined) set.color = b.color;
    if (b.nickname !== undefined) set.nickname = b.nickname;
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
