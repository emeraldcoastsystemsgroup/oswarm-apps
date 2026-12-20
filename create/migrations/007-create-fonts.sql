
CREATE TABLE IF NOT EXISTS create_fonts (
  font_id UUID PRIMARY KEY,
  owner_issuer TEXT NOT NULL,
  owner_sub TEXT NOT NULL,
  family TEXT NOT NULL CHECK (length(family) BETWEEN 1 AND 60),
  family_lower TEXT NOT NULL CHECK (length(family_lower) BETWEEN 1 AND 60),
  format TEXT NOT NULL CHECK (format IN ('ttf', 'otf', 'woff', 'woff2')),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('font/ttf', 'font/otf', 'font/woff', 'font/woff2')),
  byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 16 AND 2097152),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  rights_confirmed BOOLEAN NOT NULL CHECK (rights_confirmed = true),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (font_id, owner_issuer, owner_sub),
  UNIQUE (owner_issuer, owner_sub, family_lower)
);

CREATE TABLE IF NOT EXISTS create_font_parts (
  font_id UUID NOT NULL,
  owner_issuer TEXT NOT NULL,
  owner_sub TEXT NOT NULL,
  part_index INTEGER NOT NULL CHECK (part_index BETWEEN 0 AND 31),
  byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 1 AND 65536),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  content_base64 TEXT NOT NULL CHECK (length(content_base64) <= 87384),
  PRIMARY KEY (font_id, part_index),
  FOREIGN KEY (font_id, owner_issuer, owner_sub) REFERENCES create_fonts(font_id, owner_issuer, owner_sub) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS create_fonts_owner ON create_fonts(owner_issuer, owner_sub, created_at DESC);

ALTER TABLE create_fonts ENABLE ROW LEVEL SECURITY;
ALTER TABLE create_fonts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS create_fonts_exact_owner ON create_fonts;
CREATE POLICY create_fonts_exact_owner ON create_fonts
  FOR ALL
  USING (
    (owner_issuer = current_setting('create.owner_issuer', true) AND owner_sub = current_setting('create.owner_sub', true))
    OR (current_setting('oshal.current_sub', true) <> '' AND owner_issuer = current_setting('oshal.current_issuer', true) AND owner_sub = current_setting('oshal.current_sub', true))
  )
  WITH CHECK (
    (owner_issuer = current_setting('create.owner_issuer', true) AND owner_sub = current_setting('create.owner_sub', true))
    OR (current_setting('oshal.current_sub', true) <> '' AND owner_issuer = current_setting('oshal.current_issuer', true) AND owner_sub = current_setting('oshal.current_sub', true))
  );

ALTER TABLE create_font_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE create_font_parts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS create_font_parts_exact_owner ON create_font_parts;
CREATE POLICY create_font_parts_exact_owner ON create_font_parts
  FOR ALL
  USING (
    (owner_issuer = current_setting('create.owner_issuer', true) AND owner_sub = current_setting('create.owner_sub', true))
    OR (current_setting('oshal.current_sub', true) <> '' AND owner_issuer = current_setting('oshal.current_issuer', true) AND owner_sub = current_setting('oshal.current_sub', true))
  )
  WITH CHECK (
    (owner_issuer = current_setting('create.owner_issuer', true) AND owner_sub = current_setting('create.owner_sub', true))
    OR (current_setting('oshal.current_sub', true) <> '' AND owner_issuer = current_setting('oshal.current_issuer', true) AND owner_sub = current_setting('oshal.current_sub', true))
  );
