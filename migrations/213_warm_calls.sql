-- Migrace 213: Warm Calls — ohřátí lidé, kterým se má zavolat znovu (R-219)
--
-- Sekce vedle cold callingu: člověk, se kterým už někdo mluvil. Jeden člověk je
-- jeden řádek v Hovorech (`client_leads`): jméno, telefon a termín dalšího hovoru
-- jsou jen tam, takže se s Hovory ani s kalendářem nerozejdou. Tady je to navíc:
--
--  1. `warm_lists` — vlastní pojmenované seznamy;
--  2. `warm_leads` — řádek Hovorů zařazený do Warm Calls, jeho stav a schůzka;
--  3. `warm_calls` — jeden řádek na každý pokus o hovor, zdroj všech čísel;
--  4. smazání řádku v Hovorech (i výmaz podle GDPR) vezme osobní údaje i odsud,
--     počty hovorů zůstanou bez jména a poznámek;
--  5. zdroj schůzky `warm`;
--  6. firmy z cold callingu, které už Warm jsou, se zařadí hned;
--  7. práva pro `admin_app` (R-165).
--
-- Aditivní a idempotentní, jde na produkci před nasazením kódu i po něm: starý
-- kód tabulky nečte, nový bez nich ukáže, že sekce čeká na nastavení.
-- Čísla 210–212 má větev admin/provize.

