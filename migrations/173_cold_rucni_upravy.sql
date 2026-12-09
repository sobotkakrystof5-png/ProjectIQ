-- Migrace 173: ruční úpravy čísel v cold callingu (2026-12-09)
--
-- Kryštof chce v Přehledu přičíst nebo odečíst domluvené schůzky a warm cally,
-- které se staly mimo volací režim (nebo se zapsaly špatně). Úprava je den,
-- druh, kladný nebo záporný počet, volitelně volající a poznámka. Přehled
-- i Výkon ji přičtou k číslům z hovorů a firem; samotné hovory ani firmy se
-- nemění. Smazat úpravu = vrátit čísla zpátky.
--
-- Aditivní a idempotentní. Bez tabulky kód počítá jen s hovory a firmami.

CREATE TABLE IF NOT EXISTS cold_adjustments (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  day         date        NOT NULL,
  kind        text        NOT NULL CHECK (kind IN ('meeting', 'warm')),
  delta       integer     NOT NULL CHECK (delta <> 0 AND delta BETWEEN -100 AND 100),
  caller_id   uuid        REFERENCES cold_callers (id) ON DELETE SET NULL,
  note        text        CHECK (note IS NULL OR char_length(note) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cold_adjustments_day_idx ON cold_adjustments (day);

COMMENT ON TABLE cold_adjustments IS
  'Cold calling: ruční přičtení či odečtení domluvených schůzek a warm callů za den (Přehled a Výkon).';

-- Práva pro roli adminu bez DDL (R-165).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON cold_adjustments TO admin_app;
  END IF;
END
$$;
