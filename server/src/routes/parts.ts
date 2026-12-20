import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Sql } from '../db.js';
import { badRequest, notFound } from '../errors.js';
import { CATEGORIES, PART_STATUSES, parseQuickAdd } from '../quickadd/parse.js';
import { idParam, optText, parse, trimmed } from '../validate.js';
import { toPart, type PartRow, type PhotoRow } from './serializers.js';
import { touchNote } from './notes.js';
import { LEGAL_RISKS, isLegalRuleKey, legalRule, suggestLegal, type LegalRisk } from '../legal/rules.js';

const MAX_PRICE = 100_000_000_000; // 100 tỷ VND — sanity cap
const link = z
  .string()
  .trim()
  .max(2000)
  .nullish()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

const MAX_LABOR = 1_000_000_000; // 1 tỷ VND — fits the integer column
const STOCK_PARTS = ['kept', 'sold', 'discarded'] as const;

/** 'YYYY-MM-DD' (a real calendar date) | null | '' (→ null). */
const dateText = z
  .string()
  .trim()
  .nullish()
  .refine((v) => {
    if (!v) return true;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 1950 && +m[1] <= 2200;
  })
  .transform((v) => (v === undefined ? undefined : v ? v : null));
const stockPart = z
  .union([z.enum(STOCK_PARTS), z.literal('')])
  .nullish()
  .transform((v) => (v === undefined ? undefined : v ? v : null));
const legalRuleKey = z
  .string()
  .trim()
  .nullish()
  .refine((v) => !v || isLegalRuleKey(v))
  .transform((v) => (v === undefined ? undefined : v ? v : null));

/** v1.2 fields shared by create and patch (all optional). */
const v12 = {
  laborCost: z.number().int().min(0).max(MAX_LABOR).optional(),
  installNote: optText(2000),
  warrantyUntil: dateText,
  stockPart,
  stockNote: optText(500),
  legalRisk: z.enum(LEGAL_RISKS).optional(),
  legalRuleKey,
  // v1.7
  expectedAt: dateText,
  soldPrice: z.number().int().min(0).max(MAX_PRICE).nullish().transform((v) => (v === undefined ? undefined : v ?? null)),
  soldAt: dateText,
  stockName: optText(120),
};

export const PartCreate = z.object({
  name: trimmed(1, 200),
  category: z.enum(CATEGORIES).default('other'),
  price: z.number().int().min(0).max(MAX_PRICE).default(0),
  quantity: z.number().int().min(1).max(9999).default(1),
  shop: optText(120),
  link,
  status: z.enum(PART_STATUSES).default('planned'),
  note: optText(2000),
  ...v12,
});
export const PartPatch = z.object({
  name: trimmed(1, 200).optional(),
  category: z.enum(CATEGORIES).optional(),
  price: z.number().int().min(0).max(MAX_PRICE).optional(),
  quantity: z.number().int().min(1).max(9999).optional(),
  shop: optText(120),
  link,
  status: z.enum(PART_STATUSES).optional(),
  note: optText(2000),
  position: z.number().int().min(0).max(1_000_000).optional(),
  ...v12,
  /** Extension: `legalAuto: true` = drop the manual choice and re-suggest from name/category. */
  legalAuto: z.boolean().optional(),
});
const QuickAdd = z.object({ text: z.string().trim().min(1).max(500) });

async function assertNote(sql: Sql, ownerId: string, noteId: string) {
  const [n] = await sql`SELECT 1 FROM notes WHERE id = ${noteId} AND owner_id = ${ownerId}`;
  if (!n) throw notFound('Không tìm thấy ghi chú');
}

interface NewPart {
  name: string;
  category: string;
  price: number;
  quantity: number;
  shop?: string | null;
  link?: string | null;
  status: string;
  note?: string | null;
  laborCost?: number;
  installNote?: string | null;
  warrantyUntil?: string | null;
  stockPart?: string | null;
  stockNote?: string | null;
  legalRisk?: LegalRisk;
  legalRuleKey?: string | null;
  expectedAt?: string | null;
  soldPrice?: number | null;
  soldAt?: string | null;
  stockName?: string | null;
}

