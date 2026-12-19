-- Garage Độ v1.6 — sample photos set by members for catalog models that have no image.
-- models.image_kind gains 'user'; the photo itself (WebP, ≤ 1600 px, no metadata) lives here.
-- image_url of such a model is an internal marker "member:<model id>:<token>" (new token per upload).

ALTER TABLE catalog_models DROP CONSTRAINT IF EXISTS catalog_models_image_kind_check;
ALTER TABLE catalog_models
  ADD CONSTRAINT catalog_models_image_kind_check CHECK (image_kind IN ('official', 'wikimedia', 'user'));

CREATE TABLE IF NOT EXISTS model_user_images (
  model_id   uuid PRIMARY KEY REFERENCES catalog_models(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bytes      bytea NOT NULL,
  width      int NOT NULL,
  height     int NOT NULL,
  size       int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS model_user_images_user_idx ON model_user_images(user_id);

-- Whenever a member image disappears (removed by its uploader, account deleted), the model goes back
-- to "no image" and is due for the automatic lookup again (image_checked_at = NULL).
CREATE OR REPLACE FUNCTION model_user_image_gone() RETURNS trigger AS $$
BEGIN
  UPDATE catalog_models
     SET image_url = NULL, image_credit = NULL, image_source_url = NULL, image_kind = NULL,
         image_checked_at = NULL
   WHERE id = OLD.model_id AND image_kind = 'user';
  DELETE FROM image_cache WHERE model_id = OLD.model_id;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS model_user_images_gone ON model_user_images;
CREATE TRIGGER model_user_images_gone AFTER DELETE ON model_user_images
  FOR EACH ROW EXECUTE FUNCTION model_user_image_gone();
