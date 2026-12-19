import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import type { CatalogService } from '../catalog/service.js';
import { IMAGE_RECHECK_DAYS } from '../catalog/image-queue.js';
import { STYLES, STYLE_LABELS, type Style } from '../catalog/style.js';
import { escapeLike, fold } from '../text.js';
import { ApiError } from '../errors.js';
import { ThumbError, imageApiPath, parseWidth } from '../catalog/thumbs.js';
import { isUuid, parse, styleEnum } from '../validate.js';

const ModelsQuery = z.object({
  brandId: z.string().optional(),
  q: z.string().max(100).optional(),
  style: styleEnum.optional(),
});

interface ModelRow {
  id: string;
  brand_id: string;
  brand_name: string;
  name: string;
  type: string | null;
  years: string | null;
  cc: number | null;
  style: string;
  image_url: string | null;
  image_credit: string | null;
  image_source_url: string | null;
  image_kind: string | null;
  image_due: boolean;
  uploaded_by_me: boolean | null;
}

/** Model columns for DTOs; `userId` decides imageUploadedByMe. Use with `FROM catalog_models m JOIN catalog_brands b`. */
export const modelColumns = (sql: Sql, userId: string) => sql`
  m.id, m.brand_id, b.name AS brand_name, m.name, m.type, m.years, m.cc, m.style,
  m.image_url, m.image_credit, m.image_source_url, m.image_kind,
  (m.image_checked_at IS NULL
   OR (m.image_url IS NULL AND m.image_checked_at < now() - make_interval(days => ${IMAGE_RECHECK_DAYS}))) AS image_due,
  (m.image_kind = 'user' AND EXISTS (
     SELECT 1 FROM model_user_images u WHERE u.model_id = m.id AND u.user_id = ${userId})) AS uploaded_by_me`;

/** API.md model DTO. v1.6: member photos have imageUrl null (no external original) — use imageApiUrl. */
export const toModel = (r: ModelRow) => ({
  id: r.id,
  brandId: r.brand_id,
  brandName: r.brand_name,
  name: r.name,
  type: r.type,
  years: r.years,
  cc: r.cc,
  style: r.style,
  imageUrl: r.image_kind === 'user' ? null : r.image_url,
  imageCredit: r.image_credit,
  imageSourceUrl: r.image_source_url,
  imageKind: r.image_kind,
  imageApiUrl: imageApiPath(r.id, r.image_url),
  imageUploadedByMe: Boolean(r.uploaded_by_me),
});

export async function getModel(sql: Sql, id: string, userId: string) {
  const [r] = await sql<ModelRow[]>`
    SELECT ${modelColumns(sql, userId)}
    FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id WHERE m.id = ${id}`;
  return r ? toModel(r) : null;
}

export const catalogRoutes: FastifyPluginAsync<{ sql: Sql; catalog: CatalogService }> = async (app, { sql, catalog }) => {
  app.get('/catalog/status', async () => catalog.status());

  app.get('/catalog/brands', async () => {
    return sql<{ id: string; name: string }[]>`
      SELECT id, name FROM catalog_brands ORDER BY rank ASC, lower(name) ASC`;
  });

  app.get('/catalog/styles', async () => {
    const rows = await sql<{ style: string; count: number }[]>`
      SELECT style, count(*) AS count FROM catalog_models GROUP BY style`;
    const counts = new Map(rows.map((r) => [r.style, Number(r.count)]));
    return STYLES.map((key: Style) => ({ key, label: STYLE_LABELS[key], count: counts.get(key) ?? 0 })).filter(
      (s) => s.key !== 'other' || s.count > 0,
    );
  });

  app.get('/catalog/models', async (req) => {
    const query = parse(ModelsQuery, req.query);
    const brandId = query.brandId?.trim() || null;
    if (brandId && !isUuid(brandId)) return []; // unknown brand → empty list
    const q = query.q ? fold(query.q) : '';
    const like = q ? `%${escapeLike(q)}%` : null;
    const style = query.style ?? null;
    const rows = await sql<ModelRow[]>`
      SELECT ${modelColumns(sql, req.userId)}
      FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE (${brandId}::uuid IS NULL OR m.brand_id = ${brandId}::uuid)
        AND (${like}::text IS NULL OR m.search LIKE ${like}::text)
        AND (${style}::text IS NULL OR m.style = ${style}::text)
      ORDER BY b.rank ASC, m.rank ASC, lower(m.name) ASC
      LIMIT 100`;
    // Lazy image lookup for models nobody checked yet — queued, never awaited.
    const due = rows.filter((r) => r.image_due).map((r) => r.id);
    if (due.length) catalog.images.enqueue(due, { priority: true });
    return rows.map(toModel);
  });

  app.post('/catalog/refresh', async () => {
    const { status } = await catalog.manualRefresh();
    return status;
  });
};

/** How long a request waits for a resize before answering 502 (the job keeps running and is cached). */
const THUMB_WAIT_MS = 20_000;

/**
 * v1.5 — GET /catalog/models/:id/image?w=320|640|960[&v=…]  (public: <img> cannot send a token).
 * Serves a WebP made from the model's own stored image; there is no URL parameter.
 */
export const catalogImageRoutes: FastifyPluginAsync<{ catalog: CatalogService }> = async (app, { catalog }) => {
  app.get<{ Params: { id: string }; Querystring: { w?: string; v?: string } }>(
    '/catalog/models/:id/image',
    { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const width = parseWidth(req.query.w);
      if (!width) throw new ApiError(400, 'validation', 'Chiều rộng ảnh chỉ được là 320, 640 hoặc 960');
      if (!isUuid(req.params.id)) throw new ApiError(404, 'not_found', 'Không tìm thấy mẫu xe');
      let thumb;
      try {
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, rej) => {
          timer = setTimeout(() => rej(new ThumbError(502, 'image_unavailable', 'Ảnh đang được chuẩn bị, thử lại sau')), THUMB_WAIT_MS);
          timer.unref();
        });
        thumb = await Promise.race([catalog.thumbs.get(req.params.id, width), timeout]).finally(() => clearTimeout(timer));
      } catch (e) {
        if (e instanceof ThumbError) {
          if (e.status === 502) reply.header('Cache-Control', 'no-store').header('Retry-After', '600');
          if (e.status === 503) reply.header('Cache-Control', 'no-store').header('Retry-After', '30');
          throw new ApiError(e.status, e.code as 'not_found' | 'image_unavailable' | 'unavailable', e.message);
        }
        throw e;
      }
      reply
        .header('Content-Type', 'image/webp')
        .header('ETag', thumb.etag)
        // Immutable only for the URL of the current image version; stale/missing `v=` → short cache.
        .header('Cache-Control', req.query.v === thumb.version ? 'public, max-age=2592000, immutable' : 'public, max-age=300')
        .header('Cross-Origin-Resource-Policy', 'cross-origin')
        .header('X-Content-Type-Options', 'nosniff');
      if (req.headers['if-none-match'] === thumb.etag) return reply.status(304).send();
      return reply.send(thumb.bytes);
    },
  );
};
