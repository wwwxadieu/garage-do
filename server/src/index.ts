import { loadConfig } from './config.js';
import { createSql, migrate } from './db.js';
import { buildApp } from './app.js';
import { CatalogService } from './catalog/service.js';
import { backfillPartLegal } from './legal/backfill.js';

async function main() {
  const config = loadConfig(); // throws (→ exit 1) on bad production config
  const sql = createSql(config.databaseUrl);
  let ready = false;

  // Temporary logger until Fastify's is up.
  const log = {
    info: (m: string) => (app ? app.log.info(m) : console.log(m)),
    warn: (m: string) => (app ? app.log.warn(m) : console.warn(m)),
  };
  const catalog = new CatalogService(sql, log, { live: config.catalogFetch });
  const app = await buildApp({ sql, config, catalog, isReady: () => ready });

  await app.listen({ port: config.port, host: config.host });

  // Migrate + seed in the background with retries, so a slow/unavailable DB never crashes the process.
  (async () => {
    let attempt = 0;
    for (;;) {
      attempt++;
      try {
        await migrate(sql, (m) => app.log.info(m));
        const n = await backfillPartLegal(sql);
        if (n) app.log.info(`[legal] back-filled legal hints for ${n} parts`);
        ready = true;
        app.log.info('database ready');
        break;
      } catch (e) {
        const wait = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
        app.log.error({ err: e }, `database not ready (attempt ${attempt}); retrying in ${wait}ms`);
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    try {
      await catalog.start();
    } catch (e) {
      app.log.error({ err: e }, 'catalog start failed');
    }
  })();

  const shutdown = async (signal: string) => {
    app.log.info(`${signal} received, shutting down`);
    catalog.stop();
    await app.close().catch(() => {});
    await sql.end({ timeout: 5 }).catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((e) => {
  console.error('[fatal]', e instanceof Error ? e.message : e);
  process.exit(1);
});
