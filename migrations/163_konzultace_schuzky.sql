-- Migrace 163: konzultace z klientského prostoru jako normální schůzka (R-177, D-S5, sezení SC04)
--
-- Konzultaci si klient dál rezervuje, přesouvá a ruší sám podle R-126 (jen ve volnu,
-- změna nejpozději 24 hodin předem; `portal.*_consultation`, migrace 123 a 144).
-- Nově je to plnohodnotná schůzka: Meet, host, pozvánka s `.ics` a odkazem na účast
-- a připomínky z `meeting_reminders` zakládá služba schůzek (`lib/admin/meetings/`).
-- Admin konzultaci posune i zruší **mimo pravidla klienta** (je to jeho kalendář),
-- kolize hlídá databáze stejně jako u ostatních událostí.
--
-- Co migrace dělá:
--  1. `admin_slot_ensure_event` (tělo z 123): kontakt v Hovorech se použije otevřený
--     kontakt zakázky (D-S8, jeden lead na kontakt), nový jen tam, kde žádný není;
--     typ příští akce `meeting` (telefon `call`); událost dostane `source = 'prostor'`
--     a hlavní kontakt;
--  2. `admin_consultation_move` — přesun adminem: rezervace, událost i kontakt
--     v Hovorech jedním příkazem pod zámkem rezervací, bez lhůty 24 h a bez počítání
--     přesunů klienta;
--  3. `admin_consultation_cancel` — zrušení adminem: zápis do `consultation_cancellations`
--     (limity klienta, R-156) se snímkem rezervace pro „Zpět" a smazání rezervace.
--     Událost a kontakt v Hovorech ruší služba (`cancelMeeting`, D-S6: lead zůstává);
--  4. `admin_consultation_restore` — „Zpět" po zrušení adminem (do 10 minut);
--  5. `consultation_cancel` (zrušení klientem, tělo z 123): kontakt v Hovorech se už
--     nemaže, dostane příští akci „Domluvit nový termín" (D-S6).
--
-- Snímek rezervace (`consultation_cancellations.slot`) nese téma a e-mail klienta, proto
-- žije nejvýš hodinu: starší vynuluje minutový spouštěč a každé další zrušení (DECISIONS #079).
--
-- Vyžaduje 105, 115, 123, 144 a 162. Aditivní a idempotentní; jde s nasazením kódu SC04
-- nebo po něm (kód běží i bez ní, jen konzultaci admin nepřesune).

-- ─── 0. Snímek zrušené konzultace pro „Zpět" ─────────────────────────────────
ALTER TABLE public.consultation_cancellations ADD COLUMN IF NOT EXISTS slot jsonb;
ALTER TABLE public.consultation_cancellations ADD COLUMN IF NOT EXISTS event_id uuid;
CREATE INDEX IF NOT EXISTS consultation_cancellations_event_idx
  ON public.consultation_cancellations (event_id, cancelled_at)
  WHERE slot IS NOT NULL;

-- ─── 1. Událost a kontakt v Hovorech k rezervaci ─────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_slot_ensure_event(p_slot uuid) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  s record;
  p record;
  v_event uuid;
  v_lead uuid;
  v_contact uuid;
  v_action text;
  v_type text;
BEGIN
  SELECT id, project_id, scheduled_at, client_wish, client_email, contact_id, calendar_event_id,
         duration_minutes, booked_via, channel
  INTO s FROM public.consultation_slots WHERE id = p_slot FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rezervace nenalezena.';
  END IF;
  IF s.calendar_event_id IS NOT NULL THEN
    RETURN s.calendar_event_id;
  END IF;

  SELECT client_name, client_phone, client_email, contact_id, lead_origin
  INTO p FROM public.projects WHERE id = s.project_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Zakázka rezervace nenalezena.';
  END IF;

  v_contact := COALESCE(s.contact_id, p.contact_id);
  v_action := CASE WHEN s.booked_via = 'prostor' THEN 'Konzultace z klientského prostoru'
                   ELSE 'Konzultace domluvená z portálu' END;
  v_type := CASE WHEN s.channel = 'phone' THEN 'call' ELSE 'meeting' END;

  INSERT INTO public.calendar_events
    (title, description, starts_at, ends_at, event_type, project_id, lead_origin, consultation_slot_id,
     source, contact_id)
  VALUES
    ('Konzultace: ' || p.client_name, s.client_wish, s.scheduled_at,
     s.scheduled_at + make_interval(mins => COALESCE(s.duration_minutes, 60)), 'manual',
     s.project_id, COALESCE(p.lead_origin, 'vizeon'), s.id, 'prostor', v_contact)
  RETURNING id INTO v_event;

  -- Jeden kontakt v Hovorech na kontakt (D-S8): otevřený se použije, nový jen bez něj.
  IF v_contact IS NOT NULL THEN
    SELECT l.id INTO v_lead FROM public.client_leads l
     WHERE l.contact_id = v_contact AND l.lead_status NOT IN ('converted', 'lost')
     ORDER BY l.created_at DESC
     LIMIT 1
     FOR UPDATE;
  END IF;

  IF v_lead IS NOT NULL THEN
    -- Kontakt smí mít jednu spárovanou událost (migrace 051): starou odpojit.
    UPDATE public.calendar_events SET lead_id = NULL WHERE lead_id = v_lead;
    UPDATE public.client_leads
       SET calendar_event_id = v_event,
           next_action = v_action,
           next_action_type = v_type,
           next_action_date = (s.scheduled_at AT TIME ZONE 'Europe/Prague')::date,
           next_action_time = (s.scheduled_at AT TIME ZONE 'Europe/Prague')::time,
           reminder_day_before_sent = false,
           reminder_2h_before_sent = false,
           updated_at = now()
     WHERE id = v_lead;
  ELSE
    INSERT INTO public.client_leads
      (company_name, contact_name, phone, email, lead_status,
       next_action, next_action_date, next_action_time, next_action_type,
       calendar_event_id, contact_id)
    VALUES
      (p.client_name, NULL, p.client_phone, COALESCE(s.client_email, p.client_email), 'hot',
       v_action,
       (s.scheduled_at AT TIME ZONE 'Europe/Prague')::date,
       (s.scheduled_at AT TIME ZONE 'Europe/Prague')::time,
       v_type, v_event, v_contact)
    RETURNING id INTO v_lead;
  END IF;

  UPDATE public.calendar_events SET lead_id = v_lead WHERE id = v_event;
  UPDATE public.consultation_slots
  SET calendar_event_id = v_event,
      contact_id = COALESCE(contact_id, p.contact_id)
  WHERE id = s.id;

  RETURN v_event;
END;
$$;

-- ─── 2. Přesun adminem ───────────────────────────────────────────────────────
-- Bez lhůty 24 h, bez volna a bez počítání přesunů klienta. Délka zůstává (podle
-- události, jinak podle rezervace). Kolizi s jinou událostí nebo konzultací hlásí
-- guard z migrace 105 kódem 23P01. Zámek je tentýž jako u rezervace klientem, takže
-- se přesun a souběžná rezervace nepotkají.
CREATE OR REPLACE FUNCTION public.admin_consultation_move(p_slot uuid, p_starts_at timestamptz)
RETURNS TABLE (
  moved_event_id uuid,
  moved_event_type text,
  previous_starts_at timestamptz,
  new_starts_at timestamptz,
  new_ends_at timestamptz,
  moved_meet_url text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_event uuid;
  v_old timestamptz;
  v_minutes integer;
  v_event_minutes integer;
BEGIN
  IF p_starts_at IS NULL THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.consultation_book'));

  SELECT cs.calendar_event_id, cs.scheduled_at, COALESCE(cs.duration_minutes, 60)
    INTO v_event, v_old, v_minutes
    FROM public.consultation_slots cs WHERE cs.id = p_slot FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_event IS NOT NULL THEN
    SELECT round(extract(epoch FROM (e.ends_at - e.starts_at)) / 60)::integer INTO v_event_minutes
      FROM public.calendar_events e WHERE e.id = v_event FOR UPDATE;
    v_minutes := COALESCE(v_event_minutes, v_minutes);
  END IF;

  IF p_starts_at IS DISTINCT FROM v_old THEN
    UPDATE public.consultation_slots cs
       SET scheduled_at = p_starts_at,
           reminder_day_before_sent = false,
           reminder_2h_before_sent = false
     WHERE cs.id = p_slot;

    IF v_event IS NOT NULL THEN
      UPDATE public.calendar_events e
         SET starts_at = p_starts_at,
             ends_at = p_starts_at + make_interval(mins => v_minutes)
       WHERE e.id = v_event;

      UPDATE public.client_leads l
         SET next_action_date = (p_starts_at AT TIME ZONE 'Europe/Prague')::date,
             next_action_time = (p_starts_at AT TIME ZONE 'Europe/Prague')::time,
             reminder_day_before_sent = false,
             reminder_2h_before_sent = false,
             updated_at = now()
       WHERE l.calendar_event_id = v_event;
    END IF;
  END IF;

  RETURN QUERY
    SELECT e.id, e.event_type, v_old, e.starts_at, e.ends_at, e.meet_url
      FROM public.calendar_events e WHERE e.id = v_event;
END;
$$;

-- ─── 3. Zrušení adminem ──────────────────────────────────────────────────────
-- Jen rezervace: zápis do `consultation_cancellations` (strop rezervací a přesunů
-- klienta z R-156 platí i po zrušení adminem) se snímkem pro „Zpět" a smazání.
-- Událost, hosty a kontakt v Hovorech řeší `cancelMeeting` ve stejné transakci.
-- Vrací id záznamu zrušení; rezervace, která už neexistuje, vrátí NULL.
CREATE OR REPLACE FUNCTION public.admin_consultation_cancel(p_slot uuid) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  s public.consultation_slots%ROWTYPE;
  v_id uuid;
BEGIN
  SELECT cs.* INTO s FROM public.consultation_slots cs WHERE cs.id = p_slot FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  DELETE FROM public.consultation_cancellations WHERE cancelled_at < now() - interval '1 day';
  UPDATE public.consultation_cancellations
     SET slot = NULL
   WHERE slot IS NOT NULL AND cancelled_at < now() - interval '1 hour';

  INSERT INTO public.consultation_cancellations (project_id, move_count, slot, event_id)
  VALUES (s.project_id, s.move_count, to_jsonb(s), s.calendar_event_id)
  RETURNING id INTO v_id;

  DELETE FROM public.consultation_slots cs WHERE cs.id = p_slot;
  RETURN v_id;
END;
$$;

-- ─── 4. „Zpět" po zrušení adminem ────────────────────────────────────────────
-- Volá se až po obnovení události (stejné id). Rezervace se vrátí se stejným id,
-- tématem, členem a počtem přesunů; klient ji zase uvidí (trigger projekce z 123).
-- Bez snímku mladšího deseti minut nedělá nic a vrátí NULL.
CREATE OR REPLACE FUNCTION public.admin_consultation_restore(p_event uuid) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  c record;
  v_slot uuid;
BEGIN
  SELECT cc.id, cc.slot INTO c
    FROM public.consultation_cancellations cc
   WHERE cc.event_id = p_event AND cc.slot IS NOT NULL
     AND cc.cancelled_at > now() - interval '10 minutes'
   ORDER BY cc.cancelled_at DESC
   LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.consultation_slots
  SELECT * FROM jsonb_populate_record(NULL::public.consultation_slots, c.slot)
  RETURNING id INTO v_slot;

  UPDATE public.calendar_events e
     SET consultation_slot_id = v_slot,
         project_id = COALESCE(e.project_id, (c.slot ->> 'project_id')::uuid)
   WHERE e.id = p_event;

  DELETE FROM public.consultation_cancellations WHERE id = c.id;
  RETURN v_slot;
END;
$$;

-- ─── 5. Zrušení klientem: kontakt v Hovorech zůstává (D-S6) ──────────────────
-- Tělo z 123; místo DELETE z `client_leads` jen nová příští akce. Lhůtu 24 h
-- a limity dál hlídá `portal.cancel_consultation` (123, 144).
CREATE OR REPLACE FUNCTION public.consultation_cancel(p_slot uuid) RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_event uuid;
  v_google text;
BEGIN
  SELECT cs.calendar_event_id INTO v_event FROM public.consultation_slots cs WHERE cs.id = p_slot FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_event IS NOT NULL THEN
    SELECT e.google_event_id INTO v_google FROM public.calendar_events e WHERE e.id = v_event;
    UPDATE public.client_leads l
       SET next_action = 'Domluvit nový termín',
           next_action_type = 'call',
           next_action_date = NULL,
           next_action_time = NULL,
           reminder_day_before_sent = false,
           reminder_2h_before_sent = false,
           updated_at = now()
     WHERE l.calendar_event_id = v_event
        OR l.id = (SELECT e.lead_id FROM public.calendar_events e WHERE e.id = v_event);
    DELETE FROM public.calendar_events e WHERE e.id = v_event;
  END IF;
  DELETE FROM public.consultation_slots cs WHERE cs.id = p_slot;
  RETURN v_google;
END;
$$;

-- ─── 6. Práva ───────────────────────────────────────────────────────────────
-- Funkce adminu jen pro vlastníka a `admin_app` (R-165); klient (`portal_app`)
-- je nedostane, mění konzultace jen přes `portal.*_consultation`.
REVOKE ALL ON FUNCTION public.admin_consultation_move(uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_consultation_cancel(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_consultation_restore(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consultation_cancel(uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT EXECUTE ON FUNCTION public.admin_consultation_move(uuid, timestamptz) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.admin_consultation_cancel(uuid) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.admin_consultation_restore(uuid) TO admin_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.consultation_cancellations TO admin_app;
  END IF;
END
$$;
