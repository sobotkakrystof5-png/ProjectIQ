-- Migrace 162: jednotné schůzky s víc hosty (R-177, plán docs/admin/SCHUZKY-PLAN.md, sezení SC01)
--
-- Schůzka je dál řádek `calendar_events` s `meet_url` (D-S1). Nově k ní patří
-- **hosté** (`meeting_guests`, D-S2): každý má vlastní pozvánku, připomínky
-- a odkaz na potvrzení účasti `/schuzka/<token>`. Přidání hosta pošle pozvánku
-- jen jemu, odebrání zrušení jen jemu.
--
-- Co migrace dělá:
--  1. tabulka `meeting_guests`;
--  2. `calendar_events.source` (odkud schůzka vznikla), `contact_id` (hlavní kontakt)
--     a `lead_before` (stav kontaktu v Hovorech pro „Zpět");
--  3. kopie dnešních schůzek do hostů — jeden host z `invite_to` a `meeting_phone`,
--     se stavem pozvánky a účasti. **Token účasti se přenese**, takže odkazy
--     v už rozeslaných e-mailech dál fungují;
--  4. `meeting_reminders.guest_id` (dosavadní řádky na prvního hosta) a jedinečnost
--     připomínky na hosta místo na událost;
--  5. `voice_meetings.calendar_event_id` (nahrávka u schůzky, D-S7), doplněné
--     jen tam, kde se shoduje právě jedna schůzka;
--  6. trigger účasti z 157 přenesený na hosty: po přesunu nový token a „čeká",
--     po zrušení Meetu bez účasti;
--  7. nový druh odložené zprávy `meeting_invite` (pozvánka hostovi, 15 s na „Zpět").
--
-- Staré sloupce na události (`invite_*`, `meeting_phone`, `attendance*`) se nemažou.
-- Události bez hostů (schůzky z AI asistenta, okna e-mailu a konzultace, dokud je
-- nepřevede SC02 a SC04) jedou dál postaru.
--
-- Pozor na pořadí nasazení: krok 4 ruší jedinečnost (event_id, kind, channel),
-- na kterou spoléhá kód **před** SC01. Migrace jde až s nasazením kódu SC01 nebo
-- po něm (nový kód běží i bez ní). Aditivní a idempotentní.

-- ─── 1. Hosté ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS meeting_guests (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id             uuid        NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  contact_id           uuid        REFERENCES contacts(id) ON DELETE SET NULL,
  name                 text        CHECK (name IS NULL OR char_length(name) <= 120),
  email                text        CHECK (email IS NULL OR char_length(email) <= 254),
  -- Mezinárodní tvar pro SMS (+420…), jinak bez SMS.
  phone                text        CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$'),
  invite_status        text        CHECK (invite_status IS NULL OR invite_status IN ('pending', 'sending', 'sent', 'cancelled', 'failed')),
  invite_send_after    timestamptz,
  invite_sent_at       timestamptz,
  invite_provider_id   text,
  invite_error         text        CHECK (invite_error IS NULL OR char_length(invite_error) <= 300),
  attendance           text        CHECK (attendance IS NULL OR attendance IN ('pending', 'confirmed', 'reschedule')),
  attendance_at        timestamptz,
  attendance_token     uuid,
  attendance_note      text        CHECK (attendance_note IS NULL OR char_length(attendance_note) <= 500),
  attendance_warned_at timestamptz,
  -- Odebraný host (po odeslané pozvánce) zůstává kvůli historii; jinak se maže.
  removed_at           timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meeting_guests_event_idx ON meeting_guests (event_id, created_at);
CREATE INDEX IF NOT EXISTS meeting_guests_contact_idx ON meeting_guests (contact_id) WHERE contact_id IS NOT NULL;
-- Jeden e-mail jednou na schůzku.
CREATE UNIQUE INDEX IF NOT EXISTS meeting_guests_email_key
  ON meeting_guests (event_id, lower(email))
  WHERE removed_at IS NULL AND email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS meeting_guests_token_key
  ON meeting_guests (attendance_token)
  WHERE attendance_token IS NOT NULL;
-- Spouštěč hledá nepotvrzené hosty schůzek v příštích 3 hodinách.
CREATE INDEX IF NOT EXISTS meeting_guests_attendance_pending_idx
  ON meeting_guests (event_id)
  WHERE attendance = 'pending' AND attendance_warned_at IS NULL AND removed_at IS NULL;

-- ─── 2. Zdroj a hlavní kontakt události ──────────────────────────────────────
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS contact_id uuid;
-- Stav kontaktu v Hovorech před schůzkou (příští akce a termín), jen pro „Zpět"
-- u schůzky, která použila existující kontakt (D-S8). Tytéž údaje jako v `client_leads`.
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS lead_before jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calendar_events_source_check') THEN
    ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_source_check CHECK (
      source IS NULL OR source IN ('kalendar', 'schuzky', 'hovory', 'kontakt', 'asistent', 'email', 'poptavka', 'prostor', 'web')
    ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calendar_events_contact_fk') THEN
    ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_contact_fk
      FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS calendar_events_contact_idx ON calendar_events (contact_id) WHERE contact_id IS NOT NULL;

-- Zdroj u dnešních schůzek (jen kde chybí).
DO $$
BEGIN
  IF to_regclass('public.consultation_slots') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'consultation_slots' AND column_name = 'calendar_event_id') THEN
    UPDATE calendar_events e SET source = 'prostor'
     WHERE e.source IS NULL
       AND EXISTS (SELECT 1 FROM consultation_slots s WHERE s.calendar_event_id = e.id);
  END IF;
END
$$;
UPDATE calendar_events SET source = 'asistent' WHERE source IS NULL AND outreach_lead_id IS NOT NULL;
UPDATE calendar_events SET source = 'kalendar' WHERE source IS NULL AND meet_url IS NOT NULL;

-- Hlavní kontakt: z kontaktu v Hovorech, jinak z rezervace konzultace.
UPDATE calendar_events e
   SET contact_id = l.contact_id
  FROM client_leads l
 WHERE e.contact_id IS NULL
   AND l.contact_id IS NOT NULL
   AND (l.id = e.lead_id OR l.calendar_event_id = e.id);

DO $$
BEGIN
  IF to_regclass('public.consultation_slots') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'consultation_slots' AND column_name = 'contact_id')
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'consultation_slots' AND column_name = 'calendar_event_id') THEN
    UPDATE calendar_events e
       SET contact_id = s.contact_id
      FROM consultation_slots s
     WHERE e.contact_id IS NULL AND s.contact_id IS NOT NULL AND s.calendar_event_id = e.id;
  END IF;
END
$$;

-- ─── 3. Kopie dnešních schůzek do hostů ─────────────────────────────────────
-- Jen schůzky s adresou nebo telefonem a bez hostů. Konzultace z prostoru
-- (bez `invite_to`) se nekopírují — převede je SC04.
INSERT INTO meeting_guests (
  event_id, contact_id, name, email, phone,
  invite_status, invite_send_after, invite_sent_at, invite_provider_id, invite_error,
  attendance, attendance_at, attendance_token, attendance_note, attendance_warned_at, created_at
)
SELECT e.id,
       coalesce(e.contact_id, (SELECT c.id FROM contacts c
                                WHERE e.invite_to IS NOT NULL AND lower(c.email) = lower(e.invite_to)
                                  AND to_jsonb(c) ->> 'merged_into' IS NULL
                                ORDER BY c.created_at LIMIT 1)),
       left(coalesce(nullif(btrim(l.contact_name), ''), nullif(btrim(l.company_name), '')), 120),
       nullif(btrim(e.invite_to), ''),
       CASE WHEN e.meeting_phone ~ '^\+[1-9][0-9]{7,14}$' THEN e.meeting_phone END,
       CASE WHEN e.invite_status IN ('pending', 'sending', 'sent', 'cancelled', 'failed') THEN e.invite_status END, e.invite_send_after, e.invite_sent_at, e.invite_provider_id, left(e.invite_error, 300),
       e.attendance, e.attendance_at, e.attendance_token, left(e.attendance_note, 500), e.attendance_warned_at,
       e.created_at
  FROM calendar_events e
  LEFT JOIN LATERAL (
    SELECT cl.contact_name, cl.company_name FROM client_leads cl
     WHERE cl.id = e.lead_id OR cl.calendar_event_id = e.id
     ORDER BY (cl.id = e.lead_id) DESC NULLS LAST
     LIMIT 1
  ) l ON true
 WHERE e.meet_url IS NOT NULL
   AND (nullif(btrim(e.invite_to), '') IS NOT NULL OR e.meeting_phone IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id);

UPDATE calendar_events e
   SET contact_id = g.contact_id
  FROM meeting_guests g
 WHERE e.contact_id IS NULL AND g.event_id = e.id AND g.contact_id IS NOT NULL;

-- ─── 4. Připomínky na hosta ─────────────────────────────────────────────────
ALTER TABLE meeting_reminders ADD COLUMN IF NOT EXISTS guest_id uuid REFERENCES meeting_guests(id) ON DELETE CASCADE;

UPDATE meeting_reminders r
   SET guest_id = (SELECT g.id FROM meeting_guests g WHERE g.event_id = r.event_id
                    ORDER BY g.created_at, g.id LIMIT 1)
 WHERE r.guest_id IS NULL
   AND EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = r.event_id);

