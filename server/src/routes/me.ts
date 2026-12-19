import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import { unauthorized } from '../errors.js';
import { parse, trimmed } from '../validate.js';
import { toUser, type UserRow } from './serializers.js';

const PatchMe = z.object({ displayName: trimmed(1, 40).optional() });

export const meRoutes: FastifyPluginAsync<{ sql: Sql }> = async (app, { sql }) => {
  app.get('/me', async (req) => {
    const [row] = await sql<UserRow[]>`SELECT id, email, display_name, created_at FROM users WHERE id = ${req.userId}`;
    if (!row) throw unauthorized();
    return toUser(row);
  });

  app.patch('/me', async (req) => {
    const body = parse(PatchMe, req.body);
    const [row] = body.displayName
      ? await sql<UserRow[]>`
          UPDATE users SET display_name = ${body.displayName}, updated_at = now()
          WHERE id = ${req.userId} RETURNING id, email, display_name, created_at`
      : await sql<UserRow[]>`SELECT id, email, display_name, created_at FROM users WHERE id = ${req.userId}`;
    if (!row) throw unauthorized();
    return toUser(row);
  });

  app.get('/me/stats', async (req) => {
    const [r] = await sql<{ bikes: number; notes: number; spent: number }[]>`
      SELECT
        (SELECT count(*) FROM bikes WHERE owner_id = ${req.userId}) AS bikes,
        (SELECT count(*) FROM notes WHERE owner_id = ${req.userId}) AS notes,
        (SELECT coalesce(sum(price * quantity + labor_cost), 0)::int8 FROM parts
          WHERE owner_id = ${req.userId} AND status IN ('bought', 'installed')) AS spent`;
    return { bikes: Number(r.bikes), notes: Number(r.notes), spent: Number(r.spent) };
  });

  app.get('/me/shops', async (req) => {
    const rows = await sql<{ shop: string }[]>`
      SELECT shop FROM parts
      WHERE owner_id = ${req.userId} AND shop IS NOT NULL AND shop <> ''
      GROUP BY shop
      ORDER BY max(updated_at) DESC
      LIMIT 20`;
    return rows.map((r) => r.shop);
  });
};
