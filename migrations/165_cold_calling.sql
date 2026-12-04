-- Migrace 165: cold calling (R-179, plán docs/admin/COLDCALLING-PLAN.md, sezení CC01)
--
-- Samostatná sekce adminu pro obvolávání firem ze seznamu (D-C1). Do Hovorů
-- (`client_leads`) a Kontaktů se firma dostane až jako warm nebo se schůzkou.
--
-- Co migrace dělá:
--  1. `cold_callers` — kdo volá (D-C3). Zatím jen Kryštof, model je připravený
--     na další obchodníky; volající je štítek, ne přihlášení (R-001);
--  2. `cold_lists` — jeden import seznamu (CSV nebo tabulka z Excelu);
--  3. `cold_leads` — obvolávaná firma a její stav pro frontu. Telefon je povinný
--     a jedinečný: duplicita se při importu přeskočí a stav Nevolat drží telefon
--     i do budoucna (D-C2);
--  4. `cold_calls` — **jeden řádek na každý pokus o hovor**, zdroj všech čísel (D-C5);
--  5. zdroj schůzky `cold` v CHECK `calendar_events_source_check` (D-C6);
--  6. práva pro `admin_app` (R-165).
--
-- Výsledek schůzky (proběhla / nepřišel / zrušena) drží cold lead, ne kalendář:
-- zrušení schůzky řádek v kalendáři smaže a čísla by zmizela (D-C7).
--
-- Aditivní a idempotentní. Jde na produkci před nasazením kódu i po něm:
-- starý kód nové tabulky nečte a nový bez nich ukáže, že sekce čeká na nastavení.

