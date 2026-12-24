-- 206 · Tým: volno pro klienty člověka z týmu a konzultace z /klient (R-214, TM08 bod 3, D-T14)
--
-- Když si klient v /klient domluví konzultaci u zakázky přidělené člověku
-- z týmu, jde do volna toho člověka. Bez jeho volna zůstává Kryštofovo.
--
--   1. client_availability.member_id — čí volno to je (NULL = Kryštof).
--      consultation_slots.team_member_id — u koho je konzultace (NULL = Kryštof).
--   2. Volno a volné časy podle člověka: client_availability_occurrences(…, p_member)
--      a consultation_free_slots_of(p_member, …). Dosavadní funkce bez člověka
--      vracejí jen Kryštofovo (admin, /p, rezervace z webů beze změny chování).
--      Kryštofovy volné časy už neberou schůzky a konzultace týmu jako obsazené
--      (shodně s hlídači kolizí z 202).
--   3. consultation_owner(projekt) — komu konzultace z /klient připadne: přidělenému
--      aktivnímu člověku, který má platné volno; jinak NULL (Kryštof).
--   4. Rezervace, přesun a zrušení: consultation_book (jen booked_via = 'prostor'),
--      consultation_move, admin_slot_ensure_event (událost člověka: organizer_member_id,
--      bez kontaktu v Hovorech), hlídače kolizí.
--   5. Schůzky člověka (team.move_meeting, team.cancel_meeting) posouvají a ruší
--      i konzultaci, kterou nese událost. team.set_consultation_meet zapíše Meet
--      založený v Googlu člověka (admin_app událost týmu měnit nesmí, 202).
--   6. Volno člověka v /tym: team.my_availability, team.add_availability,
--      team.remove_availability, team.restore_availability.
--   7. Klient: portal.free_consultation_slots_for(projekt, od, do) a
--      portal.team_consultation_slots(od, do) pro přehled a kalendář.
--   8. Zvonek v /tym: druhy consultation_*.
--
-- Vyžaduje 123, 144, 163, 184, 195–205. Aditivní a idempotentní. Práva pro
-- portal_app a team_app dává sama (seznamy v portal-grants.sql a team-grants.sql
-- je mají pro nové založení rolí).

-- --------------------------------------------------------------- 1. Sloupce

ALTER TABLE public.client_availability ADD COLUMN IF NOT EXISTS member_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_availability_member_fkey') THEN
    ALTER TABLE public.client_availability ADD CONSTRAINT client_availability_member_fkey
      FOREIGN KEY (member_id) REFERENCES team.members(id) ON DELETE CASCADE;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS client_availability_member_idx ON public.client_availability (member_id, day)
  WHERE member_id IS NOT NULL;

ALTER TABLE public.consultation_slots ADD COLUMN IF NOT EXISTS team_member_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'consultation_slots_team_member_fkey') THEN
    ALTER TABLE public.consultation_slots ADD CONSTRAINT consultation_slots_team_member_fkey
      FOREIGN KEY (team_member_id) REFERENCES team.members(id) ON DELETE SET NULL;
  END IF;
END $$;
-- Jeden začátek na diář: dřív globálně (002), teď zvlášť Kryštof a každý člověk.
CREATE UNIQUE INDEX IF NOT EXISTS consultation_slots_owner_time_key
  ON public.consultation_slots ((COALESCE(team_member_id, '00000000-0000-0000-0000-000000000000'::uuid)), scheduled_at);
ALTER TABLE public.consultation_slots DROP CONSTRAINT IF EXISTS consultation_slots_scheduled_at_key;

CREATE INDEX IF NOT EXISTS consultation_slots_team_member_idx ON public.consultation_slots (team_member_id, scheduled_at)
  WHERE team_member_id IS NOT NULL;

-- --------------------------------------------------------------- 2. Volno a volné časy

