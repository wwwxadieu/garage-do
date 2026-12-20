-- Garage Độ v1.7 — two new part statuses + stock part name.
--   status: planned → ordered (Hàng đang về) → bought → installed → sold (Đã bán)
--   expected_at: ngày dự kiến hàng về (for ordered); sold_price / sold_at: thu lại khi bán (for sold)
--   stock_name: tên đồ zin đã tháo (NULL = client shows a suggestion derived from the category/name)
-- Idempotent: safe to run on a database that already has some of these changes.

-- Migration 001 declared the CHECK inline, so Postgres named it parts_status_check. Drop that and any
-- other CHECK on parts that constrains the status column, then add the widened one under the same name.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'parts'::regclass AND contype = 'c'
       AND (conname = 'parts_status_check' OR pg_get_constraintdef(oid) ~ '\mstatus\M')
  LOOP
    EXECUTE format('ALTER TABLE parts DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE parts ADD CONSTRAINT parts_status_check
  CHECK (status IN ('planned', 'ordered', 'bought', 'installed', 'sold'));

ALTER TABLE parts
  ADD COLUMN IF NOT EXISTS expected_at date,
  ADD COLUMN IF NOT EXISTS sold_price  bigint,
  ADD COLUMN IF NOT EXISTS sold_at     date,
  ADD COLUMN IF NOT EXISTS stock_name  text;

ALTER TABLE parts DROP CONSTRAINT IF EXISTS parts_sold_price_check;
ALTER TABLE parts ADD CONSTRAINT parts_sold_price_check CHECK (sold_price IS NULL OR sold_price >= 0);
ALTER TABLE parts DROP CONSTRAINT IF EXISTS parts_stock_name_check;
ALTER TABLE parts ADD CONSTRAINT parts_stock_name_check CHECK (stock_name IS NULL OR char_length(stock_name) <= 120);

-- Back-fill: existing rows keep stock_name NULL (the UI derives "Pô zin", "Mâm zin", … on display).
