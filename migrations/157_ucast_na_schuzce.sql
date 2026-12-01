-- Migrace 157: potvrzení účasti na schůzce (Z7, R-174)
--
-- Klient dostane v pozvánce, ve zprávě o přesunu a v připomínce den předem
-- odkaz `/schuzka/<token>`. Na stránce potvrdí účast, nebo napíše, že potřebuje
-- jiný termín. Kryštof v kalendáři vidí „Potvrdil", „Chce jiný termín",
-- „Nepotvrdil"; o jiném termínu ho hned upozorní zvonek, o nepotvrzené schůzce
-- 3 hodiny před začátkem (minutový spouštěč z R-137).
--
-- Token je náhodné UUID jako u `/nabidka`, `/p` a `/h` (ne otisk): odkaz se
-- skládá až při odeslání připomínky, takže ho server musí umět znovu sestavit.
-- Stránka neukazuje nic víc než e-mail, ve kterém odkaz přišel (čas a Meet).
--
-- Stav drží **trigger**, ne kód: každá cesta, která schůzku založí nebo přesune
-- (kalendář, asistent, Hovory přes `admin_lead_reschedule`, převzetí od asistenta),
-- tak dostane token a po přesunu nový (starý odkaz přestane platit) a stav
-- se vrátí na „čeká". Zrušení schůzky (meet_url = NULL) stav smaže.
--
-- Aditivní a idempotentní, smí jít před nasazením. Bez ní se odkaz v e-mailech
-- neobjeví a stránka vrací 404; zbytek běží.

ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS attendance text;
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS attendance_at timestamptz;
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS attendance_token uuid;
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS attendance_note text;
-- Kdy zvonek řekl „klient nepotvrdil", ať to řekne jen jednou.
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS attendance_warned_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calendar_events_attendance_check') THEN
    ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_attendance_check
      CHECK (attendance IS NULL OR attendance IN ('pending', 'confirmed', 'reschedule'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calendar_events_attendance_note_check') THEN
    ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_attendance_note_check
      CHECK (attendance_note IS NULL OR char_length(attendance_note) <= 500);
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_attendance_token_idx
  ON calendar_events (attendance_token)
  WHERE attendance_token IS NOT NULL;

-- Spouštěč hledá nepotvrzené schůzky v příštích 3 hodinách.
CREATE INDEX IF NOT EXISTS calendar_events_attendance_pending_idx
  ON calendar_events (starts_at)
  WHERE attendance = 'pending' AND attendance_warned_at IS NULL;

CREATE OR REPLACE FUNCTION calendar_events_attendance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.meet_url IS NULL THEN
    -- Obyčejná událost, nebo zrušená schůzka: žádné potvrzování.
    NEW.attendance := NULL;
    NEW.attendance_at := NULL;
    NEW.attendance_token := NULL;
    NEW.attendance_note := NULL;
    NEW.attendance_warned_at := NULL;
  ELSIF NEW.attendance_token IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.starts_at IS DISTINCT FROM OLD.starts_at) THEN
    -- Nová schůzka, nebo přesun: nový odkaz a znovu „čeká".
    NEW.attendance := 'pending';
    NEW.attendance_at := NULL;
    NEW.attendance_token := gen_random_uuid();
    NEW.attendance_note := NULL;
    NEW.attendance_warned_at := NULL;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_calendar_events_attendance ON calendar_events;
CREATE TRIGGER trg_calendar_events_attendance
  BEFORE INSERT OR UPDATE OF meet_url, starts_at, attendance_token ON calendar_events
  FOR EACH ROW EXECUTE FUNCTION calendar_events_attendance();

-- Nadcházející schůzky, které už existují, dostanou odkaz taky (trigger
-- spustí UPDATE na meet_url). Proběhlé se nechají být.
UPDATE calendar_events SET meet_url = meet_url
 WHERE meet_url IS NOT NULL AND attendance_token IS NULL AND starts_at > now();
