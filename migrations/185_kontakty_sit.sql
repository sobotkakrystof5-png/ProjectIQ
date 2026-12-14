-- 185 · Síť kontaktů (R-198)
--
-- Každý e-mail a telefon, který admin u kontaktu kdy viděl, si pamatuje
-- `contact_addresses`. Hlavní e-mail a telefon zůstávají v `contacts` (R-141);
-- tahle tabulka drží i ty dřívější a další (účtárna, osobní mobil), aby je
-- našel našeptávač a ⌘K a aby se adresa po změně neztratila.
--
-- 1. contact_addresses (kontakt, druh, hodnota, odkud, kdy poprvé a naposledy),
-- 2. contacts_norm_email / contacts_norm_phone: stejná normalizace jako
--    lib/contacts/normalize.ts v jednodušší podobě pro trigger a doplnění,
-- 3. trigger: každý nový hlavní e-mail nebo telefon kontaktu se zapíše sám,
-- 4. doplnění z kontaktů a z řádků, které už na kontakt odkazují,
-- 5. admin_erase_contact (156) bere i adresy z téhle tabulky; adresu, kterou
--    má i jiný kontakt, ne — výmaz na žádost nesmí smazat cizí data.
--
-- Data se nemažou. Idempotentní. Volitelné tabulky se hledají přes to_regclass.

CREATE OR REPLACE FUNCTION public.contacts_norm_email(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN p IS NULL THEN NULL
    WHEN lower(btrim(p)) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' AND char_length(btrim(p)) <= 254
      THEN lower(btrim(p))
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION public.contacts_norm_phone(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN p IS NULL OR btrim(p) = '' THEN NULL
    WHEN regexp_replace(p, '[^0-9+]', '', 'g') ~ '^\+[1-9][0-9]{6,14}$' THEN regexp_replace(p, '[^0-9+]', '', 'g')
    WHEN regexp_replace(p, '[^0-9]', '', 'g') ~ '^00[1-9][0-9]{6,14}$' THEN '+' || substr(regexp_replace(p, '[^0-9]', '', 'g'), 3)
    WHEN regexp_replace(p, '[^0-9]', '', 'g') ~ '^[1-9][0-9]{8}$' THEN '+420' || regexp_replace(p, '[^0-9]', '', 'g')
    ELSE NULL
  END
$$;

CREATE TABLE IF NOT EXISTS contact_addresses (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id    uuid        NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  kind          text        NOT NULL CHECK (kind IN ('email', 'phone')),
  value         text        NOT NULL,
  -- Odkud adresa přišla: zdroj kontaktu, `kontakt` (úprava karty), `zakazka`,
  -- `hovory`, `schuzka`, `faktura`, `voice`, `cold`, `asistent`, …
  source        text        NOT NULL DEFAULT 'manual' CHECK (char_length(source) BETWEEN 1 AND 40),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contact_addresses_value_ok CHECK (
       (kind = 'email' AND value = public.contacts_norm_email(value))
    OR (kind = 'phone' AND value ~ '^\+[1-9][0-9]{6,14}$')
  ),
  CONSTRAINT contact_addresses_uq UNIQUE (contact_id, kind, value)
);

CREATE INDEX IF NOT EXISTS contact_addresses_value_idx ON contact_addresses (kind, value);

COMMENT ON TABLE contact_addresses IS
  'Síť kontaktů (R-198): každý e-mail a telefon, který admin u kontaktu viděl. Hlavní údaje drží contacts.';

-- Jeden zápis adresy pro trigger, doplnění i aplikaci: normalizuje, neplatnou
-- hodnotu tiše přeskočí (adresa navíc nesmí shodit uložení kontaktu) a čas
-- prvního a posledního výskytu jen rozšíří, nikdy nezúží.
CREATE OR REPLACE FUNCTION public.contacts_remember_address(
  p_contact uuid, p_kind text, p_value text, p_source text, p_at timestamptz DEFAULT now()
) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.contact_addresses (contact_id, kind, value, source, first_seen_at, last_seen_at)
  SELECT p_contact, p_kind, x.v, left(coalesce(nullif(btrim(p_source), ''), 'manual'), 40),
         coalesce(p_at, now()), coalesce(p_at, now())
    FROM (SELECT CASE p_kind WHEN 'email' THEN public.contacts_norm_email(p_value)
                             WHEN 'phone' THEN public.contacts_norm_phone(p_value) END AS v) x
   WHERE x.v IS NOT NULL AND p_contact IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = p_contact)
  ON CONFLICT (contact_id, kind, value) DO UPDATE
    SET first_seen_at = least(public.contact_addresses.first_seen_at, excluded.first_seen_at),
        last_seen_at  = greatest(public.contact_addresses.last_seen_at, excluded.last_seen_at)
$$;

-- Hlavní e-mail a telefon kontaktu se zapíšou samy, ať je změnil kdokoli.
CREATE OR REPLACE FUNCTION public.contacts_remember_addresses() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_source text := CASE WHEN TG_OP = 'INSERT' THEN NEW.source ELSE 'kontakt' END;
BEGIN
  IF NEW.email IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.email IS DISTINCT FROM OLD.email) THEN
    PERFORM public.contacts_remember_address(NEW.id, 'email', NEW.email, v_source, now());
  END IF;
  IF NEW.phone IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.phone IS DISTINCT FROM OLD.phone) THEN
    PERFORM public.contacts_remember_address(NEW.id, 'phone', NEW.phone, v_source, now());
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS trg_contacts_remember_addresses ON contacts;
CREATE TRIGGER trg_contacts_remember_addresses
  AFTER INSERT OR UPDATE OF email, phone ON contacts
  FOR EACH ROW EXECUTE FUNCTION public.contacts_remember_addresses();

