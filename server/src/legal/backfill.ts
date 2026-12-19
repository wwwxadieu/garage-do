import type { Sql } from '../db.js';
import { suggestLegal } from './rules.js';

/**
 * One-time (per database) v1.2 back-fill: parts that existed before migration 003 get the server's
 * legal suggestion (legalAuto=true). Guarded by catalog_meta key 'part_legal_backfill'.
 * Parts created after the migration are left alone (they were suggested on create).
 */
export async function backfillPartLegal(sql: Sql): Promise<number> {
  return sql.begin(async (tx) => {
    const [first] = await tx`
      INSERT INTO catalog_meta (key, value) VALUES ('part_legal_backfill', 'v1.2')
      ON CONFLICT (key) DO NOTHING RETURNING key`;
    if (!first) return 0;
    const rows = await tx<{ id: string; name: string; category: string }[]>`
      SELECT id, name, category FROM parts
      WHERE legal_auto = false AND legal_rule_key IS NULL AND legal_risk = 'none'
        AND created_at <= COALESCE(
          (SELECT applied_at FROM schema_migrations WHERE name = '003_part_fields.sql'), now())`;
    const changes: [string, string, string | null][] = [];
    for (const r of rows) {
      const s = suggestLegal(r.name, r.category);
      changes.push([r.id, s.legalRisk, s.legalRuleKey]);
    }
    for (let k = 0; k < changes.length; k += 500) {
      await tx`
        UPDATE parts p SET legal_risk = v.risk, legal_rule_key = v.rule_key, legal_auto = true
        FROM (VALUES ${tx(changes.slice(k, k + 500))}) AS v(id, risk, rule_key)
        WHERE p.id = v.id::uuid`;
    }
    return changes.length;
  });
}