interface LegalState {
  legal_risk: LegalRisk;
  legal_rule_key: string | null;
  legal_auto: boolean;
}

/**
 * Legal fields for a new part: no legalRuleKey/legalRisk from the client → server suggestion (legalAuto=true);
 * otherwise manual (legalAuto=false): a given rule implies its risk unless legalRisk is given too.
 */
export function legalForCreate(p: Pick<NewPart, 'name' | 'category' | 'legalRisk' | 'legalRuleKey'>): LegalState {
  if (p.legalRisk === undefined && p.legalRuleKey === undefined) {
    const s = suggestLegal(p.name, p.category);
    return { legal_risk: s.legalRisk, legal_rule_key: s.legalRuleKey, legal_auto: true };
  }
  const key = p.legalRuleKey ?? null;
  return { legal_risk: p.legalRisk ?? legalRule(key)?.risk ?? 'none', legal_rule_key: key, legal_auto: false };
}

/**
 * Legal fields for a PATCH, or null when nothing legal changes.
 * - legalRuleKey/legalRisk given → manual (legalAuto=false); a lone legalRisk keeps the current rule key;
 * - legalAuto: true (and no manual field) → re-suggest; legalAuto: false → freeze current values;
 * - name/category changed while legalAuto → re-suggest.
 */
export function legalForPatch(
  cur: LegalState & { name: string; category: string },
  b: { name?: string; category?: string; legalRisk?: LegalRisk; legalRuleKey?: string | null; legalAuto?: boolean },
): LegalState | null {
  if (b.legalRisk !== undefined || b.legalRuleKey !== undefined) {
    const key = b.legalRuleKey !== undefined ? b.legalRuleKey : cur.legal_rule_key;
    const risk =
      b.legalRisk ?? (b.legalRuleKey !== undefined ? legalRule(key)?.risk ?? 'none' : cur.legal_risk);
    return { legal_risk: risk, legal_rule_key: key, legal_auto: false };
  }
  const name = b.name ?? cur.name;
  const category = b.category ?? cur.category;
  const changed = name !== cur.name || category !== cur.category;
  if (b.legalAuto === true || (b.legalAuto === undefined && cur.legal_auto && changed)) {
    const s = suggestLegal(name, category);
    return { legal_risk: s.legalRisk, legal_rule_key: s.legalRuleKey, legal_auto: true };
  }
  if (b.legalAuto === false && cur.legal_auto)
    return { legal_risk: cur.legal_risk, legal_rule_key: cur.legal_rule_key, legal_auto: false };
  return null;
}

async function insertPart(sql: Sql, ownerId: string, noteId: string, p: NewPart): Promise<PartRow> {
  const legal = legalForCreate(p);
  const [row] = await sql<PartRow[]>`
    INSERT INTO parts (owner_id, note_id, name, category, price, quantity, shop, link, status, note, position,
                       labor_cost, install_note, warranty_until, stock_part, stock_note,
                       legal_risk, legal_rule_key, legal_auto, expected_at, sold_price, sold_at, stock_name)
    VALUES (${ownerId}, ${noteId}, ${p.name}, ${p.category}, ${p.price}, ${p.quantity}, ${p.shop ?? null},
            ${p.link ?? null}, ${p.status}, ${p.note ?? null},
            (SELECT coalesce(max(position) + 1, 0) FROM parts WHERE note_id = ${noteId}),
            ${p.laborCost ?? 0}, ${p.installNote ?? null}, ${p.warrantyUntil ?? null}, ${p.stockPart ?? null},
            ${p.stockNote ?? null}, ${legal.legal_risk}, ${legal.legal_rule_key}, ${legal.legal_auto},
            ${p.expectedAt ?? null}, ${p.soldPrice ?? null}, ${p.soldAt ?? null}, ${p.stockName ?? null})
    RETURNING *`;
  await touchNote(sql, ownerId, noteId);
  return row;
}

const PART_PHOTO_COLS = ['id', 'note_id', 'part_id', 'kind', 'width', 'height', 'created_at'];

