-- Garage Độ v1.4 — model photos from the manufacturers' official sites (Wikimedia stays the fallback).

ALTER TABLE catalog_models
  ADD COLUMN IF NOT EXISTS image_kind text CHECK (image_kind IN ('official', 'wikimedia'));

-- Every image found so far came from Wikimedia.
UPDATE catalog_models SET image_kind = 'wikimedia' WHERE image_url IS NOT NULL AND image_kind IS NULL;

-- Product index crawled from each brand's official site (≈ monthly); models are matched against it locally.
CREATE TABLE IF NOT EXISTS official_products (
  url        text PRIMARY KEY,
  brand      text NOT NULL,          -- catalog_brands.slug
  title      text NOT NULL,
  image_url  text,                   -- hotlinked, https, host allowed for that brand
  position   int  NOT NULL,          -- order on the site (sitemap / listing)
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS official_products_brand_idx ON official_products(brand, position);