CREATE OR REPLACE FUNCTION public.client_availability_occurrences(p_from date, p_to date, p_member uuid)
RETURNS TABLE (
  availability_id uuid,
  day date,
  starts_at timestamptz,
  ends_at timestamptz,
  slot_minutes integer,
  repeat_weekly boolean,
  repeat_until date
)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.id, d.day,
         (d.day + a.start_time) AT TIME ZONE 'Europe/Prague',
         (d.day + a.end_time) AT TIME ZONE 'Europe/Prague',
         a.slot_minutes, a.repeat_weekly, a.repeat_until
  FROM (
    SELECT gs::date AS day
    FROM generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') AS gs
    WHERE p_to >= p_from AND p_to - p_from <= 400
  ) d
  JOIN public.client_availability a
    ON a.member_id IS NOT DISTINCT FROM p_member
   AND d.day >= a.day
   AND CASE WHEN a.repeat_weekly
            THEN (d.day - a.day) % 7 = 0 AND (a.repeat_until IS NULL OR d.day <= a.repeat_until)
            ELSE d.day = a.day END
   AND NOT (d.day = ANY (a.skip_days))
  ORDER BY 3
$$;

-- Bez člověka = Kryštofovo volno (kalendář adminu ho tak kreslí dál).
CREATE OR REPLACE FUNCTION public.client_availability_occurrences(p_from date, p_to date)
RETURNS TABLE (
  availability_id uuid,
  day date,
  starts_at timestamptz,
  ends_at timestamptz,
  slot_minutes integer,
  repeat_weekly boolean,
  repeat_until date
)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT * FROM public.client_availability_occurrences(p_from, p_to, NULL::uuid)
$$;

-- Volné časy člověka (NULL = Kryštof). Předstih 2 hodiny a horizont 92 dní
-- platí vždy. Obsazený čas: u Kryštofa jeho události, konzultace a plánované
-- hovory z Hovorů; u člověka jeho schůzky a konzultace (jeho konzultace má
-- vždy událost s organizer_member_id).
CREATE OR REPLACE FUNCTION public.consultation_free_slots_of(
  p_member uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_ignore_slot uuid DEFAULT NULL
) RETURNS TABLE (starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH bounds AS (
    SELECT GREATEST(p_from, now() + interval '2 hours') AS lo,
           LEAST(p_to, now() + interval '92 days') AS hi
  ),
  windows AS (
    SELECT o.starts_at AS w_start, o.ends_at AS w_end, o.slot_minutes
    FROM bounds b,
         public.client_availability_occurrences(
           ((b.lo AT TIME ZONE 'Europe/Prague')::date),
           ((b.hi AT TIME ZONE 'Europe/Prague')::date),
           p_member
         ) o
    WHERE b.lo < b.hi
  ),
  candidates AS (
    SELECT DISTINCT ON (gs) gs AS starts_at, gs + make_interval(mins => w.slot_minutes) AS ends_at
    FROM windows w,
         generate_series(w.w_start, w.w_end - make_interval(mins => w.slot_minutes),
                         make_interval(mins => w.slot_minutes)) AS gs
    ORDER BY gs, w.slot_minutes
  )
  SELECT c.starts_at, c.ends_at
  FROM candidates c, bounds b
  WHERE c.starts_at >= b.lo
    AND c.starts_at < b.hi
    AND NOT EXISTS (
      SELECT 1 FROM public.calendar_events e
      WHERE e.starts_at < c.ends_at AND e.ends_at > c.starts_at
        AND e.organizer_member_id IS NOT DISTINCT FROM p_member
        AND (p_ignore_slot IS NULL OR e.consultation_slot_id IS DISTINCT FROM p_ignore_slot)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.consultation_slots cs
      WHERE cs.id IS DISTINCT FROM p_ignore_slot
        AND cs.team_member_id IS NOT DISTINCT FROM p_member
        AND cs.scheduled_at < c.ends_at
        AND cs.scheduled_at + make_interval(mins => COALESCE(cs.duration_minutes, 60)) > c.starts_at
    )
    AND (p_member IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM public.client_leads l
      WHERE l.calendar_event_id IS NULL
        AND l.next_action_date IS NOT NULL
        AND l.next_action_time IS NOT NULL
        AND l.lead_status NOT IN ('converted', 'lost')
        AND l.next_action_date BETWEEN (c.starts_at AT TIME ZONE 'Europe/Prague')::date - 1
                                   AND (c.starts_at AT TIME ZONE 'Europe/Prague')::date
        AND (l.next_action_date + l.next_action_time) AT TIME ZONE 'Europe/Prague' < c.ends_at
        AND (l.next_action_date + l.next_action_time) AT TIME ZONE 'Europe/Prague' + interval '30 minutes' > c.starts_at
    ))
  ORDER BY c.starts_at
