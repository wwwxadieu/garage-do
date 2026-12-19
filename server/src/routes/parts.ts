import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import { badRequest, notFound } from '../errors.js';
import { CATEGORIES, PART_STATUSES, parseQuickAdd } from '../quickadd/parse.js';
import { idParam, optText, parse, trimmed } from '../validate.js';
import { toPart, type PartRow } from './serializers.js';
import { touchNote } from './notes.js';

const MAX_PRICE = 100_000_000_000; // 100 tỷ VND — sanity cap
const link = z
  .string()
  .trim()
  .max(2000)
  .nullish()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

const PartCreate = z.object({
  name: trimmed(1, 200),
  category: z.enum(CATEGORIES).default('other'),
  price: z.number().int().min(0).max(MAX_PRICE).default(0),
  quantity: z.number().int().min(1).max(9999).default(1),
  shop: optText(120),
  link,
  status: z.enum(PART_STATUSES).default('planned'),
  note: optText(2000),
});
const PartPatch = z.object({
  name: trimmed(1, 200).optional(),
  category: z.enum(CATEGORIES).optional(),
  price: z.number().int().min(0).max(MAX_PRICE).optional(),
  quantity: z.number().int().min(1).max(9999).optional(),
  shop: optText(120),
  link,
  status: z.enum(PART_STATUSES).optional(),
  note: optText(2000),
  position: z.number().int().min(0).max(1_000_000).optional(),
});
const QuickAdd = z.object({ text: z.string().trim().min(1).max(500) });

async function assertNote(sql: Sql, ownerId: string, noteId: string) {
  const [n] = await sql`SELECT 1 FROM notes WHERE id = ${noteId} AND owner_id = ${ownerId}`;
  if (!n) throw notFound('Không tìm thấy ghi chú');
}

async function insertPart(
  sql: Sql,
  ownerId: string,
  noteId: string,
  p: { name: string; category: string; price: number; quantity: number; shop?: string | null; link?: string | null; status: string; note?: string | null },
): Promise<PartRow> {
  const [row] = await sql<PartRow[]>`
    INSERT INTO parts (owner_id, note_id, name, category, price, quantity, shop, link, status, note, position)
    VALUES (${ownerId}, ${noteId}, ${p.name}, ${p.category}, ${p.price}, ${p.quantity}, ${p.shop ?? null},
            ${p.link ?? null}, ${p.status}, ${p.note ?? null},
            (SELECT coalesce(max(position) + 1, 0) FROM parts WHERE note_id = ${noteId}))
    RETURNING *`;
  await touchNote(sql, ownerId, noteId);
  return row;
}

export const partRoutes: FastifyPluginAsync<{ sql: Sql }> = async (app, { sql }) => {
  app.post('/notes/:id/parts', async (req, reply) => {
    const noteId = idParam(req.params);
    const body = parse(PartCreate, req.body);
    await assertNote(sql, req.userId, noteId);
    return reply.status(201).send(toPart(await insertPart(sql, req.userId, noteId, body)));
  });

  app.post('/notes/:id/quick-add', async (req, reply) => {
    const noteId = idParam(req.params);
    const { text } = parse(QuickAdd, req.body);
    await assertNote(sql, req.userId, noteId);
    const parsed = parseQuickAdd(text);
    if (!parsed.name) throw badRequest('Không đọc được tên món đồ, hãy ghi tên trước giá');
    if (parsed.price > MAX_PRICE) throw badRequest('Giá không hợp lệ');
    return reply.status(201).send(toPart(await insertPart(sql, req.userId, noteId, parsed)));
  });

  app.patch('/parts/:id', async (req) => {
    const id = idParam(req.params);
    const body = parse(PartPatch, req.body);
    const set: Record<string, unknown> = {};
    for (const k of ['name', 'category', 'price', 'quantity', 'shop', 'link', 'status', 'note', 'position'] as const) {
      if (body[k] !== undefined) set[k] = body[k];
    }
    const cols = Object.keys(set);
    const [row] = cols.length
      ? await sql<PartRow[]>`
          UPDATE parts SET ${sql(set, cols)}, updated_at = now()
          WHERE id = ${id} AND owner_id = ${req.userId} RETURNING *`
      : await sql<PartRow[]>`SELECT * FROM parts WHERE id = ${id} AND owner_id = ${req.userId}`;
    if (!row) throw notFound('Không tìm thấy món đồ');
    await touchNote(sql, req.userId, row.note_id);
    return toPart(row);
  });

  app.delete('/parts/:id', async (req, reply) => {
    const id = idParam(req.params);
    const [row] = await sql<{ note_id: string }[]>`
      DELETE FROM parts WHERE id = ${id} AND owner_id = ${req.userId} RETURNING note_id`;
    if (!row) throw notFound('Không tìm thấy món đồ');
    await touchNote(sql, req.userId, row.note_id);
    return reply.status(204).send();
  });
};
