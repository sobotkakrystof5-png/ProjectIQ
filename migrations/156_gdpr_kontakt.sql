-- 156 · GDPR kontaktu v adminu (plán Z3, R-172 D-Z2–D-Z4)
--
-- 1. admin_erase_contact(id) — výmaz kontaktu na žádost. Bere celou rodinu
--    sloučených kontaktů (R-095) a k nim řádky v Hovorech, zakázkách, kalendáři,
--    AI asistentovi a Voice podle vazby nebo stejného e-mailu či telefonu.
--    Zakázky se ANONYMIZUJÍ (částky a příjmy zůstanou, daně sedí), vystavené
--    faktury se nemění (daňový doklad, GDPR čl. 17 odst. 3 písm. b). Zbytek se maže.
--    Vrací počty a google_event_id schůzek, které má aplikace smazat i v Googlu.
-- 2. purge_contact_retention() — denní úklid (cron client-retention):
--    firmy od Growth OS 12 měsíců od posledního snímku (D-Z3), kontakty
--    z Growth OS bez zakázky a bez pohybu po stejné době, předávací dokument
--    hotové zakázky 3 roky bez pohybu (R-076).
--
-- Volitelné tabulky z pozdějších migrací se hledají přes to_regclass, takže
-- funkce běží i na databázi, která některou nemá. Idempotentní.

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

CREATE OR REPLACE FUNCTION public.purge_contact_retention(p_months integer DEFAULT 12)
RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  v_cutoff timestamptz := now() - make_interval(months => p_months);
  v_ext text[];
  n_outreach integer := 0;
  n_contacts integer := 0;
  n_handover integer := 0;
BEGIN
  IF to_regclass('public.outreach_leads') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(array_agg(external_id), ''{}'') FROM outreach_leads
              WHERE greatest(coalesce(source_updated_at, received_at), coalesce(updated_at, received_at), coalesce(admin_changed_at, received_at)) < $1'
      INTO v_ext USING v_cutoff;
    IF cardinality(v_ext) > 0 THEN
      IF to_regclass('public.outreach_calls') IS NOT NULL THEN
        EXECUTE 'DELETE FROM outreach_calls WHERE lead_external_id = ANY($1)' USING v_ext; END IF;
      IF to_regclass('public.outreach_emails') IS NOT NULL THEN
        EXECUTE 'DELETE FROM outreach_emails WHERE lead_external_id = ANY($1)' USING v_ext; END IF;
      EXECUTE 'DELETE FROM outreach_leads WHERE external_id = ANY($1)' USING v_ext;
      GET DIAGNOSTICS n_outreach = ROW_COUNT;
    END IF;
  END IF;

  -- Kontakt od robota bez zakázky, bez Hovorů, bez firmy v asistentovi a bez pohybu.
  DELETE FROM contacts c
   WHERE c.source = 'growth-os' AND c.merged_into IS NULL
     AND greatest(c.created_at, coalesce(c.updated_at, c.created_at), coalesce(c.last_seen_at, c.created_at)) < v_cutoff
     AND NOT EXISTS (SELECT 1 FROM contacts m WHERE m.merged_into = c.id)
     AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.contact_id = c.id)
     AND NOT EXISTS (SELECT 1 FROM client_leads l WHERE l.contact_id = c.id)
     AND (to_regclass('public.outreach_leads') IS NULL
          OR NOT EXISTS (SELECT 1 FROM outreach_leads o WHERE o.contact_id = c.id));
  GET DIAGNOSTICS n_contacts = ROW_COUNT;

  -- Předávací dokument hotové zakázky po 3 letech bez pohybu (R-076).
  UPDATE projects SET handover = NULL
   WHERE handover IS NOT NULL AND status IN ('done', 'paid')
     AND coalesce(updated_at, closed_at, created_at) < now() - interval '3 years';
  GET DIAGNOSTICS n_handover = ROW_COUNT;

  RETURN jsonb_build_object('outreach_leads', n_outreach, 'contacts', n_contacts, 'handover', n_handover);
END
$$;
REVOKE ALL ON FUNCTION public.purge_contact_retention(integer) FROM PUBLIC;

-- Admin běží rolí admin_app (R-165); výchozí práva z admin-grants.sql platí jen
-- pro funkce založené vlastníkem, tohle je pojistka pro jinou roli migrace.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT EXECUTE ON FUNCTION public.admin_erase_contact(uuid) TO admin_app;
    GRANT EXECUTE ON FUNCTION public.purge_contact_retention(integer) TO admin_app;
  END IF;
END
$$;
