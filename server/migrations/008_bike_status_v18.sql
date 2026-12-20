-- Garage Độ v1.8 — status of the BIKE itself (not its parts).
--   status: owned (Đang dùng, default) | incoming (Hàng đang về — xe đã đặt, chưa về) | sold (Đã bán)
--   expected_at: ngày xe về (for incoming); sold_price / sold_at: giá bán / ngày bán (for sold)
-- Idempotent: safe to run on a database that already has some of these changes. Existing bikes → 'owned'.

ALTER TABLE bikes
  ADD COLUMN IF NOT EXISTS status      text NOT NULL DEFAULT 'owned',
  ADD COLUMN IF NOT EXISTS expected_at date,
  ADD COLUMN IF NOT EXISTS sold_price  bigint,
  ADD COLUMN IF NOT EXISTS sold_at     date;

UPDATE bikes SET status = 'owned' WHERE status IS NULL OR status NOT IN ('owned', 'incoming', 'sold');

ALTER TABLE bikes DROP CONSTRAINT IF EXISTS bikes_status_check;
ALTER TABLE bikes ADD CONSTRAINT bikes_status_check CHECK (status IN ('owned', 'incoming', 'sold'));
ALTER TABLE bikes DROP CONSTRAINT IF EXISTS bikes_sold_price_check;
ALTER TABLE bikes ADD CONSTRAINT bikes_sold_price_check CHECK (sold_price IS NULL OR sold_price >= 0);
