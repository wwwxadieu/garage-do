import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import type { CatalogService } from '../catalog/service.js';
import { escapeLike, fold } from '../text.js';
import { isUuid, parse } from '../validate.js';

const ModelsQuery = z.object({
  brandId: z.string().optional(),
  q: z.string().max(100).optional(),
});

export const catalogRoutes: FastifyPluginAsync<{ sql: Sql; catalog: CatalogService }> = async (app, { sql, catalog }) => {
  app.get('/catalog/status', async () => catalog.status());

  app.get('/catalog/brands', async () => {
    return sql<{ id: string; name: string }[]>`
      SELECT id, name FROM catalog_brands ORDER BY rank ASC, lower(name) ASC`;
  });

  app.get('/catalog/models', async (req) => {
    const query = parse(ModelsQuery, req.query);
    const brandId = query.brandId?.trim() || null;
    if (brandId && !isUuid(brandId)) return []; // unknown brand → empty list
    const q = query.q ? fold(query.q) : '';
    const like = q ? `%${escapeLike(q)}%` : null;
    const rows = await sql<
      { id: string; brand_id: string; brand_name: string; name: string; type: string | null; years: string | null; cc: number | null }[]
    >`
      SELECT m.id, m.brand_id, b.name AS brand_name, m.name, m.type, m.years, m.cc
      FROM catalog_models m JOIN catalog_brands b ON b.id = m.brand_id
      WHERE (${brandId}::uuid IS NULL OR m.brand_id = ${brandId}::uuid)
        AND (${like}::text IS NULL OR m.search LIKE ${like}::text)
      ORDER BY b.rank ASC, m.rank ASC, lower(m.name) ASC
      LIMIT 100`;
    return rows.map((r) => ({
      id: r.id,
      brandId: r.brand_id,
      brandName: r.brand_name,
      name: r.name,
      type: r.type,
      years: r.years,
      cc: r.cc,
    }));
  });

  app.post('/catalog/refresh', async () => {
    const { status } = await catalog.manualRefresh();
    return status;
  });
};
