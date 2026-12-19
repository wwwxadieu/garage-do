import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import { notFound } from '../errors.js';
import { idParam, parse, trimmed } from '../validate.js';
import {
  toNoteSummary,
  toPart,
  toPhoto,
  type NoteSummaryRow,
  type PartRow,
  type PhotoRow,
} from './serializers.js';

const NoteCreate = z.object({ title: trimmed(1, 120), body: z.string().max(20000).optional() });
const NotePatch = z.object({
  title: trimmed(1, 120).optional(),
  body: z.string().max(20000).optional(),
  // Extension (see API.md "Changes by backend"): manual status override.
  status: z.enum(['planning', 'in_progress', 'done']).optional(),
  statusAuto: z.boolean().optional(),
});

/** Note rows with part aggregates. `where` is an extra SQL fragment (always combined with owner scope). */
export async function noteSummaries(sql: Sql, ownerId: string, where: ReturnType<Sql>): Promise<NoteSummaryRow[]> {
  return sql<NoteSummaryRow[]>`
    SELECT n.id, n.bike_id, n.title, n.body, n.status, n.status_auto, n.updated_at,
           a.part_count, a.installed_count, a.bought_count, a.planned_count,
           a.total, a.spent, a.installed_total, a.bought_total, a.planned_total
    FROM notes n
    CROSS JOIN LATERAL (
      SELECT count(*) AS part_count,
             count(*) FILTER (WHERE p.status = 'installed') AS installed_count,
             count(*) FILTER (WHERE p.status = 'bought') AS bought_count,
             count(*) FILTER (WHERE p.status = 'planned') AS planned_count,
             coalesce(sum(p.price * p.quantity), 0)::int8 AS total,
             coalesce(sum(p.price * p.quantity) FILTER (WHERE p.status IN ('bought', 'installed')), 0)::int8 AS spent,
             coalesce(sum(p.price * p.quantity) FILTER (WHERE p.status = 'installed'), 0)::int8 AS installed_total,
             coalesce(sum(p.price * p.quantity) FILTER (WHERE p.status = 'bought'), 0)::int8 AS bought_total,
             coalesce(sum(p.price * p.quantity) FILTER (WHERE p.status = 'planned'), 0)::int8 AS planned_total
      FROM parts p WHERE p.note_id = n.id
    ) a
    WHERE n.owner_id = ${ownerId} AND ${where}
    ORDER BY n.updated_at DESC`;
}

export async function loadNote(sql: Sql, ownerId: string, id: string) {
  const [row] = await noteSummaries(sql, ownerId, sql`n.id = ${id}`);
  if (!row) throw notFound('Không tìm thấy ghi chú');
  const [bike] = await sql<{ brand_name: string; model_name: string; nickname: string | null }[]>`
    SELECT brand_name, model_name, nickname FROM bikes WHERE id = ${row.bike_id} AND owner_id = ${ownerId}`;
  const parts = await sql<PartRow[]>`
    SELECT * FROM parts WHERE note_id = ${id} AND owner_id = ${ownerId} ORDER BY position ASC, created_at ASC`;
  const photos = await sql<PhotoRow[]>`
    SELECT id, note_id, part_id, kind, width, height, created_at FROM photos
    WHERE note_id = ${id} AND owner_id = ${ownerId} ORDER BY created_at ASC`;
  return {
    ...toNoteSummary(row),
    body: row.body,
    bikeName: bike ? `${bike.brand_name} ${bike.model_name}` : '',
    parts: parts.map(toPart),
    photos: photos.map(toPhoto),
    installedTotal: Number(row.installed_total),
    boughtTotal: Number(row.bought_total),
    plannedTotal: Number(row.planned_total),
  };
}

export async function touchNote(sql: Sql, ownerId: string, noteId: string) {
  await sql`UPDATE notes SET updated_at = now() WHERE id = ${noteId} AND owner_id = ${ownerId}`;
}

export const noteRoutes: FastifyPluginAsync<{ sql: Sql }> = async (app, { sql }) => {
  app.get('/bikes/:id/notes', async (req) => {
    const bikeId = idParam(req.params);
    const [bike] = await sql`SELECT 1 FROM bikes WHERE id = ${bikeId} AND owner_id = ${req.userId}`;
    if (!bike) throw notFound('Không tìm thấy xe');
    const rows = await noteSummaries(sql, req.userId, sql`n.bike_id = ${bikeId}`);
    return rows.map(toNoteSummary);
  });

  app.post('/bikes/:id/notes', async (req, reply) => {
    const bikeId = idParam(req.params);
    const body = parse(NoteCreate, req.body);
    const [bike] = await sql`SELECT 1 FROM bikes WHERE id = ${bikeId} AND owner_id = ${req.userId}`;
    if (!bike) throw notFound('Không tìm thấy xe');
    const [n] = await sql<{ id: string }[]>`
      INSERT INTO notes (owner_id, bike_id, title, body)
      VALUES (${req.userId}, ${bikeId}, ${body.title}, ${body.body ?? ''})
      RETURNING id`;
    await sql`UPDATE bikes SET updated_at = now() WHERE id = ${bikeId}`;
    return reply.status(201).send(await loadNote(sql, req.userId, n.id));
  });

  app.get('/notes/:id', async (req) => loadNote(sql, req.userId, idParam(req.params)));

  app.patch('/notes/:id', async (req) => {
    const id = idParam(req.params);
    const body = parse(NotePatch, req.body);
    const set: Record<string, unknown> = {};
    if (body.title !== undefined) set.title = body.title;
    if (body.body !== undefined) set.body = body.body;
    if (body.status !== undefined) {
      set.status = body.status;
      set.status_auto = false;
    }
    if (body.statusAuto !== undefined && body.status === undefined) set.status_auto = body.statusAuto;
    const cols = Object.keys(set);
    const res = cols.length
      ? await sql`UPDATE notes SET ${sql(set, cols)}, updated_at = now() WHERE id = ${id} AND owner_id = ${req.userId}`
      : await sql`UPDATE notes SET updated_at = updated_at WHERE id = ${id} AND owner_id = ${req.userId}`;
    if (res.count === 0) throw notFound('Không tìm thấy ghi chú');
    return loadNote(sql, req.userId, id);
  });

  app.delete('/notes/:id', async (req, reply) => {
    const id = idParam(req.params);
    const res = await sql`DELETE FROM notes WHERE id = ${id} AND owner_id = ${req.userId}`;
    if (res.count === 0) throw notFound('Không tìm thấy ghi chú');
    return reply.status(204).send();
  });

  app.post('/notes/:id/duplicate', async (req, reply) => {
    const id = idParam(req.params);
    const newId = await sql.begin(async (tx) => {
      const [src] = await tx<{ bike_id: string; title: string; body: string }[]>`
        SELECT bike_id, title, body FROM notes WHERE id = ${id} AND owner_id = ${req.userId}`;
      if (!src) throw notFound('Không tìm thấy ghi chú');
      const title = `${src.title} (bản sao)`.slice(0, 120);
      const [n] = await tx<{ id: string }[]>`
        INSERT INTO notes (owner_id, bike_id, title, body)
        VALUES (${req.userId}, ${src.bike_id}, ${title}, ${src.body})
        RETURNING id`;
      await tx`
        INSERT INTO parts (owner_id, note_id, name, category, price, quantity, shop, link, status, note, position)
        SELECT owner_id, ${n.id}, name, category, price, quantity, shop, link, 'planned', note, position
        FROM parts WHERE note_id = ${id} AND owner_id = ${req.userId}`;
      return n.id;
    });
    return reply.status(201).send(await loadNote(sql, req.userId, newId));
  });
};