$$;

-- Dosavadní podpis = Kryštofovy volné časy (/p, rezervace z webů, admin).
CREATE OR REPLACE FUNCTION public.consultation_free_slots(
  p_from timestamptz,
  p_to timestamptz,
  p_ignore_slot uuid DEFAULT NULL
) RETURNS TABLE (starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT f.starts_at, f.ends_at FROM public.consultation_free_slots_of(NULL::uuid, p_from, p_to, p_ignore_slot) f
$$;

-- --------------------------------------------------------------- 3. Komu konzultace připadne

-- Přidělený aktivní člověk s volnem, které ještě neskončilo. Jinak NULL (Kryštof).
CREATE OR REPLACE FUNCTION public.consultation_owner(p_project uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT m.id
  FROM public.projects p
  JOIN team.members m ON m.id = p.team_member_id AND m.status = 'active'
  WHERE p.id = p_project
    AND EXISTS (
      SELECT 1 FROM public.client_availability a
      WHERE a.member_id = m.id
        AND (a.day >= (now() AT TIME ZONE 'Europe/Prague')::date
             OR (a.repeat_weekly AND (a.repeat_until IS NULL OR a.repeat_until >= (now() AT TIME ZONE 'Europe/Prague')::date)))
    )
$$;

-- --------------------------------------------------------------- 4. Hlídače kolizí

-- Z 202: schůzka člověka z týmu se kryje jen s jeho schůzkami. Kryštofova
-- událost nově nebere v potaz konzultace člověka.
CREATE OR REPLACE FUNCTION check_calendar_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.appointment_type = 'call' THEN
    RETURN NEW;
  END IF;

  IF NEW.organizer_member_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.calendar_events
      WHERE id <> NEW.id
        AND organizer_member_id = NEW.organizer_member_id
        AND starts_at < NEW.ends_at
        AND ends_at > NEW.starts_at
    ) THEN
      RAISE EXCEPTION 'Tento termín se překrývá s jinou vaší schůzkou.' USING ERRCODE = '23P01';
    END IF;
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.calendar_events
    WHERE id <> NEW.id
      AND starts_at < NEW.ends_at
      AND ends_at > NEW.starts_at
      AND appointment_type IS DISTINCT FROM 'call'
      AND organizer_member_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou událostí v kalendáři.'
      USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.consultation_slots
    WHERE scheduled_at >= NEW.starts_at
      AND scheduled_at < NEW.ends_at
      AND id IS DISTINCT FROM NEW.consultation_slot_id
      AND team_member_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou konzultací.'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

-- Konzultace člověka se kryje jen s jeho schůzkami, Kryštofova jen s Kryštofovými.
CREATE OR REPLACE FUNCTION check_consultation_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.calendar_events
    WHERE starts_at <= NEW.scheduled_at
      AND ends_at > NEW.scheduled_at
      AND id IS DISTINCT FROM NEW.calendar_event_id
      AND appointment_type IS DISTINCT FROM 'call'
      AND organizer_member_id IS NOT DISTINCT FROM NEW.team_member_id
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou událostí v kalendáři.'
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END;
$$;

-- --------------------------------------------------------------- 5. Událost konzultace

-- Tělo z 163. Konzultace člověka dostane událost s organizer_member_id
-- a hostem (invite_to) a do Kryštofových Hovorů nejde.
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
         duration_minutes, booked_via, channel, team_member_id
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

  IF s.team_member_id IS NOT NULL THEN
    INSERT INTO public.calendar_events
      (title, description, starts_at, ends_at, event_type, project_id, lead_origin, consultation_slot_id,
       source, contact_id, organizer_member_id, invite_to)
    VALUES
      ('Konzultace: ' || p.client_name, s.client_wish, s.scheduled_at,
       s.scheduled_at + make_interval(mins => COALESCE(s.duration_minutes, 60)), 'manual',
       s.project_id, COALESCE(p.lead_origin, 'vizeon'), s.id, 'prostor', v_contact, s.team_member_id,
       NULLIF(lower(btrim(COALESCE(s.client_email, ''))), ''))
    RETURNING id INTO v_event;

    UPDATE public.consultation_slots
    SET calendar_event_id = v_event,
        contact_id = COALESCE(contact_id, p.contact_id)
    WHERE id = s.id;
    RETURN v_event;
  END IF;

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

  IF v_contact IS NOT NULL THEN
    SELECT l.id INTO v_lead FROM public.client_leads l
     WHERE l.contact_id = v_contact AND l.lead_status NOT IN ('converted', 'lost')
     ORDER BY l.created_at DESC
     LIMIT 1
     FOR UPDATE;
  END IF;

  IF v_lead IS NOT NULL THEN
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

-- --------------------------------------------------------------- 6. Rezervace a přesun

-- Tělo z 123. Z prostoru (booked_via = 'prostor') rozhodne o volnu zakázka:
-- přidělený člověk s volnem, jinak Kryštof. Odkaz /p zůstává Kryštofův.
CREATE OR REPLACE FUNCTION public.consultation_book(
  p_project uuid,
  p_starts_at timestamptz,
  p_channel text,
  p_channel_other text,
  p_wish text,
  p_email text,
  p_meeting_link text,
  p_booked_via text,
  p_member uuid
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_minutes integer;
  v_id uuid;
  v_owner uuid;
BEGIN
  IF p_booked_via IS NULL OR p_booked_via NOT IN ('odkaz', 'prostor') OR p_starts_at IS NULL THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.consultation_book'));

  IF p_booked_via = 'prostor' THEN
    v_owner := public.consultation_owner(p_project);
  END IF;

  SELECT round(extract(epoch FROM (f.ends_at - f.starts_at)) / 60)::integer INTO v_minutes
  FROM public.consultation_free_slots_of(v_owner, p_starts_at, p_starts_at + interval '1 minute') f
  WHERE f.starts_at = p_starts_at;
  IF v_minutes IS NULL THEN
    RAISE EXCEPTION 'Tenhle čas už není volný.' USING ERRCODE = '23P01';
  END IF;

  INSERT INTO public.consultation_slots
    (project_id, scheduled_at, channel, channel_other_text, client_wish, meeting_link, client_email,
     duration_minutes, booked_via, portal_member_id, meet_status, team_member_id)
  VALUES
    (p_project, p_starts_at, p_channel, p_channel_other, p_wish, p_meeting_link, p_email,
     v_minutes, p_booked_via, p_member, CASE WHEN p_channel = 'meet' THEN 'pending' END, v_owner)
  RETURNING id INTO v_id;

  PERFORM public.admin_slot_ensure_event(v_id);
  RETURN v_id;
END;
$$;

-- Tělo z 123. Volné časy toho, u koho konzultace je.
CREATE OR REPLACE FUNCTION public.consultation_move(p_slot uuid, p_starts_at timestamptz)
RETURNS TABLE (google_event_id text, minutes integer)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_minutes integer;
  v_event uuid;
  v_owner uuid;
  v_google text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.consultation_book'));

  SELECT cs.calendar_event_id, cs.team_member_id INTO v_event, v_owner
  FROM public.consultation_slots cs WHERE cs.id = p_slot FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT round(extract(epoch FROM (f.ends_at - f.starts_at)) / 60)::integer INTO v_minutes
  FROM public.consultation_free_slots_of(v_owner, p_starts_at, p_starts_at + interval '1 minute', p_slot) f
  WHERE f.starts_at = p_starts_at;
  IF v_minutes IS NULL THEN
    RAISE EXCEPTION 'Tenhle čas už není volný.' USING ERRCODE = '23P01';
  END IF;

  UPDATE public.consultation_slots cs
  SET scheduled_at = p_starts_at,
      duration_minutes = v_minutes,
      reminder_day_before_sent = false,
      reminder_2h_before_sent = false,
      confirmation_sent_at = NULL,
      move_count = cs.move_count + 1
  WHERE cs.id = p_slot;

  IF v_event IS NOT NULL THEN
    UPDATE public.calendar_events e
    SET starts_at = p_starts_at,
        ends_at = p_starts_at + make_interval(mins => v_minutes)
    WHERE e.id = v_event
    RETURNING e.google_event_id INTO v_google;

    UPDATE public.client_leads l
    SET next_action_date = (p_starts_at AT TIME ZONE 'Europe/Prague')::date,
        next_action_time = (p_starts_at AT TIME ZONE 'Europe/Prague')::time,
        reminder_day_before_sent = false,
        reminder_2h_before_sent = false,
        updated_at = now()
    WHERE l.calendar_event_id = v_event;
  END IF;

  RETURN QUERY SELECT v_google, v_minutes;
END;
$$;

-- --------------------------------------------------------------- 7. Schůzky člověka nesou i konzultaci

-- Z 202. Událost konzultace posune i rezervaci (délka do 3 hodin).
CREATE OR REPLACE FUNCTION team.move_meeting(p_id uuid, p_starts timestamptz, p_ends timestamptz) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  e record;
BEGIN
  SELECT x.id, x.project_id, x.google_event_id, x.consultation_slot_id INTO e FROM public.calendar_events x
  WHERE x.id = p_id AND x.organizer_member_id = mid FOR UPDATE;
  IF NOT FOUND OR mid IS NULL OR (e.project_id IS NOT NULL AND NOT team.owns_project(e.project_id)) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts OR p_ends - p_starts > interval '12 hours'
     OR p_starts < now() - interval '10 minutes' OR p_starts > now() + interval '366 days'
     OR (e.consultation_slot_id IS NOT NULL AND (p_ends - p_starts < interval '15 minutes' OR p_ends - p_starts > interval '180 minutes')) THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.calendar_events SET starts_at = p_starts, ends_at = p_ends WHERE id = e.id;
  IF e.consultation_slot_id IS NOT NULL THEN
    UPDATE public.consultation_slots
       SET scheduled_at = p_starts,
           duration_minutes = round(extract(epoch FROM (p_ends - p_starts)) / 60)::integer,
           reminder_day_before_sent = false,
           reminder_2h_before_sent = false
     WHERE id = e.consultation_slot_id AND team_member_id = mid;
  END IF;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'meeting.move', e.project_id, jsonb_build_object('event', e.id, 'starts', p_starts));
  RETURN e.google_event_id;
END $$;

-- Z 202. Zrušení události konzultace zruší i rezervaci (klient ji uvidí zmizet).
CREATE OR REPLACE FUNCTION team.cancel_meeting(p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  e record;
BEGIN
  SELECT x.id, x.project_id, x.google_event_id, x.consultation_slot_id INTO e FROM public.calendar_events x
  WHERE x.id = p_id AND x.organizer_member_id = mid FOR UPDATE;
  IF NOT FOUND OR mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF e.consultation_slot_id IS NOT NULL THEN
    DELETE FROM public.consultation_slots WHERE id = e.consultation_slot_id AND team_member_id = mid;
  END IF;
  DELETE FROM public.calendar_events WHERE id = e.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'meeting.cancel', e.project_id, jsonb_build_object('event', e.id));
  RETURN e.google_event_id;
END $$;

-- Meet založený v Googlu člověka k jeho konzultaci. Jen událost bez odkazu.
CREATE OR REPLACE FUNCTION team.set_consultation_meet(p_event uuid, p_google_event_id text, p_meet_url text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  v_slot uuid;
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_meet_url IS NULL OR p_meet_url !~ '^https://meet\.google\.com/[a-z0-9-]+(\?[^\s]*)?$'
     OR p_google_event_id IS NULL OR char_length(p_google_event_id) NOT BETWEEN 1 AND 1024 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  SELECT x.consultation_slot_id INTO v_slot FROM public.calendar_events x
  WHERE x.id = p_event AND x.organizer_member_id = mid AND x.consultation_slot_id IS NOT NULL
    AND x.meet_url IS NULL AND x.google_event_id IS NULL
  FOR UPDATE;
  IF v_slot IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  UPDATE public.calendar_events SET meet_url = p_meet_url, google_event_id = p_google_event_id WHERE id = p_event;
  UPDATE public.consultation_slots
     SET meeting_link = p_meet_url, meet_status = 'ready', confirmation_sent_at = COALESCE(confirmation_sent_at, now())
   WHERE id = v_slot AND team_member_id = mid;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  SELECT mid, 'consultation.meet', x.project_id, jsonb_build_object('event', p_event) FROM public.calendar_events x WHERE x.id = p_event;
END $$;

-- --------------------------------------------------------------- 8. Volno člověka v /tym

CREATE OR REPLACE FUNCTION team.my_availability(p_from date, p_to date)
RETURNS TABLE (availability_id uuid, day date, starts_at timestamptz, ends_at timestamptz,
               slot_minutes integer, repeat_weekly boolean, repeat_until date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
BEGIN
  IF mid IS NULL THEN RETURN; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY SELECT * FROM public.client_availability_occurrences(p_from, p_to, mid);
END $$;

-- Pravidla jako u Kryštofa (lib/admin/availability.ts): délka konzultace
-- 15–120 minut, volno se do dne vejde, opakování nejvýš rok dopředu.
CREATE OR REPLACE FUNCTION team.add_availability(
  p_day date, p_start time, p_end time, p_slot integer, p_repeat boolean, p_until date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  v_today date := (now() AT TIME ZONE 'Europe/Prague')::date;
  v_id uuid;
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_day IS NULL OR p_start IS NULL OR p_end IS NULL OR p_slot IS NULL OR p_repeat IS NULL
     OR p_day < v_today OR p_day > v_today + 366
     OR p_slot NOT IN (15, 30, 45, 60, 90, 120)
     OR p_end <= p_start OR extract(epoch FROM (p_end - p_start)) / 60 < p_slot
     OR (p_until IS NOT NULL AND (NOT p_repeat OR p_until < p_day OR p_until > v_today + 366)) THEN
    RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.client_availability a WHERE a.member_id = mid) >= 60 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = 'P0429';
  END IF;
  INSERT INTO public.client_availability (day, start_time, end_time, slot_minutes, repeat_weekly, repeat_until, member_id)
  VALUES (p_day, p_start, p_end, p_slot, p_repeat, CASE WHEN p_repeat THEN p_until END, mid)
  RETURNING id INTO v_id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'availability.add', NULL, jsonb_build_object('availability', v_id, 'day', p_day));
  RETURN v_id;
END $$;

-- Smazat jen jeden den opakovaného volna (p_day), nebo celé volno (p_day NULL).
-- Vrací snímek pro Zpět.
CREATE OR REPLACE FUNCTION team.remove_availability(p_id uuid, p_day date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  a public.client_availability%ROWTYPE;
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO a FROM public.client_availability x WHERE x.id = p_id AND x.member_id = mid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_day IS NOT NULL AND a.repeat_weekly THEN
    UPDATE public.client_availability SET skip_days = array_append(skip_days, p_day)
    WHERE id = a.id AND NOT (p_day = ANY (skip_days));
    INSERT INTO team.audit (member_id, action, project_id, detail)
    VALUES (mid, 'availability.skip', NULL, jsonb_build_object('availability', a.id, 'day', p_day));
    RETURN jsonb_build_object('kind', 'skip', 'id', a.id, 'day', p_day);
  END IF;
  DELETE FROM public.client_availability WHERE id = a.id;
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'availability.remove', NULL, jsonb_build_object('availability', a.id));
  RETURN jsonb_build_object('kind', 'delete', 'id', a.id, 'day', a.day, 'start', a.start_time, 'end', a.end_time,
    'slot', a.slot_minutes, 'repeat', a.repeat_weekly, 'until', a.repeat_until, 'skip', to_jsonb(a.skip_days));
END $$;

-- Zpět ke smazání: jen vlastní snímek, jen to, co smazání vrátilo.
CREATE OR REPLACE FUNCTION team.restore_availability(p_snap jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  mid uuid := team.current_member();
  v_id uuid;
BEGIN
  IF mid IS NULL THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_snap IS NULL OR jsonb_typeof(p_snap) <> 'object' THEN RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001'; END IF;
  v_id := (p_snap ->> 'id')::uuid;
  IF p_snap ->> 'kind' = 'skip' THEN
    UPDATE public.client_availability SET skip_days = array_remove(skip_days, (p_snap ->> 'day')::date)
    WHERE id = v_id AND member_id = mid;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
    RETURN;
  END IF;
  IF p_snap ->> 'kind' <> 'delete' THEN RAISE EXCEPTION 'invalid' USING ERRCODE = 'P0001'; END IF;
  -- Smazané volno vrátí jen jeho autor (záznam v auditu) a jen jednou.
  IF NOT EXISTS (SELECT 1 FROM team.audit t WHERE t.member_id = mid AND t.action = 'availability.remove'
                   AND t.detail ->> 'availability' = v_id::text AND t.created_at > now() - interval '1 hour')
     OR EXISTS (SELECT 1 FROM public.client_availability x WHERE x.id = v_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.client_availability (id, day, start_time, end_time, slot_minutes, repeat_weekly, repeat_until, skip_days, member_id)
  VALUES (v_id, (p_snap ->> 'day')::date, (p_snap ->> 'start')::time, (p_snap ->> 'end')::time, (p_snap ->> 'slot')::integer,
          (p_snap ->> 'repeat')::boolean, (p_snap ->> 'until')::date,
          COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_snap -> 'skip')::date), '{}'), mid);
  INSERT INTO team.audit (member_id, action, project_id, detail)
  VALUES (mid, 'availability.restore', NULL, jsonb_build_object('availability', v_id));
END $$;

-- --------------------------------------------------------------- 9. Klient

-- Volné časy pro konzultaci u jedné zakázky klienta (u koho podle consultation_owner).
CREATE OR REPLACE FUNCTION portal.free_consultation_slots_for(p_project uuid, p_from timestamptz, p_to timestamptz)
RETURNS TABLE (starts_at timestamptz, ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  cid uuid := portal.current_client();
BEGIN
  IF cid IS NULL OR p_project IS NULL OR p_from IS NULL OR p_to IS NULL
     OR NOT EXISTS (SELECT 1 FROM portal.projects pp WHERE pp.id = p_project AND pp.client_id = cid) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN QUERY
    SELECT f.starts_at, f.ends_at
    FROM public.consultation_free_slots_of(public.consultation_owner(p_project), p_from,
                                           LEAST(p_to, p_from + interval '92 days')) f;
END
$$;

-- Volné časy zakázek klienta, u kterých je konzultace u člověka z týmu
-- (přehled a kalendář v /klient; ostatní zakázky berou Kryštofovo volno).
CREATE OR REPLACE FUNCTION portal.team_consultation_slots(p_from timestamptz, p_to timestamptz)
RETURNS TABLE (project_id uuid, starts_at timestamptz, ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, portal, public AS $$
DECLARE
  cid uuid := portal.current_client();
  r record;
BEGIN
  IF cid IS NULL OR p_from IS NULL OR p_to IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  FOR r IN
    SELECT x.id, x.owner FROM (
      SELECT pp.id, public.consultation_owner(pp.id) AS owner FROM portal.projects pp WHERE pp.client_id = cid
    ) x WHERE x.owner IS NOT NULL
  LOOP
    RETURN QUERY
      SELECT r.id, f.starts_at, f.ends_at
      FROM public.consultation_free_slots_of(r.owner, p_from, LEAST(p_to, p_from + interval '92 days')) f;
  END LOOP;
END
$$;

-- --------------------------------------------------------------- 10. Zvonek v /tym

DO $$
BEGIN
  ALTER TABLE team.notifications DROP CONSTRAINT IF EXISTS notifications_type_kind;
  ALTER TABLE team.notifications ADD CONSTRAINT notifications_type_kind CHECK (type IN (
    'client_message', 'task_assigned', 'task_due', 'task_overdue', 'task_returned', 'task_approved', 'task_cancelled',
    'work_approved', 'work_returned', 'timer_running', 'work_client_ok', 'work_client_changes',
    'consultation_booked', 'consultation_moved', 'consultation_cancelled', 'consultation_meet_failed'
  ));
END $$;

-- --------------------------------------------------------------- 11. Práva

REVOKE ALL ON FUNCTION public.client_availability_occurrences(date, date, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.client_availability_occurrences(date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consultation_free_slots_of(uuid, timestamptz, timestamptz, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consultation_free_slots(timestamptz, timestamptz, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consultation_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consultation_book(uuid, timestamptz, text, text, text, text, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consultation_move(uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION team.move_meeting(uuid, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION team.cancel_meeting(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION team.set_consultation_meet(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION team.my_availability(date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION team.add_availability(date, time, time, integer, boolean, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION team.remove_availability(uuid, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION team.restore_availability(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION portal.free_consultation_slots_for(uuid, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION portal.team_consultation_slots(timestamptz, timestamptz) FROM PUBLIC;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.client_availability_occurrences(date, date, uuid) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.consultation_free_slots_of(uuid, timestamptz, timestamptz, uuid) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.consultation_owner(uuid) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION team.set_consultation_meet(uuid, text, text) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION team.my_availability(date, date) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION team.add_availability(date, time, time, integer, boolean, date) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION team.remove_availability(uuid, date) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION team.restore_availability(jsonb) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION portal.free_consultation_slots_for(uuid, timestamptz, timestamptz) FROM %I', r);
      EXECUTE format('REVOKE ALL ON FUNCTION portal.team_consultation_slots(timestamptz, timestamptz) FROM %I', r);
    END IF;
  END LOOP;
  -- Klient a tým dostanou práva hned (funkce čtou schéma team, jako u 197);
  -- seznamy v portal-grants.sql a team-grants.sql je mají taky.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    GRANT EXECUTE ON FUNCTION portal.free_consultation_slots_for(uuid, timestamptz, timestamptz) TO portal_app;
    GRANT EXECUTE ON FUNCTION portal.team_consultation_slots(timestamptz, timestamptz) TO portal_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    GRANT EXECUTE ON FUNCTION team.move_meeting(uuid, timestamptz, timestamptz) TO team_app;
    GRANT EXECUTE ON FUNCTION team.cancel_meeting(uuid) TO team_app;
    GRANT EXECUTE ON FUNCTION team.set_consultation_meet(uuid, text, text) TO team_app;
    GRANT EXECUTE ON FUNCTION team.my_availability(date, date) TO team_app;
    GRANT EXECUTE ON FUNCTION team.add_availability(date, time, time, integer, boolean, date) TO team_app;
    GRANT EXECUTE ON FUNCTION team.remove_availability(uuid, date) TO team_app;
    GRANT EXECUTE ON FUNCTION team.restore_availability(jsonb) TO team_app;
  END IF;
  -- Admin (vlastník tabulek je jiná role) kreslí Kryštofovo volno a počítá
  -- jeho volné časy; jeho výchozí práva na funkce v public tím zůstávají.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT EXECUTE ON FUNCTION public.client_availability_occurrences(date, date, uuid) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.client_availability_occurrences(date, date) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.consultation_free_slots_of(uuid, timestamptz, timestamptz, uuid) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.consultation_free_slots(timestamptz, timestamptz, uuid) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.consultation_book(uuid, timestamptz, text, text, text, text, text, text, uuid) TO admin_app;
  END IF;
END $$;

ANALYZE public.client_availability;
