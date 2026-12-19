-- Garage Độ v1.1 — bike styles (kiểu xe) + catalog model images.

ALTER TABLE catalog_models
  ADD COLUMN style text NOT NULL DEFAULT 'other' CHECK (style IN
    ('sport','naked','scooter','underbone','adventure','touring','cruiser','classic','offroad','other')),
  ADD COLUMN image_url        text,
  ADD COLUMN image_credit     text,
  ADD COLUMN image_source_url text,
  ADD COLUMN image_checked_at timestamptz;

ALTER TABLE bikes
  ADD COLUMN style text NOT NULL DEFAULT 'other' CHECK (style IN
    ('sport','naked','scooter','underbone','adventure','touring','cruiser','classic','offroad','other'));

-- First guess from the existing seed `type` hint; the server then applies the curated seed styles
-- and the keyword classifier at boot (CatalogService.loadSeed / reclassify).
UPDATE catalog_models SET style = CASE type
    WHEN 'Tay ga'    THEN 'scooter'
    WHEN 'Xe số'     THEN 'underbone'
    WHEN 'Côn tay'   THEN 'underbone'
    WHEN 'Naked'     THEN 'naked'
    WHEN 'Sport'     THEN 'sport'
    WHEN 'Touring'   THEN 'touring'
    WHEN 'Cruiser'   THEN 'cruiser'
    WHEN 'Adventure' THEN 'adventure'
    WHEN 'Classic'   THEN 'classic'
    ELSE 'other' END
  WHERE type IS NOT NULL;

-- Back-fill existing bikes from their linked model (manual bikes stay 'other').
UPDATE bikes b SET style = m.style FROM catalog_models m WHERE b.model_id = m.id;

CREATE INDEX catalog_models_style_idx ON catalog_models(style);
CREATE INDEX catalog_models_image_due_idx ON catalog_models(image_checked_at) WHERE image_url IS NULL;
CREATE INDEX bikes_owner_style_idx ON bikes(owner_id, style, created_at DESC);
