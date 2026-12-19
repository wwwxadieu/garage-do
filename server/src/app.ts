import Fastify, { type FastifyInstance, type FastifyError } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { Sql } from './db.js';
import type { Config } from './config.js';
import { VERSION } from './config.js';
import { ApiError, errorBody, unauthorized } from './errors.js';
import type { CatalogService } from './catalog/service.js';
import { authRoutes } from './routes/auth.js';
import { meRoutes } from './routes/me.js';
import { catalogImageRoutes, catalogRoutes } from './routes/catalog.js';
import { bikeRoutes } from './routes/bikes.js';
import { noteRoutes } from './routes/notes.js';
import { partRoutes } from './routes/parts.js';
import { photoRoutes, MAX_PHOTO_BYTES } from './routes/photos.js';
import { legalRoutes } from './routes/legal.js';
import { modelImageRoutes } from './routes/model-images.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}
declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string };
  }
}

export interface AppDeps {
  sql: Sql;
  config: Config;
  catalog: CatalogService;
  /** false until migrations ran; API routes answer 503 meanwhile. */
  isReady: () => boolean;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { sql, config } = deps;
  const app = Fastify({
    logger: { level: config.logLevel, redact: ['req.headers.authorization'] },
    trustProxy: true, // Railway edge proxy → real client IP for rate limiting
    bodyLimit: 1024 * 1024,
  });

  await app.register(cors, { origin: true, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'] });
  await app.register(jwt, { secret: config.jwtSecret, sign: { expiresIn: '90d' } });
  await app.register(multipart, { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 10, fieldSize: 1024 } });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => new ApiError(429, 'rate_limited', 'Bạn thao tác quá nhanh, thử lại sau ít phút'),
  });

  app.setErrorHandler((err: FastifyError | ApiError, req, reply) => {
    if (err instanceof ApiError) {
      return reply.status(err.status).send(errorBody(err.code, err.message));
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status === 413 || (err as FastifyError).code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.status(413).send(errorBody('too_large', 'Ảnh quá lớn (tối đa 5 MB)'));
    }
    if (status === 429) {
      return reply.status(429).send(errorBody('rate_limited', 'Bạn thao tác quá nhanh, thử lại sau ít phút'));
    }
    if (status === 401) {
      return reply.status(401).send(errorBody('unauthorized', 'Bạn cần đăng nhập lại'));
    }
    if ((err as FastifyError).validation || (status >= 400 && status < 500)) {
      return reply.status(status === 404 ? 404 : 400).send(
        status === 404 ? errorBody('not_found', 'Không tìm thấy') : errorBody('validation', 'Dữ liệu không hợp lệ'),
      );
    }
    req.log.error({ err }, 'unhandled error');
    if (!deps.isReady()) {
      return reply.status(503).send(errorBody('unavailable', 'Máy chủ đang khởi động, thử lại sau'));
    }
    return reply.status(500).send(errorBody('internal', 'Có lỗi xảy ra, thử lại sau'));
  });

  app.setNotFoundHandler((_req, reply) => {
    reply.status(404).send(errorBody('not_found', 'Không tìm thấy'));
  });

  // ---------- public ----------
  app.get('/health', async (_req, reply) => {
    let dbOk = false;
    if (deps.isReady()) {
      try {
        await Promise.race([
          sql`SELECT 1`,
          new Promise((_, rej) => setTimeout(() => rej(new Error('db timeout')), 2000).unref()),
        ]);
        dbOk = true;
      } catch {
        dbOk = false;
      }
    }
    return reply.status(dbOk ? 200 : 503).send({ ok: dbOk, version: VERSION });
  });

  await app.register(async (pub) => {
    pub.addHook('onRequest', async () => {
      if (!deps.isReady()) throw new ApiError(503, 'unavailable', 'Máy chủ đang khởi động, thử lại sau');
    });
    await pub.register(authRoutes, { sql });
    // v1.5: catalog images are public (loaded by <img>, which cannot send the token); rate-limited.
    await pub.register(catalogImageRoutes, { catalog: deps.catalog });
  });

  // ---------- authenticated ----------
  await app.register(async (priv) => {
    priv.addHook('onRequest', async (req) => {
      if (!deps.isReady()) throw new ApiError(503, 'unavailable', 'Máy chủ đang khởi động, thử lại sau');
      let sub: string;
      try {
        sub = (await req.jwtVerify<{ sub: string }>()).sub;
      } catch {
        throw unauthorized();
      }
      const [u] = await sql<{ id: string }[]>`SELECT id FROM users WHERE id = ${sub}::uuid`.catch(() => []);
      if (!u) throw unauthorized();
      req.userId = u.id;
    });
    await priv.register(meRoutes, { sql });
    await priv.register(catalogRoutes, { sql, catalog: deps.catalog });
    await priv.register(bikeRoutes, { sql });
    await priv.register(noteRoutes, { sql });
    await priv.register(partRoutes, { sql });
    await priv.register(photoRoutes, { sql });
    await priv.register(legalRoutes);
    await priv.register(modelImageRoutes, { sql, catalog: deps.catalog });
  });

  return app;
}