-- ─── Doplnění: adresy, které už v databázi u kontaktu jsou ───────────────────
-- Jeden blok = jeden příkaz (běhoun pouští příkazy po jednom). Volitelné
-- tabulky jsou ve větvích IF: plpgsql dotaz připraví až při prvním průchodu.
DO $$
BEGIN
  PERFORM public.contacts_remember_address(id, 'email', email, source, coalesce(last_seen_at, created_at)) FROM contacts WHERE email IS NOT NULL;
  PERFORM public.contacts_remember_address(id, 'phone', phone, source, coalesce(last_seen_at, created_at)) FROM contacts WHERE phone IS NOT NULL;

  PERFORM public.contacts_remember_address(contact_id, 'email', client_email, 'zakazka', created_at) FROM projects WHERE contact_id IS NOT NULL AND client_email IS NOT NULL;
  PERFORM public.contacts_remember_address(contact_id, 'phone', client_phone, 'zakazka', created_at) FROM projects WHERE contact_id IS NOT NULL AND client_phone IS NOT NULL;
  PERFORM public.contacts_remember_address(contact_id, 'email', email, 'hovory', created_at) FROM client_leads WHERE contact_id IS NOT NULL AND email IS NOT NULL;
  PERFORM public.contacts_remember_address(contact_id, 'phone', phone, 'hovory', created_at) FROM client_leads WHERE contact_id IS NOT NULL AND phone IS NOT NULL;

  IF to_regclass('public.meeting_guests') IS NOT NULL THEN
    PERFORM public.contacts_remember_address(contact_id, 'email', email, 'schuzka', created_at) FROM meeting_guests WHERE contact_id IS NOT NULL AND email IS NOT NULL;
    PERFORM public.contacts_remember_address(contact_id, 'phone', phone, 'schuzka', created_at) FROM meeting_guests WHERE contact_id IS NOT NULL AND phone IS NOT NULL;
  END IF;
  IF to_regclass('public.consultation_slots') IS NOT NULL THEN
    PERFORM public.contacts_remember_address(contact_id, 'email', client_email, 'konzultace', scheduled_at) FROM consultation_slots WHERE contact_id IS NOT NULL AND client_email IS NOT NULL;
  END IF;
  IF to_regclass('public.agent_leads') IS NOT NULL THEN
    PERFORM public.contacts_remember_address(contact_id, 'email', client_email, 'poptavka', received_at) FROM agent_leads WHERE contact_id IS NOT NULL AND client_email IS NOT NULL;
    PERFORM public.contacts_remember_address(contact_id, 'phone', client_phone, 'poptavka', received_at) FROM agent_leads WHERE contact_id IS NOT NULL AND client_phone IS NOT NULL;
  END IF;
  IF to_regclass('public.outreach_leads') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'outreach_leads' AND column_name = 'contact_id') THEN
    PERFORM public.contacts_remember_address(contact_id, 'email', email, 'asistent', received_at) FROM outreach_leads WHERE contact_id IS NOT NULL AND email IS NOT NULL;
    PERFORM public.contacts_remember_address(contact_id, 'phone', phone, 'asistent', received_at) FROM outreach_leads WHERE contact_id IS NOT NULL AND phone IS NOT NULL;
  END IF;
  IF to_regclass('public.cold_leads') IS NOT NULL THEN
    PERFORM public.contacts_remember_address(contact_id, 'email', email, 'cold', created_at) FROM cold_leads WHERE contact_id IS NOT NULL AND email IS NOT NULL;
    PERFORM public.contacts_remember_address(contact_id, 'phone', phone, 'cold', created_at) FROM cold_leads WHERE contact_id IS NOT NULL;
  END IF;
  RAISE NOTICE 'Síť kontaktů: % adres u % kontaktů.',
    (SELECT count(*) FROM contact_addresses), (SELECT count(DISTINCT contact_id) FROM contact_addresses);