ALTER TABLE meeting_reminders DROP CONSTRAINT IF EXISTS meeting_reminders_event_id_kind_channel_key;
CREATE UNIQUE INDEX IF NOT EXISTS meeting_reminders_guest_key
  ON meeting_reminders (guest_id, kind, channel)
  WHERE guest_id IS NOT NULL;
-- Události bez hostů (staré cesty) mají dál jednu řadu připomínek na událost.
CREATE UNIQUE INDEX IF NOT EXISTS meeting_reminders_event_key
  ON meeting_reminders (event_id, kind, channel)
  WHERE guest_id IS NULL;

-- ─── 5. Nahrávka Voice u schůzky ────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.voice_meetings') IS NOT NULL THEN
    ALTER TABLE voice_meetings ADD COLUMN IF NOT EXISTS calendar_event_id uuid;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'voice_meetings_calendar_event_fk') THEN
      ALTER TABLE voice_meetings ADD CONSTRAINT voice_meetings_calendar_event_fk
        FOREIGN KEY (calendar_event_id) REFERENCES calendar_events(id) ON DELETE SET NULL;
    END IF;
    CREATE INDEX IF NOT EXISTS voice_meetings_calendar_event_idx
      ON voice_meetings (calendar_event_id) WHERE calendar_event_id IS NOT NULL;

    -- Jen jednoznačná shoda: nahrávka začala do 15 minut od schůzky se stejným
    -- kontaktem (hlavní kontakt, nebo host) a žádná jiná schůzka nesedí.
    WITH cand AS (
      SELECT v.id AS voice_id, e.id AS event_id
        FROM voice_meetings v
        JOIN calendar_events e
          ON e.meet_url IS NOT NULL
         AND abs(extract(epoch FROM (v.started_at - e.starts_at))) <= 15 * 60
         AND (e.contact_id = v.contact_id
              OR EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id AND g.contact_id = v.contact_id))
       WHERE v.calendar_event_id IS NULL AND v.contact_id IS NOT NULL
    ), uniq AS (
      SELECT voice_id, min(event_id::text)::uuid AS event_id
        FROM cand GROUP BY voice_id HAVING count(*) = 1
    ), once AS (
      -- A každá schůzka nejvýš jednou.
      SELECT u.voice_id, u.event_id FROM uniq u
       WHERE (SELECT count(*) FROM uniq u2 WHERE u2.event_id = u.event_id) = 1
    )
    UPDATE voice_meetings v SET calendar_event_id = once.event_id
      FROM once WHERE v.id = once.voice_id;
  END IF;