export const partRoutes: FastifyPluginAsync<{ sql: Sql }> = async (app, { sql }) => {
  app.post('/notes/:id/parts', async (req, reply) => {
    const noteId = idParam(req.params);
    const body = parse(PartCreate, req.body);
    await assertNote(sql, req.userId, noteId);
    return reply.status(201).send(toPart(await insertPart(sql, req.userId, noteId, body), []));
  });

  app.post('/notes/:id/quick-add', async (req, reply) => {
    const noteId = idParam(req.params);
    const { text } = parse(QuickAdd, req.body);
    await assertNote(sql, req.userId, noteId);
    const parsed = parseQuickAdd(text);
    if (!parsed.name) throw badRequest('Không đọc được tên món đồ, hãy ghi tên trước giá');
    if (parsed.price > MAX_PRICE) throw badRequest('Giá không hợp lệ');
    if (parsed.laborCost > MAX_LABOR) throw badRequest('Tiền công không hợp lệ');
    return reply.status(201).send(toPart(await insertPart(sql, req.userId, noteId, parsed), []));
  });

  app.patch('/parts/:id', async (req) => {
    const id = idParam(req.params);
    const body = parse(PartPatch, req.body);
    const row = await sql.begin(async (tx) => {
      const [cur] = await tx<PartRow[]>`
        SELECT * FROM parts WHERE id = ${id} AND owner_id = ${req.userId} FOR UPDATE`;
      if (!cur) throw notFound('Không tìm thấy món đồ');
      const set: Record<string, unknown> = {};
      for (const k of ['name', 'category', 'price', 'quantity', 'shop', 'link', 'status', 'note', 'position'] as const) {
        if (body[k] !== undefined) set[k] = body[k];
      }
      const cols12 = {
        laborCost: 'labor_cost',
        installNote: 'install_note',
        warrantyUntil: 'warranty_until',
        stockPart: 'stock_part',
        stockNote: 'stock_note',
        expectedAt: 'expected_at',
        soldPrice: 'sold_price',
        soldAt: 'sold_at',
        stockName: 'stock_name',
      } as const;
      for (const [k, col] of Object.entries(cols12) as [keyof typeof cols12, string][]) {
        if (body[k] !== undefined) set[col] = body[k];
      }
      // v1.7: a status change away from "Hàng đang về" (e.g. the web chip tap) drops the stale expected date, like
      // the editor does, so cycling back to ordered later doesn't show an old "Trễ … ngày". Sold price/date are kept
      // (only counted while sold) so an old client that cycles a sold part by mistake loses nothing.
      if (body.status !== undefined && body.status !== 'ordered' && body.expectedAt === undefined) set.expected_at = null;
      const legal = legalForPatch(
        { name: cur.name, category: cur.category, legal_risk: cur.legal_risk as LegalRisk, legal_rule_key: cur.legal_rule_key, legal_auto: cur.legal_auto },
        body,
      );
      if (legal) Object.assign(set, legal);
      const cols = Object.keys(set);
      if (!cols.length) return cur;
      const [r] = await tx<PartRow[]>`
        UPDATE parts SET ${tx(set, cols)}, updated_at = now()
        WHERE id = ${id} AND owner_id = ${req.userId} RETURNING *`;
      return r;
    });
    await touchNote(sql, req.userId, row.note_id);
    const photos = await sql<PhotoRow[]>`
      SELECT ${sql(PART_PHOTO_COLS)} FROM photos
      WHERE part_id = ${id} AND owner_id = ${req.userId} AND kind IN ('part', 'receipt') ORDER BY created_at ASC`;
    return toPart(row, photos);
  });

  app.delete('/parts/:id', async (req, reply) => {
    const id = idParam(req.params);
    const [row] = await sql<{ note_id: string }[]>`
      DELETE FROM parts WHERE id = ${id} AND owner_id = ${req.userId} RETURNING note_id`;
    if (!row) throw notFound('Không tìm thấy món đồ');
    await touchNote(sql, req.userId, row.note_id);
    return reply.status(204).send();
  });
};