END
$$;

-- ─── Výmaz na žádost bere i dřívější adresy (156 + R-198) ───────────────────
CREATE OR REPLACE FUNCTION public.admin_erase_contact(p_contact uuid)
RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  v_root uuid;
  v_ids uuid[];
  v_emails text[];
  v_phones text[];
  v_leads uuid[];
  v_projects uuid[];
  v_slots uuid[];
  v_outreach uuid[];
  v_outreach_ext text[];
  v_events uuid[];
  v_google text[];
  v_all uuid[];
  v_member record;
  n integer;
  r jsonb := '{}'::jsonb;
BEGIN
  SELECT coalesce(merged_into, id) INTO v_root FROM contacts WHERE id = p_contact;
  IF v_root IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT array_agg(id),
         array_agg(DISTINCT lower(email)) FILTER (WHERE email IS NOT NULL AND email <> ''),
         array_agg(DISTINCT phone) FILTER (WHERE phone IS NOT NULL AND phone <> '')
    INTO v_ids, v_emails, v_phones
    FROM contacts WHERE id = v_root OR merged_into = v_root;
  v_emails := coalesce(v_emails, '{}'); v_phones := coalesce(v_phones, '{}');

  -- Síť kontaktů (R-198): i dřívější a další e-maily a telefony kontaktu.
  -- Adresu, kterou má i jiný kontakt (třeba společné info@firma.cz), ne:
  -- výmaz jednoho člověka nesmí smazat Hovory a zakázky někoho jiného.
  IF to_regclass('public.contact_addresses') IS NOT NULL THEN
    SELECT v_emails || coalesce(array_agg(DISTINCT a.value) FILTER (WHERE a.kind = 'email' AND NOT a.value = ANY(v_emails)), '{}'),
           v_phones || coalesce(array_agg(DISTINCT a.value) FILTER (WHERE a.kind = 'phone' AND NOT a.value = ANY(v_phones)), '{}')
      INTO v_emails, v_phones
      FROM contact_addresses a
     WHERE a.contact_id = ANY(v_ids)
       AND NOT EXISTS (SELECT 1 FROM contact_addresses b
                        WHERE b.kind = a.kind AND b.value = a.value AND NOT b.contact_id = ANY(v_ids))
       AND NOT EXISTS (SELECT 1 FROM contacts o
                        WHERE NOT o.id = ANY(v_ids)
                          AND ((a.kind = 'email' AND o.email IS NOT NULL AND lower(o.email) = a.value)
                            OR (a.kind = 'phone' AND o.phone = a.value)));
  END IF;

  SELECT coalesce(array_agg(id), '{}') INTO v_leads FROM client_leads
   WHERE contact_id = ANY(v_ids) OR lower(email) = ANY(v_emails) OR phone = ANY(v_phones);
  SELECT coalesce(array_agg(id), '{}') INTO v_projects FROM projects
   WHERE contact_id = ANY(v_ids) OR lower(client_email) = ANY(v_emails) OR client_phone = ANY(v_phones);
  SELECT coalesce(array_agg(id), '{}') INTO v_slots FROM consultation_slots
   WHERE project_id = ANY(v_projects) OR contact_id = ANY(v_ids) OR lower(client_email) = ANY(v_emails);

  v_outreach := '{}'; v_outreach_ext := '{}';
  IF to_regclass('public.outreach_leads') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(array_agg(id), ''{}''), coalesce(array_agg(external_id), ''{}'') FROM outreach_leads
              WHERE contact_id = ANY($1) OR lower(email) = ANY($2) OR phone = ANY($3)'
      INTO v_outreach, v_outreach_ext USING v_ids, v_emails, v_phones;
  END IF;

  SELECT coalesce(array_agg(id), '{}'),
         coalesce(array_agg(google_event_id) FILTER (WHERE google_event_id IS NOT NULL), '{}')
    INTO v_events, v_google
    FROM calendar_events
   WHERE lead_id = ANY(v_leads) OR project_id = ANY(v_projects) OR consultation_slot_id = ANY(v_slots)
      OR outreach_lead_id = ANY(v_outreach) OR lower(invite_to) = ANY(v_emails) OR meeting_phone = ANY(v_phones);

  -- Klientský prostor: členové se stejným e-mailem (R-131).
  IF to_regclass('portal.members') IS NOT NULL AND cardinality(v_emails) > 0 THEN
    n := 0;
    FOR v_member IN EXECUTE 'SELECT id FROM portal.members WHERE lower(email) = ANY($1)' USING v_emails LOOP
      PERFORM public.portal_erase_member(v_member.id, false);
      n := n + 1;
    END LOOP;
    r := r || jsonb_build_object('portal_members', n);
  END IF;

  -- Kalendář: připomínky pryč, události bez údajů klienta (čas zůstává jako obsazený).
  IF to_regclass('public.meeting_reminders') IS NOT NULL THEN
    EXECUTE 'DELETE FROM meeting_reminders WHERE event_id = ANY($1)' USING v_events;
  END IF;
  UPDATE calendar_events SET
    title = 'Schůzka se smazaným klientem', description = NULL,
    invite_to = NULL, invite_subject = NULL, invite_body = NULL, invite_demo_url = NULL,
    meeting_phone = NULL, client_title = NULL, client_note = NULL,
    google_event_id = NULL, meet_url = NULL, outreach_lead_id = NULL
   WHERE id = ANY(v_events);
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('events', n);

  UPDATE consultation_slots SET client_wish = NULL, client_email = NULL, contact_id = NULL,
    channel_other_text = NULL, meeting_link = NULL
   WHERE id = ANY(v_slots);
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('consultations', n);

  -- Hovory (poznámky jdou kaskádou) a AI leady.
  DELETE FROM client_leads WHERE id = ANY(v_leads);
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('leads', n);
  IF to_regclass('public.agent_leads') IS NOT NULL THEN
    EXECUTE 'DELETE FROM agent_leads WHERE contact_id = ANY($1) OR lower(client_email) = ANY($2) OR client_phone = ANY($3)'
      USING v_ids, v_emails, v_phones;
    GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('agent_leads', n);
  END IF;

  -- AI asistent z Growth OS: firma, hovory s přepisy a e-maily.
  IF cardinality(v_outreach) > 0 THEN
    IF to_regclass('public.outreach_calls') IS NOT NULL THEN
      EXECUTE 'DELETE FROM outreach_calls WHERE lead_external_id = ANY($1)' USING v_outreach_ext;
    END IF;
    IF to_regclass('public.outreach_emails') IS NOT NULL THEN
      EXECUTE 'DELETE FROM outreach_emails WHERE lead_external_id = ANY($1)' USING v_outreach_ext;
    END IF;
    EXECUTE 'DELETE FROM outreach_leads WHERE id = ANY($1)' USING v_outreach;
    GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('outreach_leads', n);
  END IF;

  -- Schůzky ze ZakazIQ Voice s klientem (přepis je jeho řeč).
  IF to_regclass('public.voice_meetings') IS NOT NULL THEN
    EXECUTE 'DELETE FROM voice_meetings WHERE contact_id = ANY($1)' USING v_ids;
    GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('voice_meetings', n);
  END IF;

  -- Zakázky: anonymizovat, peníze nechat. Nový public_token zavře odkaz /p.
  UPDATE projects SET
    client_name = 'Smazaný klient', client_email = NULL, client_phone = NULL, company = NULL,
    notes = NULL, description = NULL, project_url = NULL, handover = NULL, contact_id = NULL,
    public_token = gen_random_uuid(), updated_at = now()
   WHERE id = ANY(v_projects);
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('projects', n);

  IF cardinality(v_projects) > 0 THEN
    DELETE FROM project_memory WHERE scope = 'project' AND ref_id = ANY(v_projects);
    IF to_regclass('public.client_messages') IS NOT NULL THEN
      EXECUTE 'DELETE FROM client_messages WHERE project_id = ANY($1)' USING v_projects; END IF;
    IF to_regclass('public.project_notes') IS NOT NULL THEN
      EXECUTE 'DELETE FROM project_notes WHERE project_id = ANY($1)' USING v_projects; END IF;
    IF to_regclass('public.progress_updates') IS NOT NULL THEN
      EXECUTE 'UPDATE progress_updates SET description = NULL WHERE project_id = ANY($1)' USING v_projects; END IF;
    IF to_regclass('public.client_requests') IS NOT NULL THEN
      EXECUTE 'DELETE FROM client_requests WHERE project_id = ANY($1)' USING v_projects; END IF;
    IF to_regclass('public.project_activity') IS NOT NULL THEN
      EXECUTE 'DELETE FROM project_activity WHERE project_id = ANY($1)' USING v_projects; END IF;
    IF to_regclass('public.meeting_summaries') IS NOT NULL THEN
      EXECUTE 'DELETE FROM meeting_summaries WHERE project_id = ANY($1)' USING v_projects; END IF;
    IF to_regclass('public.client_feedback') IS NOT NULL THEN
      EXECUTE 'UPDATE client_feedback SET content = NULL WHERE project_id = ANY($1)' USING v_projects; END IF;
    IF to_regclass('public.project_surveys') IS NOT NULL THEN
      EXECUTE 'UPDATE project_surveys SET reference_text = NULL, improve_text = NULL, reviewer_role = NULL, consent = false
                WHERE project_id = ANY($1)' USING v_projects; END IF;
    IF to_regclass('public.invoice_drafts') IS NOT NULL THEN
      EXECUTE 'DELETE FROM invoice_drafts WHERE project_id = ANY($1) AND status <> ''issued''' USING v_projects; END IF;
    IF to_regclass('public.invoice_recurring') IS NOT NULL THEN
      EXECUTE 'DELETE FROM invoice_recurring WHERE project_id = ANY($1)' USING v_projects; END IF;
    -- Podklady od klienta pryč i se souborem; smlouvy a dokumenty od Kryštofa zůstávají.
    IF to_regclass('public.project_documents') IS NOT NULL THEN
      EXECUTE 'INSERT INTO storage_deletions(path, bucket)
                 SELECT storage_path, ''chat-prilohy'' FROM project_documents
                  WHERE project_id = ANY($1) AND uploaded_by = ''client'' AND storage_path IS NOT NULL
               ON CONFLICT (path) DO NOTHING' USING v_projects;
      EXECUTE 'DELETE FROM project_documents WHERE project_id = ANY($1) AND uploaded_by = ''client''' USING v_projects;
    END IF;
  END IF;

  IF to_regclass('public.completed_projects_archiv') IS NOT NULL THEN
    EXECUTE 'UPDATE completed_projects_archiv SET client_name = ''Smazaný klient'', client_email = NULL, company = NULL, notes = NULL, contact_id = NULL
              WHERE contact_id = ANY($1) OR source_project_id = ANY($2) OR migrated_project_id = ANY($2)'
      USING v_ids, v_projects;
  END IF;

  -- Upozornění ve zvonku, která na ně odkazují (titulek nese jméno).
  v_all := v_ids || v_leads || v_projects || v_outreach;
  DELETE FROM notifications nt
   WHERE nt.link IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(v_all) x WHERE nt.link LIKE '%' || x::text || '%');
  GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('notifications', n);

  -- Kontakt sám; kaskádou rozbory, nabídky, přepisy z Wispr Flow, triggerem paměť (R-101).
  DELETE FROM contacts WHERE id = ANY(v_ids) AND id <> v_root;
  DELETE FROM contacts WHERE id = v_root;
  r := r || jsonb_build_object('contacts', cardinality(v_ids));

  RETURN r || jsonb_build_object('google_event_ids', to_jsonb(v_google));
END
$$;
REVOKE ALL ON FUNCTION public.admin_erase_contact(uuid) FROM PUBLIC;

-- Práva pro roli adminu bez DDL (R-165).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON contact_addresses TO admin_app;
    GRANT EXECUTE ON FUNCTION public.contacts_remember_address(uuid, text, text, text, timestamptz) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.contacts_norm_email(text) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.contacts_norm_phone(text) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.admin_erase_contact(uuid) TO admin_app;
  END IF;
END
$$;
