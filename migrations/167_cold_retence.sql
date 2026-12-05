-- Migrace 167: retence cold callingu (R-179, plán docs/admin/COLDCALLING-PLAN.md oddíl 10, sezení CC06)
--
-- Obvolávané firmy jsou často OSVČ, tedy jméno a telefon člověka. Firma, která
-- nemá zájem, se vzdala nebo má nefunkční číslo, se po 12 měsících od posledního
-- hovoru smaže i s hovory. Ze stavu Nevolat zůstane jen telefon, aby ji další
-- import znovu nenabídl k volání.
--
-- Čísla v Přehledu se počítají z hovorů. Aby po smazání nezmizela, přičtou se
-- hovory i firmy předtím do měsíčního souhrnu `cold_stats_monthly` (rozhodnutí
-- Kryštofa 2026-12-05). Souhrn nenese nic o člověku: měsíc, obor, volající,
-- seznam, den v týdnu, hodina a počty.
--
-- Co migrace dělá:
--  1. `cold_stats_monthly` — měsíční souhrn smazaných firem; řádek `calls` drží hovory
--     podle dne a hodiny (mřížka nejlepšího času), řádek `firms` firmy a schůzky;
--  2. `cold_leads.anonymized_at` — značka firmy, ze které zůstal jen telefon;
--  3. `cold_archive_leads(ids)` — přičtení firem do souhrnu před smazáním;
--  4. `purge_cold_retention(p_months)` pro denní cron `client-retention` (R-006);
--  5. `admin_erase_cold_for_contact(contact)` pro výmaz na žádost (Kontakty ›
--     Smazat na žádost): firma pryč úplně, i telefon (rozhodnutí Kryštofa 2026-12-05);
--  6. práva pro `admin_app` (R-165).
--
-- Aditivní a idempotentní. Starý kód nové sloupce ani tabulku nečte.

