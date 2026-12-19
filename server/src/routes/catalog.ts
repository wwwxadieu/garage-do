import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import type { CatalogService } from '../catalog/service.js';
import { IMAGE_RECHECK_DAYS } from '../catalog/image-queue.js';
import { STYLES, STYLE_LABELS, type Style } from '../catalog/style.js';
import { escapeLike, fold } from '../text.js';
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
  image_due: boolean;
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
      SELECT m.id, m.brand_id, b.name AS brand_name, m.name, m.type, m.years, m.cc, m.style,
             m.image_url, m.image_credit, m.image_source_url,
             (m.image_checked_at IS NULL
              OR (m.image_url IS NULL AND m.image_checked_at < now() - make_interval(days => ${IMAGE_RECHECK_DAYS}))) AS image_due
      FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE (${brandId}::uuid IS NULL OR m.brand_id = ${brandId}::uuid)
        AND (${like}::text IS NULL OR m.search LIKE ${like}::text)
        AND (${style}::text IS NULL OR m.style = ${style}::text)
      ORDER BY b.rank ASC, m.rank ASC, lower(m.name) ASC
      LIMIT 100`;
    // Lazy image lookup for models nobody checked yet — queued, never awaited.
    const due = rows.filter((r) => r.image_due).map((r) => r.id);
    if (due.length) catalog.images.enqueue(due, { priority: true });
    return rows.map((r) => ({
      id: r.id,
      brandId: r.brand_id,
      brandName: r.brand_name,
      name: r.name,
      type: r.type,
      years: r.years,
      cc: r.cc,
      style: r.style,
      imageUrl: r.image_url,
      imageCredit: r.image_credit,
      imageSourceUrl: r.image_source_url,
    }));
  });

  app.post('/catalog/refresh', async () => {
    const { status } = await catalog.manualRefresh();
    return status;
  });
};
