-- Migrace 184: druh termínu v kalendáři adminu a kolize jen mezi schůzkami (R-197)
--
-- Kalendář dosud znal jen „událost" a „blokaci" a hlídač z migrací 008, 044
-- a 105 odmítl jakýkoli překryv dvou událostí. Telefonát „jen zavolat" tak
-- nešel zapsat do času, kdy je schůzka, ani dva telefonáty na stejnou hodinu.
--
-- Nově má ruční událost druh:
--   'meeting' = osobní schůzka,
--   'online'  = online schůzka (Google Meet nebo jiný odkaz),
--   'call'    = telefonát.
-- Prázdný druh (starší události, rezervace z webů, konzultace) se počítá jako
-- schůzka, takže pro všechno, co už v databázi je, platí pravidlo jako dřív.
--
-- Pravidlo kolizí (R-197):
--   schůzka × schůzka   ne (ani s blokací a s konzultací z prostoru),
--   schůzka × telefonát ano,
--   telefonát × telefonát ano.
--
-- Aditivní a idempotentní. Starý build adminu nerozbije: nový sloupec je
-- nullable a pro řádky bez druhu se hlídač chová stejně jako po migraci 105.

ALTER TABLE calendar_events
  ADD COLUMN IF NOT EXISTS appointment_type text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calendar_events_appointment_type_check') THEN
    ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_appointment_type_check
      CHECK (
        appointment_type IS NULL
        OR (event_type <> 'block' AND appointment_type IN ('meeting', 'online', 'call'))
      );
  END IF;
END
$$;

COMMENT ON COLUMN calendar_events.appointment_type IS
  'Druh ruční události (R-197): meeting = osobní schůzka, online = online schůzka, call = telefonát. NULL = starší událost, počítá se jako schůzka. Telefonát se smí překrývat se vším.';

-- Schůzky s Google Meet jsou online. Jen kde sloupec meet_url je (migrace 115).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'calendar_events' AND column_name = 'meet_url'
  ) THEN
    EXECUTE $sql$
      UPDATE calendar_events
         SET appointment_type = 'online'
       WHERE appointment_type IS NULL
         AND event_type = 'manual'
         AND meet_url IS NOT NULL
    $sql$;
  END IF;
END
$$;

-- ─── Hlídač kolizí ───────────────────────────────────────────────────────────
-- Jediná změna proti 105: telefonát (NEW i existující) se do kolize nepočítá.
-- Dvojice rezervace ↔ vlastní událost z 105 zůstává.
CREATE OR REPLACE FUNCTION check_calendar_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  -- Telefonát se smí překrývat se schůzkou, blokací i s jiným telefonátem.
  IF NEW.appointment_type = 'call' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.calendar_events
    WHERE id <> NEW.id
      AND starts_at < NEW.ends_at
      AND ends_at > NEW.starts_at
      AND appointment_type IS DISTINCT FROM 'call'
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou událostí v kalendáři.'
      USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.consultation_slots
    WHERE scheduled_at >= NEW.starts_at
      AND scheduled_at < NEW.ends_at
      -- Rezervace, ke které tahle událost patří, není kolize sama se sebou.
      AND id IS DISTINCT FROM NEW.consultation_slot_id
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou konzultací.'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

-- Konzultace z prostoru je schůzka: telefonát v jejím čase ji neblokuje.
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
  ) THEN
    RAISE EXCEPTION 'Tento termín se překrývá s jinou událostí v kalendáři.'
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END;
$$;