END
$$;

-- ─── 6. Účast hostů ─────────────────────────────────────────────────────────
-- Nový host schůzky s Meetem dostane token a stav „čeká" (kopie z kroku 3 si
-- nese svůj, ten trigger nemění).
CREATE OR REPLACE FUNCTION meeting_guests_attendance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.attendance_token IS NULL
     AND EXISTS (SELECT 1 FROM calendar_events e WHERE e.id = NEW.event_id AND e.meet_url IS NOT NULL) THEN
    NEW.attendance := 'pending';
    NEW.attendance_at := NULL;
    NEW.attendance_token := gen_random_uuid();
    NEW.attendance_note := NULL;
    NEW.attendance_warned_at := NULL;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_meeting_guests_attendance ON meeting_guests;
CREATE TRIGGER trg_meeting_guests_attendance
  BEFORE INSERT ON meeting_guests
  FOR EACH ROW EXECUTE FUNCTION meeting_guests_attendance();

-- Přesun schůzky: každý host nový odkaz (starý přestane platit) a znovu „čeká".
-- Zrušení Meetu: hosté bez potvrzování. Stejná pravidla jako u události (157).
CREATE OR REPLACE FUNCTION calendar_events_guest_attendance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.meet_url IS NULL THEN
    IF OLD.meet_url IS NOT NULL THEN
      UPDATE meeting_guests
         SET attendance = NULL, attendance_at = NULL, attendance_token = NULL,
             attendance_note = NULL, attendance_warned_at = NULL
       WHERE event_id = NEW.id;
    END IF;
  ELSIF OLD.meet_url IS NULL OR NEW.starts_at IS DISTINCT FROM OLD.starts_at THEN
    UPDATE meeting_guests
       SET attendance = 'pending', attendance_at = NULL, attendance_token = gen_random_uuid(),
           attendance_note = NULL, attendance_warned_at = NULL
     WHERE event_id = NEW.id AND removed_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS trg_calendar_events_guest_attendance ON calendar_events;
CREATE TRIGGER trg_calendar_events_guest_attendance
  AFTER UPDATE OF meet_url, starts_at ON calendar_events
  FOR EACH ROW EXECUTE FUNCTION calendar_events_guest_attendance();

-- ─── 7. Pozvánka hostovi přes frontu odložených zpráv ───────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'admin_deferred' AND relkind = 'r') THEN
    ALTER TABLE admin_deferred DROP CONSTRAINT IF EXISTS admin_deferred_kind_check;
    ALTER TABLE admin_deferred ADD CONSTRAINT admin_deferred_kind_check CHECK (kind IN (
      'project_email', 'survey_request', 'invoice_draft_done',
      'detractor_alert', 'phase_email', 'portal_invite', 'google_event_delete',
      'meeting_cancel_notice', 'meeting_invite'
    ));
  END IF;
END
$$;

-- ─── 8. Práva ───────────────────────────────────────────────────────────────
-- Role adminu bez DDL (R-165). Klientský prostor (`portal_app`) hosty nevidí.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON meeting_guests TO admin_app;
  END IF;
END
$$;
