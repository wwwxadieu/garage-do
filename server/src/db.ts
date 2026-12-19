import postgres from 'postgres';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sslFor } from './config.js';

export type Sql = postgres.Sql<{ bigint: number; date: string }>;

export function createSql(databaseUrl: string): Sql {
  return postgres(databaseUrl, {
    ssl: sslFor(databaseUrl),
    max: 10,
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => {},
    types: {
      // int8 (counts, sums, money) → JS number. VND totals stay far below 2^53.
      bigint: {
        to: 20,
        from: [20],
        serialize: (x: number) => String(x),
        parse: (x: string) => Number(x),
      },
      // date (parts.warranty_until) stays a plain 'YYYY-MM-DD' string — no timezone shifts.
      date: {
        to: 1082,
        from: [1082],
        serialize: (x: string) => x,
        parse: (x: string) => x,
      },
    },
  }) as unknown as Sql;
}

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export async function migrate(sql: Sql, log: (msg: string) => void = () => {}): Promise<void> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  await sql.begin(async (tx) => {
    // Serialize concurrent boots (e.g. overlapping deploys).
    await tx`SELECT pg_advisory_xact_lock(84211507)`;
    await tx`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`;
    const done = new Set((await tx<{ name: string }[]>`SELECT name FROM schema_migrations`).map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      const text = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      await tx.unsafe(text);
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
      log(`applied migration ${file}`);
    }
  });
}