-- ─── 1. Měsíční souhrn ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cold_stats_monthly (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- První den měsíce v Praze, kdy firma naposledy volala (`firms`) nebo kdy hovor proběhl (`calls`).
  month           date        NOT NULL,
  kind            text        NOT NULL CHECK (kind IN ('calls', 'firms')),
  industry_key    text        CHECK (industry_key IS NULL OR char_length(industry_key) <= 80),
  caller_id       uuid        REFERENCES cold_callers(id) ON DELETE SET NULL,
  list_id         uuid        REFERENCES cold_lists(id) ON DELETE SET NULL,
  -- Jen u `calls`: den v týdnu 1 = pondělí … 7 = neděle a hodina, obojí v Praze.
  weekday         smallint    CHECK (weekday IS NULL OR weekday BETWEEN 1 AND 7),
  hour            smallint    CHECK (hour IS NULL OR hour BETWEEN 0 AND 23),
  calls           integer     NOT NULL DEFAULT 0 CHECK (calls >= 0),
  reached         integer     NOT NULL DEFAULT 0 CHECK (reached >= 0),
  firms           integer     NOT NULL DEFAULT 0 CHECK (firms >= 0),
  reached_firms   integer     NOT NULL DEFAULT 0 CHECK (reached_firms >= 0),
  warm_firms      integer     NOT NULL DEFAULT 0 CHECK (warm_firms >= 0),
  meetings        integer     NOT NULL DEFAULT 0 CHECK (meetings >= 0),
  held            integer     NOT NULL DEFAULT 0 CHECK (held >= 0),
  no_show         integer     NOT NULL DEFAULT 0 CHECK (no_show >= 0),
  cancelled       integer     NOT NULL DEFAULT 0 CHECK (cancelled >= 0),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cold_stats_monthly_month_idx ON cold_stats_monthly (month);

-- ─── 2. Firma, ze které zůstal jen telefon ───────────────────────────────────
ALTER TABLE cold_leads ADD COLUMN IF NOT EXISTS anonymized_at timestamptz;

-- ─── 3. Přičtení do souhrnu ──────────────────────────────────────────────────
-- Společné pro retenci i výmaz na žádost: než firma zmizí, její hovory a výsledek
-- se přičtou do souhrnu, takže Přehled za „Vše" ukazuje pořád stejná čísla.
CREATE OR REPLACE FUNCTION public.cold_archive_leads(p_ids uuid[])
RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RETURN;
  END IF;

  -- Hovory podle měsíce, dne a hodiny v Praze. Obor a volající z doby hovoru, seznam z firmy.
  INSERT INTO cold_stats_monthly (month, kind, industry_key, caller_id, list_id, weekday, hour, calls, reached)
  SELECT date_trunc('month', c.called_at AT TIME ZONE 'Europe/Prague')::date, 'calls',
         coalesce(c.industry_key, l.industry_key), c.caller_id, l.list_id,
         extract(isodow FROM c.called_at AT TIME ZONE 'Europe/Prague')::smallint,
         extract(hour FROM c.called_at AT TIME ZONE 'Europe/Prague')::smallint,
         count(*), count(*) FILTER (WHERE c.outcome NOT IN ('no_answer', 'bad_number'))
    FROM cold_calls c JOIN cold_leads l ON l.id = c.lead_id
   WHERE l.id = ANY(p_ids)
   GROUP BY 1, 3, 4, 5, 6, 7;

  -- Firmy a schůzky: firma jednou, v měsíci posledního hovoru, s oborem, vlastníkem a seznamem firmy.
  INSERT INTO cold_stats_monthly (month, kind, industry_key, caller_id, list_id,
                                  firms, reached_firms, warm_firms, meetings, held, no_show, cancelled)
  SELECT date_trunc('month', coalesce(f.last_call_at, f.created_at) AT TIME ZONE 'Europe/Prague')::date, 'firms',
         f.industry_key, f.owner_caller_id, f.list_id,
         count(*) FILTER (WHERE f.dialed), count(*) FILTER (WHERE f.reached), count(*) FILTER (WHERE f.warm),
         count(*) FILTER (WHERE f.meeting_booked_at IS NOT NULL),
         count(*) FILTER (WHERE f.meeting_outcome = 'held'),
         count(*) FILTER (WHERE f.meeting_outcome = 'no_show'),
         count(*) FILTER (WHERE f.meeting_outcome = 'cancelled')
    FROM (
      SELECT l.last_call_at, l.created_at, l.industry_key, l.owner_caller_id, l.list_id,
             l.meeting_booked_at, l.meeting_outcome,
             EXISTS (SELECT 1 FROM cold_calls c WHERE c.lead_id = l.id) AS dialed,
             EXISTS (SELECT 1 FROM cold_calls c WHERE c.lead_id = l.id AND c.outcome NOT IN ('no_answer', 'bad_number')) AS reached,
             EXISTS (SELECT 1 FROM cold_calls c WHERE c.lead_id = l.id AND c.outcome IN ('warm', 'meeting')) AS warm
        FROM cold_leads l WHERE l.id = ANY(p_ids) AND l.anonymized_at IS NULL
    ) f
   GROUP BY 1, 3, 4, 5
  HAVING count(*) FILTER (WHERE f.dialed) > 0 OR count(*) FILTER (WHERE f.meeting_booked_at IS NOT NULL) > 0;
END
$$;
REVOKE ALL ON FUNCTION public.cold_archive_leads(uuid[]) FROM PUBLIC;

-- ─── 4. Retence ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.purge_cold_retention(p_months integer DEFAULT 12)
RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  v_cutoff timestamptz := now() - make_interval(months => p_months);
  v_ids uuid[];
  v_keep uuid[];
  n_deleted integer := 0;
  n_kept integer := 0;
BEGIN
  SELECT coalesce(array_agg(id), '{}'),
         coalesce(array_agg(id) FILTER (WHERE status = 'do_not_call'), '{}')
    INTO v_ids, v_keep
    FROM cold_leads
   WHERE status IN ('not_interested', 'gave_up', 'bad_number', 'do_not_call')
     AND anonymized_at IS NULL
     -- Poslední hovor nebo výsledek schůzky; firma bez hovoru podle importu.
     AND coalesce(greatest(last_call_at, meeting_outcome_at), created_at) < v_cutoff;

  IF cardinality(v_ids) = 0 THEN
    RETURN jsonb_build_object('deleted', 0, 'kept_phone', 0);
  END IF;

  PERFORM public.cold_archive_leads(v_ids);

  -- Nevolat: jen telefon, aby ho import přeskočil (D-C2). Hovory pryč.
  DELETE FROM cold_calls WHERE lead_id = ANY(v_keep);
  UPDATE cold_leads SET
    company = 'Smazaná firma', contact_name = NULL, email = NULL, website = NULL, ico = NULL, city = NULL,
    industry = NULL, industry_key = NULL, note = NULL, list_id = NULL, owner_caller_id = NULL,
    next_call_at = NULL, last_outcome = NULL, contact_id = NULL, client_lead_id = NULL,
    meeting_booked_at = NULL, meeting_at = NULL, meeting_event_id = NULL, meeting_outcome = NULL,
    meeting_outcome_at = NULL, won_project_id = NULL, attempts = 0,
    anonymized_at = now(), updated_at = now()
   WHERE id = ANY(v_keep);
  GET DIAGNOSTICS n_kept = ROW_COUNT;

  -- Ostatní celé, hovory kaskádou.
  DELETE FROM cold_leads WHERE id = ANY(v_ids) AND NOT (id = ANY(v_keep));
  GET DIAGNOSTICS n_deleted = ROW_COUNT;

  RETURN jsonb_build_object('deleted', n_deleted, 'kept_phone', n_kept);
END
$$;
REVOKE ALL ON FUNCTION public.purge_cold_retention(integer) FROM PUBLIC;

-- ─── 5. Výmaz na žádost ──────────────────────────────────────────────────────
-- Firma z cold callingu patřící kontaktu: podle vazby na kontakt nebo jeho Hovory,
-- podle telefonu a e-mailu kontaktu i sloučených. Maže se celá, i stav Nevolat
-- (rozhodnutí Kryštofa 2026-12-05). Volá se v jedné transakci před
-- `admin_erase_contact`, dokud vazby na kontakt a Hovory ještě existují.
CREATE OR REPLACE FUNCTION public.admin_erase_cold_for_contact(p_contact uuid)
RETURNS integer
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  v_root uuid;
  v_ids uuid[];
  v_emails text[];
  v_phones text[];
  v_cold uuid[];
  n integer;
BEGIN
  SELECT coalesce(merged_into, id) INTO v_root FROM contacts WHERE id = p_contact;
  IF v_root IS NULL THEN
    RETURN 0;
  END IF;
  SELECT array_agg(id),
         coalesce(array_agg(DISTINCT lower(email)) FILTER (WHERE email IS NOT NULL AND email <> ''), '{}'),
         coalesce(array_agg(DISTINCT phone) FILTER (WHERE phone IS NOT NULL AND phone <> ''), '{}')
    INTO v_ids, v_emails, v_phones
    FROM contacts WHERE id = v_root OR merged_into = v_root;

  SELECT coalesce(array_agg(id), '{}') INTO v_cold FROM cold_leads
   WHERE contact_id = ANY(v_ids) OR phone = ANY(v_phones) OR lower(email) = ANY(v_emails)
      OR client_lead_id IN (SELECT id FROM client_leads
                             WHERE contact_id = ANY(v_ids) OR lower(email) = ANY(v_emails) OR phone = ANY(v_phones));

  PERFORM public.cold_archive_leads(v_cold);
  DELETE FROM cold_leads WHERE id = ANY(v_cold);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
REVOKE ALL ON FUNCTION public.admin_erase_cold_for_contact(uuid) FROM PUBLIC;

-- ─── 6. Práva ───────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, DELETE ON cold_stats_monthly TO admin_app;
    GRANT EXECUTE ON FUNCTION public.cold_archive_leads(uuid[]) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.purge_cold_retention(integer) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.admin_erase_cold_for_contact(uuid) TO admin_app;
  END IF;
END
$$;
