import { useEffect, useState } from 'react';
import { api } from './api';
import type { LegalRisk, LegalRule, LegalRules, Part, StockPart } from './types';

export const RISK_LABEL: Record<LegalRisk, string> = {
  none: 'Không rủi ro',
  low: 'Ít rủi ro',
  high: 'Dễ bị phạt',
  unknown: 'Chưa rõ',
};

export const STOCK_OPTIONS: { key: StockPart | null; label: string }[] = [
  { key: null, label: 'Không thay' },
  { key: 'kept', label: 'Đang giữ' },
  { key: 'sold', label: 'Đã bán' },
  { key: 'discarded', label: 'Đã bỏ' },
];

export const STOCK_LABEL: Record<StockPart, string> = {
  kept: 'Đang giữ đồ zin',
  sold: 'Đã bán đồ zin',
  discarded: 'Đã bỏ đồ zin',
};

/** Lowercase, no diacritics (đ → d). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
}

/**
 * Client-side mirror of the server's suggestion (API v1.2 "Matching"), used to preview
 * the automatic rule while the user types. The server stays the source of truth once saved.
 */
export function suggestRule(rules: LegalRule[], name: string, category: string): { rule: LegalRule | null; risk: LegalRisk } {
  // Same algorithm as server/src/legal/rules.ts suggestLegal (whole words, diacritic-aware,
  // longest keyword wins, decal words → none, category hint only for structure categories).
  const nameWords = words(name ?? '');
  let best: { rule: LegalRule; len: number } | null = null;
  for (const r of rules) {
    for (const kw of r.keywords) {
      const kwWords = words(kw);
      if (!kwWords.length || !hasWords(nameWords, kwWords)) continue;
      if (!best || kwWords.length > best.len) best = { rule: r, len: kwWords.length };
    }
  }
  if (best) return { rule: best.rule, risk: best.rule.risk };
  if (DECAL_WORDS.some((w) => hasWords(nameWords, words(w)))) return { rule: null, risk: 'none' };
  if (CATEGORY_HINT.has(category)) {
    const byCat = rules.find((r) => r.categories?.includes(category));
    if (byCat) return { rule: byCat, risk: 'unknown' };
  }
  return { rule: null, risk: 'none' };
}

const CATEGORY_HINT: ReadonlySet<string> = new Set(['suspension', 'wheels', 'engine']);
const DECAL_WORDS = ['tem', 'decal', 'đề can', 'sticker', 'tem dán', 'dán'];
const words = (s: string) => s.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** "đen" ≠ "đèn" (typed with diacritics → exact), "den" = "đèn" (typed without → folded). */
const wordEq = (w: string, k: string) => w === k || (fold(w) === w && w === fold(k));
function hasWords(nameWords: string[], kw: string[]): boolean {
  outer: for (let i = 0; i + kw.length <= nameWords.length; i++) {
    for (let j = 0; j < kw.length; j++) if (!wordEq(nameWords[i + j], kw[j])) continue outer;
    return true;
  }
  return false;
}

/** Fine range in VND, e.g. "4.000.000đ – 6.000.000đ". */
export const fineRange = (r: LegalRule, money: (v: number) => string) =>
  r.fineMin === r.fineMax ? money(r.fineMax) : `${money(r.fineMin)} – ${money(r.fineMax)}`;

/** Session cache lives in api.legalRules(); this hook just reads it. */
export function useLegalRules(enabled = true): LegalRules | null {
  const [rules, setRules] = useState<LegalRules | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api.legalRules().then((r) => alive && setRules(r)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [enabled]);
  return rules;
}

/** Parses "YYYY-MM-DD" as a local date. */
export function parseDay(s: string | null | undefined): Date | null {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}

export const dayText = (d: Date) =>
  `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

/** Whole days from today to the date (negative = past). */
export function daysLeft(d: Date, now = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((d.getTime() - today) / 86400000);
}

export const laborOf = (p: Part) => p.laborCost ?? 0;