-- ─── 1. Seznamy ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS warm_lists (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS warm_lists_name_key ON warm_lists (lower(btrim(name)));

-- ─── 2. Lidé ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS warm_leads (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL = řádek v Hovorech už není (osobní údaje smazal trigger níž), zbyla čísla.
  client_lead_id      uuid        REFERENCES client_leads(id) ON DELETE SET NULL,
  cold_lead_id        uuid        REFERENCES cold_leads(id) ON DELETE SET NULL,
  list_id             uuid        REFERENCES warm_lists(id) ON DELETE SET NULL,
  source              text        NOT NULL DEFAULT 'manual' CHECK (source IN ('cold', 'hovory', 'manual')),
  -- Hovor cold callingu, který člověka zařadil (jeho „Zpět" ho zase vyřadí). Bez cizího klíče.
  origin_call_id      uuid,
  status              text        NOT NULL DEFAULT 'new' CHECK (status IN (
                        'new', 'no_answer', 'callback', 'later', 'meeting', 'won',
                        'not_interested', 'no_point', 'do_not_call', 'gave_up')),
  attempts            integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_call_at        timestamptz,
  last_outcome        text,
  -- Kdy jste spolu mluvili, než se člověk dostal sem.
  talked_at           timestamptz,
  owner_caller_id     uuid        REFERENCES cold_callers(id) ON DELETE SET NULL,
  -- Schůzka jako u cold callingu: `meeting_event_id` bez cizího klíče, číslo zůstane i po zrušení.
  meeting_booked_at   timestamptz,
  meeting_at          timestamptz,
  meeting_event_id    uuid,
  meeting_outcome     text        CHECK (meeting_outcome IS NULL OR meeting_outcome IN ('held', 'no_show', 'cancelled')),
  meeting_outcome_at  timestamptz,
  won_project_id      uuid        REFERENCES projects(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS warm_leads_client_lead_key ON warm_leads (client_lead_id) WHERE client_lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS warm_leads_status_idx ON warm_leads (status);
CREATE INDEX IF NOT EXISTS warm_leads_list_idx ON warm_leads (list_id);
CREATE INDEX IF NOT EXISTS warm_leads_cold_idx ON warm_leads (cold_lead_id) WHERE cold_lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS warm_leads_event_idx ON warm_leads (meeting_event_id) WHERE meeting_event_id IS NOT NULL;

-- ─── 3. Hovory (jeden řádek na pokus) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS warm_calls (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id            uuid        NOT NULL REFERENCES warm_leads(id) ON DELETE CASCADE,
  caller_id          uuid        REFERENCES cold_callers(id) ON DELETE SET NULL,
  called_at          timestamptz NOT NULL DEFAULT now(),
  outcome            text        NOT NULL CHECK (outcome IN (
                       'no_answer', 'callback', 'meeting', 'not_interested', 'no_point', 'do_not_call')),
  note               text        CHECK (note IS NULL OR char_length(note) <= 2000),
  duration_s         integer     CHECK (duration_s IS NULL OR duration_s BETWEEN 0 AND 86400),
  -- Kolikátý hovor s tímhle člověkem ve Warm Calls to byl (1 = první).
  attempt            integer     NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  calendar_event_id  uuid,
  -- Stav před hovorem (člověk, řádek v Hovorech, firma v cold callingu), aby šel hovor vrátit.
  lead_before        jsonb,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS warm_calls_called_idx ON warm_calls (called_at DESC);
CREATE INDEX IF NOT EXISTS warm_calls_lead_idx ON warm_calls (lead_id, called_at DESC);

-- ─── 4. Smazaný řádek v Hovorech ─────────────────────────────────────────────
-- Řádek mizí z víc míst (Hovory, kalendář, Zpět, výmaz kontaktu), proto trigger.
-- Člověk bez jediného hovoru zmizí celý, jinak zůstanou jen čísla bez osobních údajů.
CREATE OR REPLACE FUNCTION public.warm_forget_client_lead()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  DELETE FROM public.warm_leads w
   WHERE w.client_lead_id = OLD.id
     AND w.meeting_booked_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.warm_calls c WHERE c.lead_id = w.id);
  UPDATE public.warm_calls c SET note = NULL, lead_before = NULL
    FROM public.warm_leads w
   WHERE w.client_lead_id = OLD.id AND c.lead_id = w.id;
  UPDATE public.warm_leads w
     SET client_lead_id = NULL, cold_lead_id = NULL,
         status = CASE WHEN w.status IN ('new', 'no_answer', 'callback', 'later') THEN 'gave_up' ELSE w.status END,
         updated_at = now()
   WHERE w.client_lead_id = OLD.id;
  RETURN OLD;
END
$$;
REVOKE ALL ON FUNCTION public.warm_forget_client_lead() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_warm_forget_client_lead ON client_leads;
CREATE TRIGGER trg_warm_forget_client_lead
  BEFORE DELETE ON client_leads
  FOR EACH ROW EXECUTE FUNCTION public.warm_forget_client_lead();

-- ─── 5. Zdroj schůzky `warm` ─────────────────────────────────────────────────
-- Jako migrace 165: nový seznam hodnot znamená CHECK smazat a založit znovu.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'calendar_events' AND column_name = 'source') THEN
    ALTER TABLE calendar_events DROP CONSTRAINT IF EXISTS calendar_events_source_check;
    ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_source_check CHECK (
      source IS NULL OR source IN ('kalendar', 'schuzky', 'hovory', 'kontakt', 'asistent', 'email', 'poptavka', 'prostor', 'web', 'cold', 'warm')
    ) NOT VALID;
  END IF;
END
$$;

-- ─── 6. Firmy, které už Warm jsou ────────────────────────────────────────────
INSERT INTO warm_leads (client_lead_id, cold_lead_id, source, talked_at, owner_caller_id, created_at)
SELECT DISTINCT ON (l.client_lead_id)
       l.client_lead_id, l.id, 'cold', l.last_call_at, l.owner_caller_id, coalesce(l.last_call_at, now())
  FROM cold_leads l
 WHERE l.status = 'warm' AND l.client_lead_id IS NOT NULL
 ORDER BY l.client_lead_id, l.last_call_at DESC NULLS LAST
ON CONFLICT (client_lead_id) WHERE client_lead_id IS NOT NULL DO NOTHING;

-- ─── 7. Práva ────────────────────────────────────────────────────────────────
-- Role adminu bez DDL (R-165). Klientský prostor, Workspace ani tým Warm Calls nevidí.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON warm_lists, warm_leads, warm_calls TO admin_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON warm_lists, warm_leads, warm_calls FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.warm_forget_client_lead() FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON warm_lists, warm_leads, warm_calls FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.warm_forget_client_lead() FROM authenticated';
  END IF;
END
$$;
