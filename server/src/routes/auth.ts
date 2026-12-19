import type { FastifyPluginAsync } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { Sql } from '../db.js';
import { ApiError } from '../errors.js';
import { parse, trimmed } from '../validate.js';
import { toUser, type UserRow } from './serializers.js';

const email = z.string().trim().toLowerCase().email().max(254);
const RegisterBody = z.object({
  email,
  password: z.string().min(8).max(200),
  displayName: trimmed(1, 40),
});
const LoginBody = z.object({ email, password: z.string().min(1).max(200) });

const authLimit = { rateLimit: { max: 10, timeWindow: '1 minute' } };

// Dummy hash so unknown emails take as long as wrong passwords.
const DUMMY_HASH = bcrypt.hashSync('garage-do-dummy-password', 10);

export const authRoutes: FastifyPluginAsync<{ sql: Sql }> = async (app, { sql }) => {
  app.post('/auth/register', { config: authLimit }, async (req, reply) => {
    const body = parse(RegisterBody, req.body);
    const hash = await bcrypt.hash(body.password, 10);
    let row: UserRow;
    try {
      [row] = await sql<UserRow[]>`
        INSERT INTO users (email, password_hash, display_name)
        VALUES (${body.email}, ${hash}, ${body.displayName})
        RETURNING id, email, display_name, created_at`;
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        throw new ApiError(409, 'conflict', 'Email này đã được đăng ký');
      }
      throw e;
    }
    const token = app.jwt.sign({ sub: row.id });
    return reply.status(201).send({ token, user: toUser(row) });
  });

  app.post('/auth/login', { config: authLimit }, async (req) => {
    const body = parse(LoginBody, req.body);
    const [row] = await sql<(UserRow & { password_hash: string })[]>`
      SELECT id, email, display_name, created_at, password_hash FROM users WHERE email = ${body.email}`;
    const ok = await bcrypt.compare(body.password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !ok) throw new ApiError(401, 'unauthorized', 'Email hoặc mật khẩu không đúng');
    const token = app.jwt.sign({ sub: row.id });
    return { token, user: toUser(row) };
  });
};
