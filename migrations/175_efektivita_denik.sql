-- Migrace 175: Efektivita — deník a úkolníček v adminu (R-189, 2026-12-09)
--
-- Kryštof si každý večer plánuje zítřek: priority (1–3), úkoly, poznámky
-- a hodnocení dne. Píše je řádkem v adminu, diktuje, nebo vyfotí stránku
-- papírového deníku a přepis udělá cloudová úloha Claude Code (EF02).
-- Úkoly během dne odškrtává; nesplněné večer sám přesune na zítřek.
--
-- * diary_days  — jeden řádek na den: poznámky, hodnocení, kdy byl den naplánovaný.
-- * diary_items — úkoly a priority. Přesun na zítřek nechá původní řádek se
--   stavem `moved` (archiv dne ukazuje pravdu) a založí nový s `moved_from`.
-- * diary_scans — fotky stránek deníku a fronta pro přepis (EF02).
-- * admin_settings.diary_settings — vypínače a časy e-mailů (EF03).
--
-- Jeden admin, proto bez account_id. Aditivní a idempotentní. Bez tabulek
-- stránka Efektivita ukáže, že čeká na nastavení databáze.

CREATE TABLE IF NOT EXISTS diary_days (
  day          date        PRIMARY KEY,
  notes        text        CHECK (notes IS NULL OR char_length(notes) <= 5000),
  rating       smallint    CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  rating_good  text        CHECK (rating_good IS NULL OR char_length(rating_good) <= 1000),
  rating_bad   text        CHECK (rating_bad IS NULL OR char_length(rating_bad) <= 1000),
  planned_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS diary_scans (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_day      date        NOT NULL,
  storage_path  text        NOT NULL CHECK (char_length(storage_path) <= 300),
  mime          text        NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  sha256        text        NOT NULL UNIQUE CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  status        text        NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'claimed', 'done', 'failed')),
  claimed_at    timestamptz,
  finished_at   timestamptz,
  error         text        CHECK (error IS NULL OR char_length(error) <= 500),
  result        jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS diary_scans_status_idx ON diary_scans (status, created_at);
CREATE INDEX IF NOT EXISTS diary_scans_plan_day_idx ON diary_scans (plan_day);

CREATE TABLE IF NOT EXISTS diary_items (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  day          date        NOT NULL,
  text         text        NOT NULL CHECK (char_length(btrim(text)) BETWEEN 1 AND 500),
  is_priority  boolean     NOT NULL DEFAULT false,
  position     integer     NOT NULL DEFAULT 0,
  status       text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dropped', 'moved')),
  done_at      timestamptz,
  moved_count  integer     NOT NULL DEFAULT 0 CHECK (moved_count BETWEEN 0 AND 1000),
  moved_from   uuid        REFERENCES diary_items (id) ON DELETE SET NULL,
  source       text        NOT NULL DEFAULT 'typed' CHECK (source IN ('typed', 'photo', 'voice', 'assistant')),
  scan_id      uuid        REFERENCES diary_scans (id) ON DELETE SET NULL,
  uncertain    boolean     NOT NULL DEFAULT false,
  link_kind    text        CHECK (link_kind IN ('contact', 'project', 'lead', 'event')),
  link_id      uuid,
  link_label   text        CHECK (link_label IS NULL OR char_length(link_label) <= 200),
  link_state   text        CHECK (link_state IN ('suggested', 'confirmed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT diary_items_link_complete CHECK (
    (link_kind IS NULL AND link_id IS NULL AND link_state IS NULL)
    OR (link_kind IS NOT NULL AND link_id IS NOT NULL AND link_state IS NOT NULL)
  ),
  CONSTRAINT diary_items_done_at CHECK ((status = 'done') = (done_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS diary_items_day_idx ON diary_items (day, position);
CREATE INDEX IF NOT EXISTS diary_items_open_idx ON diary_items (day) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS diary_items_scan_idx ON diary_items (scan_id) WHERE scan_id IS NOT NULL;

ALTER TABLE admin_settings ADD COLUMN IF NOT EXISTS diary_settings jsonb;

COMMENT ON TABLE diary_days IS 'Efektivita (R-189): den deníku — poznámky, hodnocení 1–5, kdy byl naplánovaný.';
COMMENT ON TABLE diary_items IS 'Efektivita (R-189): úkoly a priority dne, přesun na zítřek = stav moved + nový řádek s moved_from.';
COMMENT ON TABLE diary_scans IS 'Efektivita (R-189): fotky stránek papírového deníku a fronta pro přepis cloudovou úlohou.';

-- Práva pro roli adminu bez DDL (R-165).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON diary_days, diary_items, diary_scans TO admin_app;
  END IF;
END
$$;
