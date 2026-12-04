-- Migrace 166: stejné obory v cold callingu (R-179, plán docs/admin/COLDCALLING-PLAN.md, sezení CC05)
--
-- Vlastní páry „tenhle obor = tamten" (Cold calling › Importy › Stejné obory).
-- Klíč je `nameKey` názvu oboru (bez diakritiky, malá písmena), stejně jako
-- `cold_leads.industry_key`. Vestavěné páry pro obory péče o tělo jsou v kódu
-- (`lib/admin/cold/industry.ts`), tady jen ty, které Kryštof doplní sám.
-- Páry platí pro čísla cold callingu i pro srovnání s AI asistentem; data
-- robota (`outreach_*`) se nemění (D-C8).
--
-- Aditivní a idempotentní. Bez tabulky kód počítá jen s vestavěnými páry.

CREATE TABLE IF NOT EXISTS cold_industry_aliases (
  alias_key        text        PRIMARY KEY CHECK (char_length(alias_key) BETWEEN 1 AND 80),
  alias_label      text        NOT NULL CHECK (char_length(alias_label) BETWEEN 1 AND 80),
  canonical_key    text        NOT NULL CHECK (char_length(canonical_key) BETWEEN 1 AND 80),
  canonical_label  text        NOT NULL CHECK (char_length(canonical_label) BETWEEN 1 AND 80),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cold_industry_aliases_not_self CHECK (alias_key <> canonical_key)
);

COMMENT ON TABLE cold_industry_aliases IS
  'Cold calling (R-179, CC05): vlastní shodné názvy oborů, klíč nameKey → klíč oboru.';

-- Práva pro roli adminu bez DDL (R-165).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON cold_industry_aliases TO admin_app;
  END IF;
END
$$;
