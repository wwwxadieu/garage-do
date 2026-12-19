-- Garage Độ — initial schema
-- gen_random_uuid() is built into PostgreSQL 13+.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------- Catalog (shared, read-only for users) ----------
CREATE TABLE catalog_brands (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  slug       text NOT NULL UNIQUE,          -- normalized key for dedupe
  rank       integer NOT NULL DEFAULT 1000, -- popularity order (lower first)
  source     text NOT NULL DEFAULT 'seed',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE catalog_models (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id   uuid NOT NULL REFERENCES catalog_brands(id) ON DELETE CASCADE,
  name       text NOT NULL,
  slug       text NOT NULL,                 -- normalized key for dedupe
  search     text NOT NULL,                 -- lowercase, no diacritics: for q=
  type       text,
  years      text,
  cc         integer,
  rank       integer NOT NULL DEFAULT 1000, -- seed models first
  source     text NOT NULL DEFAULT 'seed',  -- 'seed' | 'nhtsa'
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, slug)
);
CREATE INDEX catalog_models_brand_idx ON catalog_models(brand_id);

CREATE TABLE catalog_meta (
  key        text PRIMARY KEY,
  value      text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- User data (always scoped by owner_id) ----------
CREATE TABLE bikes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand_name     text NOT NULL,
  model_name     text NOT NULL,
  model_id       uuid REFERENCES catalog_models(id) ON DELETE SET NULL,
  year           integer,
  color          text,
  nickname       text,
  cover_photo_id uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bikes_owner_idx ON bikes(owner_id, created_at DESC);
CREATE INDEX bikes_model_idx ON bikes(model_id);

CREATE TABLE notes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bike_id     uuid NOT NULL REFERENCES bikes(id) ON DELETE CASCADE,
  title       text NOT NULL,
  body        text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'planning' CHECK (status IN ('planning','in_progress','done')),
  status_auto boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notes_owner_idx ON notes(owner_id);
CREATE INDEX notes_bike_idx ON notes(bike_id, updated_at DESC);

CREATE TABLE parts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note_id    uuid NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  name       text NOT NULL,
  category   text NOT NULL DEFAULT 'other' CHECK (category IN
               ('exhaust','suspension','brakes','wheels','controls','electrical','body','engine','other')),
  price      bigint NOT NULL DEFAULT 0 CHECK (price >= 0),
  quantity   integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  shop       text,
  link       text,
  status     text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','bought','installed')),
  note       text,
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX parts_owner_idx ON parts(owner_id);
CREATE INDEX parts_note_idx ON parts(note_id, position);
CREATE INDEX parts_owner_shop_idx ON parts(owner_id, updated_at DESC) WHERE shop IS NOT NULL;

CREATE TABLE photos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note_id    uuid REFERENCES notes(id) ON DELETE CASCADE,
  part_id    uuid REFERENCES parts(id) ON DELETE CASCADE,
  bike_id    uuid REFERENCES bikes(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('before','after','part','bike')),
  mime       text NOT NULL,
  size       integer NOT NULL,
  width      integer,
  height     integer,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX photos_owner_idx ON photos(owner_id);
CREATE INDEX photos_note_idx ON photos(note_id);
CREATE INDEX photos_part_idx ON photos(part_id);
CREATE INDEX photos_bike_idx ON photos(bike_id);

ALTER TABLE bikes
  ADD CONSTRAINT bikes_cover_photo_fk FOREIGN KEY (cover_photo_id) REFERENCES photos(id) ON DELETE SET NULL;
CREATE INDEX bikes_cover_photo_idx ON bikes(cover_photo_id);