-- ─── 1. Volající ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cold_callers (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  active      boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS cold_callers_name_key ON cold_callers (lower(name));

INSERT INTO cold_callers (name)
SELECT 'Kryštof'
WHERE NOT EXISTS (SELECT 1 FROM cold_callers);

-- ─── 2. Seznamy (importy) ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cold_lists (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  default_industry  text        CHECK (default_industry IS NULL OR char_length(default_industry) <= 80),
  file_name         text        CHECK (file_name IS NULL OR char_length(file_name) <= 200),
  row_count         integer     NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  imported_count    integer     NOT NULL DEFAULT 0 CHECK (imported_count >= 0),
  skipped_count     integer     NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  caller_id         uuid        REFERENCES cold_callers(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cold_lists_created_idx ON cold_lists (created_at DESC);

-- ─── 3. Obvolávané firmy ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cold_leads (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id             uuid        REFERENCES cold_lists(id) ON DELETE SET NULL,
  company             text        NOT NULL CHECK (char_length(company) BETWEEN 1 AND 200),
  contact_name        text        CHECK (contact_name IS NULL OR char_length(contact_name) <= 120),
  -- Stejný tvar jako `contacts.phone` (E.164).
  phone               text        NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  email               text        CHECK (email IS NULL OR char_length(email) <= 254),
  website             text        CHECK (website IS NULL OR (char_length(website) <= 300 AND website ~ '^https?://')),
  ico                 text        CHECK (ico IS NULL OR ico ~ '^[0-9]{8,10}$'),
  city                text        CHECK (city IS NULL OR char_length(city) <= 120),
  -- Obor, jak přišel ze seznamu, a klíč pro čísla a srovnání (bez diakritiky, malými písmeny).
  industry            text        CHECK (industry IS NULL OR char_length(industry) <= 80),
  industry_key        text        CHECK (industry_key IS NULL OR char_length(industry_key) <= 80),
  note                text        CHECK (note IS NULL OR char_length(note) <= 2000),
  status              text        NOT NULL DEFAULT 'new' CHECK (status IN (
                        'new', 'no_answer', 'callback', 'warm', 'meeting', 'won',
                        'not_interested', 'bad_number', 'do_not_call', 'gave_up')),
  attempts            integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_call_at        timestamptz,
  last_outcome        text,
  next_call_at        timestamptz,
  owner_caller_id     uuid        REFERENCES cold_callers(id) ON DELETE SET NULL,
  contact_id          uuid        REFERENCES contacts(id) ON DELETE SET NULL,
  client_lead_id      uuid        REFERENCES client_leads(id) ON DELETE SET NULL,
  -- Schůzka a její výsledek (D-C7). `meeting_event_id` bez cizího klíče: zrušená
  -- schůzka řádek v kalendáři smaže, číslo tu zůstat musí.
  meeting_booked_at   timestamptz,
  meeting_at          timestamptz,
  meeting_event_id    uuid,
  meeting_outcome     text        CHECK (meeting_outcome IS NULL OR meeting_outcome IN ('held', 'no_show', 'cancelled')),
  meeting_outcome_at  timestamptz,
  won_project_id      uuid        REFERENCES projects(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS cold_leads_phone_key ON cold_leads (phone);
CREATE INDEX IF NOT EXISTS cold_leads_queue_idx ON cold_leads (status, next_call_at);
CREATE INDEX IF NOT EXISTS cold_leads_industry_idx ON cold_leads (industry_key);
CREATE INDEX IF NOT EXISTS cold_leads_list_idx ON cold_leads (list_id);
CREATE INDEX IF NOT EXISTS cold_leads_contact_idx ON cold_leads (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS cold_leads_client_lead_idx ON cold_leads (client_lead_id) WHERE client_lead_id IS NOT NULL;

-- ─── 4. Hovory (jeden řádek na pokus) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cold_calls (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id            uuid        NOT NULL REFERENCES cold_leads(id) ON DELETE CASCADE,
  caller_id          uuid        REFERENCES cold_callers(id) ON DELETE SET NULL,
  called_at          timestamptz NOT NULL DEFAULT now(),
  outcome            text        NOT NULL CHECK (outcome IN (
                       'no_answer', 'bad_number', 'not_interested', 'callback',
                       'warm', 'meeting', 'do_not_call')),
  note               text        CHECK (note IS NULL OR char_length(note) <= 2000),
  -- Obor v době hovoru: změna oboru u firmy nepřepíše historická čísla.
  industry_key       text        CHECK (industry_key IS NULL OR char_length(industry_key) <= 80),
  duration_s         integer     CHECK (duration_s IS NULL OR duration_s BETWEEN 0 AND 86400),
  calendar_event_id  uuid,
  -- Stav firmy před hovorem, aby šel hovor vrátit („Zpět").
  lead_before        jsonb,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cold_calls_called_idx ON cold_calls (called_at DESC);
CREATE INDEX IF NOT EXISTS cold_calls_lead_idx ON cold_calls (lead_id, called_at DESC);
CREATE INDEX IF NOT EXISTS cold_calls_caller_idx ON cold_calls (caller_id, called_at DESC);

-- ─── 5. Zdroj schůzky `cold` ─────────────────────────────────────────────────
-- Migrace 162 zakládá CHECK jen, když chybí; nový seznam hodnot proto znamená
-- smazat a založit znovu. NOT VALID jako v 162: staré řádky se nekontrolují.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'calendar_events' AND column_name = 'source') THEN
    ALTER TABLE calendar_events DROP CONSTRAINT IF EXISTS calendar_events_source_check;
    ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_source_check CHECK (
      source IS NULL OR source IN ('kalendar', 'schuzky', 'hovory', 'kontakt', 'asistent', 'email', 'poptavka', 'prostor', 'web', 'cold')
    ) NOT VALID;
  END IF;
END
$$;

-- ─── 6. Práva ───────────────────────────────────────────────────────────────
-- Role adminu bez DDL (R-165). Klientský prostor ani Workspace cold calling nevidí.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON cold_callers, cold_lists, cold_leads, cold_calls TO admin_app;
  END IF;
END
$$;
