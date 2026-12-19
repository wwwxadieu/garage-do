-- Garage Độ v1.5 — resized WebP copies of catalog model images (GET /catalog/models/:id/image).
-- A row is valid only while source_url equals the model's current image_url. LRU by last_used_at,
-- total size capped by the server (≈ 300 MB).
CREATE TABLE IF NOT EXISTS image_cache (
  model_id     uuid NOT NULL REFERENCES catalog_models(id) ON DELETE CASCADE,
  width        int  NOT NULL CHECK (width IN (320, 640, 960)),
  source_url   text NOT NULL,
  bytes        bytea NOT NULL,
  size         int  NOT NULL,
  etag         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (model_id, width)
);
CREATE INDEX IF NOT EXISTS image_cache_lru_idx ON image_cache(last_used_at);
