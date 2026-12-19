-- Garage Độ v1.2 — survey-driven part fields (labor, install note, warranty, stock part, legal hint)
-- + receipt photos. Existing parts get their legal hint back-filled once at boot (src/legal/backfill.ts).

ALTER TABLE parts
  ADD COLUMN labor_cost     integer NOT NULL DEFAULT 0 CHECK (labor_cost >= 0),
  ADD COLUMN install_note   text,
  ADD COLUMN warranty_until date,
  ADD COLUMN stock_part     text CHECK (stock_part IS NULL OR stock_part IN ('kept','sold','discarded')),
  ADD COLUMN stock_note     text,
  ADD COLUMN legal_risk     text NOT NULL DEFAULT 'none' CHECK (legal_risk IN ('none','low','high','unknown')),
  ADD COLUMN legal_rule_key text,
  ADD COLUMN legal_auto     boolean NOT NULL DEFAULT false;

ALTER TABLE photos DROP CONSTRAINT IF EXISTS photos_kind_check;
ALTER TABLE photos ADD CONSTRAINT photos_kind_check
  CHECK (kind IN ('before','after','part','bike','receipt'));
