-- 152 · Shrnutí po schůzce pro klienta (KP21, R-162, D-K26)
--
-- Po schůzce ve ZakazIQ Voice (R-151) nebo po konzultaci z kalendáře (R-126)
-- si Kryštof připraví shrnutí pro klienta: o čem byla řeč, na čem jsme se
-- domluvili, co udělám já, co uděláte vy, co zůstalo otevřené. Návrh dělá AI
-- jen z přepisu (každý bod s citací, kterou server ověří); u konzultace bez
-- nahrávky se píše ručně z osnovy. Odešle se jedním klepnutím: e-mail
-- z krystof@vizeon.cz, stejný text jako zpráva v chatu zakázky a podle výběru
-- položky Procesu (klient je potvrdí „Ano, chci").
--
-- Tabulka je jen v `public`: nesou se v ní poznámky jen pro Kryštofa
-- (`internal_notes`), ty do klientského prostoru nikdy nejdou. Klient vidí
-- jen odeslanou zprávu v chatu. `portal_app` na ní žádné právo nemá.
--
-- Stav: draft (rozpracováno) → sending (15 s na „Zpět", pak se odešle)
-- → sent. Retence 3 roky od odeslání (od vytvoření u neodeslaného).
--
-- Vyžaduje 001 (consultation_slots), 093 (projects v portal), 139 (voice_meetings).
-- Aditivní a idempotentní. Na produkci až se souhlasem Kryštofa.

CREATE TABLE IF NOT EXISTS public.meeting_summaries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id        uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  source            text NOT NULL CHECK (source IN ('voice', 'consultation', 'manual')),
  voice_meeting_id  uuid REFERENCES public.voice_meetings(id) ON DELETE SET NULL,
  consultation_id   uuid REFERENCES public.consultation_slots(id) ON DELETE SET NULL,
  -- Kdy schůzka byla (do e-mailu a do věty „Schůzka z 3. prosince").
  meeting_at        timestamptz,
  subject           text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 1 AND 160),
  intro             text NOT NULL DEFAULT '' CHECK (char_length(intro) <= 2000),
  agreements        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(agreements) = 'array'),
  my_steps          jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(my_steps) = 'array'),
  client_steps      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(client_steps) = 'array'),
  open_questions    jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(open_questions) = 'array'),
  -- Jen pro Kryštofa: do e-mailu ani do chatu nikdy.
  internal_notes    jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(internal_notes) = 'array'),
  -- Pořadí bodů „co udělám já", které se po odeslání založí jako položky Procesu.
  item_picks        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(item_picks) = 'array'),
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'sent')),
  send_at           timestamptz,
  sent_at           timestamptz,
  -- Komu e-mail odešel (počet) a kolik členů klienta je.
  recipients        integer CHECK (recipients IS NULL OR recipients >= 0),
  emails_sent       integer CHECK (emails_sent IS NULL OR emails_sent >= 0),
  message_id        uuid,
  item_ids          jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(item_ids) = 'array'),
  -- Proč se odeslání nepovedlo (jen věta pro Kryštofa, bez údajů klienta).
  send_error        text CHECK (send_error IS NULL OR char_length(send_error) <= 300),
  -- Kolik bodů od AI server vyřadil, protože v přepisu nemají oporu.
  dropped           integer NOT NULL DEFAULT 0 CHECK (dropped >= 0),
  model             text,
  cost_usd          numeric(10, 6) NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
  CHECK (status <> 'sending' OR send_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS meeting_summaries_project_idx ON public.meeting_summaries (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS meeting_summaries_open_idx ON public.meeting_summaries (status, send_at) WHERE status <> 'sent';
-- Ze schůzky a z konzultace nejvýš jedno shrnutí (opakované klepnutí vrátí to první).
CREATE UNIQUE INDEX IF NOT EXISTS meeting_summaries_meeting_uniq
  ON public.meeting_summaries (voice_meeting_id) WHERE voice_meeting_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS meeting_summaries_consultation_uniq
  ON public.meeting_summaries (consultation_id) WHERE consultation_id IS NOT NULL;

-- Retence: 3 roky od odeslání, neodeslané 3 roky od vytvoření. Volá ji denní
-- cron `client-retention`. Vrací počet smazaných řádků.
CREATE OR REPLACE FUNCTION public.purge_meeting_summaries(p_years integer DEFAULT 3)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  n integer;
BEGIN
  IF p_years IS NULL OR p_years < 1 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.meeting_summaries
   WHERE coalesce(sent_at, created_at) < now() - make_interval(years => p_years);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;

REVOKE ALL ON public.meeting_summaries FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_meeting_summaries(integer) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_summaries TO admin_app;
    GRANT EXECUTE ON FUNCTION public.purge_meeting_summaries(integer) TO admin_app;
  END IF;
END $$;
