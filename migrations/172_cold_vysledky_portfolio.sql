-- Migrace 172: nové výsledky hovoru v cold callingu a portfolio e-mailem (R-187)
--
-- Volací režim má od R-187 výsledky Zavolat jindy, Warm call, Schůzka, Nezájem,
-- Nemá cenu volat (web bez chyb) a Nevolat. Nezvedl, Zavolat znovu a Špatné
-- číslo z tlačítek zmizely; staré hovory a firmy s nimi zůstávají beze změny.
--
-- Co migrace dělá:
--  1. stav firmy `later` (Zavolat jindy: firma čeká mimo frontu, dokud ji
--     Kryštof sám nevrátí) a `no_point` (Nemá cenu volat, web bez chyb);
--  2. tytéž hodnoty jako výsledek hovoru v `cold_calls.outcome`;
--  3. `cold_leads.portfolio_sent_at` — kdy firmě naposledy odešlo portfolio e-mailem;
--  4. souhrn pro retenci počítá Zavolat jindy jako nedovoláno (jako Nezvedl)
--     a retence maže po 12 měsících i Nemá cenu volat (jako Nezájem).
--
-- CHECK se mění smazáním a novým založením (pojmenovaný Postgresem podle
-- sloupce). Rozšíření seznamu nic nezneplatní, starý build nové hodnoty nezapíše.
-- Idempotentní.

-- ─── 1. a 2. Nové hodnoty ────────────────────────────────────────────────────
ALTER TABLE cold_leads DROP CONSTRAINT IF EXISTS cold_leads_status_check;
ALTER TABLE cold_leads ADD CONSTRAINT cold_leads_status_check CHECK (status IN (
  'new', 'no_answer', 'callback', 'later', 'warm', 'meeting', 'won',
  'not_interested', 'no_point', 'bad_number', 'do_not_call', 'gave_up'));

ALTER TABLE cold_calls DROP CONSTRAINT IF EXISTS cold_calls_outcome_check;
ALTER TABLE cold_calls ADD CONSTRAINT cold_calls_outcome_check CHECK (outcome IN (
  'no_answer', 'bad_number', 'not_interested', 'callback', 'later', 'no_point',
  'warm', 'meeting', 'do_not_call'));

-- Výpis Zavolat jindy: nejdéle čekající nahoře.
CREATE INDEX IF NOT EXISTS cold_leads_later_idx ON cold_leads (last_call_at) WHERE status = 'later';

-- ─── 3. Odeslané portfolio ───────────────────────────────────────────────────
ALTER TABLE cold_leads ADD COLUMN IF NOT EXISTS portfolio_sent_at timestamptz;

-- ─── 4. Souhrn a retence (těla z migrace 167, změněné jen seznamy výsledků) ──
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
         count(*), count(*) FILTER (WHERE c.outcome NOT IN ('no_answer', 'bad_number', 'later'))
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
             EXISTS (SELECT 1 FROM cold_calls c WHERE c.lead_id = l.id AND c.outcome NOT IN ('no_answer', 'bad_number', 'later')) AS reached,
             EXISTS (SELECT 1 FROM cold_calls c WHERE c.lead_id = l.id AND c.outcome IN ('warm', 'meeting')) AS warm
        FROM cold_leads l WHERE l.id = ANY(p_ids) AND l.anonymized_at IS NULL
    ) f
   GROUP BY 1, 3, 4, 5
  HAVING count(*) FILTER (WHERE f.dialed) > 0 OR count(*) FILTER (WHERE f.meeting_booked_at IS NOT NULL) > 0;
END
$$;
REVOKE ALL ON FUNCTION public.cold_archive_leads(uuid[]) FROM PUBLIC;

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
   WHERE status IN ('not_interested', 'gave_up', 'bad_number', 'no_point', 'do_not_call')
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

-- Práva z migrace 167 platí dál (CREATE OR REPLACE je nemění); `admin_app`
-- má na `cold_leads` a `cold_calls` celé SELECT, INSERT, UPDATE, DELETE z 165.
