-- Tým TM10 (R-214): data týmu při výmazu kontaktu klienta (GDPR, Z3).
--
-- team.erase_for_contact(kontakt) běží v téže dávce těsně PŘED
-- admin_erase_contact (lib/admin/contact-gdpr.ts), dokud zakázky ještě nesou
-- kontakt a e-mail klienta. Zakázky kontaktu hledá stejně jako výmaz
-- (kontakt i sloučené, jejich e-maily a telefony včetně adres z 185, které
-- nemá nikdo jiný). U těch zakázek:
--   - hovory týmu (team.calls) pryč — shrnutí je o klientovi,
--   - zápisy práce zůstanou jako čas a čísla, ale bez textu, odkazu a souborů
--     (soubory do fronty storage_deletions),
--   - úkoly zůstanou kvůli číslům týmu, ale bez názvu, zadání a vrácení;
--     odevzdání bez textu, odkazů a souborů; poznámky v historii úkolu pryč,
--   - upozornění týmu k zakázce pryč.
-- Vrátí počty a schůzky týmu s událostí v Googlu (člověk + id události),
-- které server smaže tokenem toho člověka; jinak by v jeho kalendáři zůstaly.
-- Zprávy týmu v chatu s klientem jsou jako Kryštofovy odpovědi (portal_erase_member).
--
-- Vyžaduje 195–203 a 156/185. Aditivní a idempotentní.

CREATE OR REPLACE FUNCTION team.erase_for_contact(p_contact uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_root uuid;
  v_ids uuid[];
  v_emails text[];
  v_phones text[];
  v_projects uuid[];
  v_tasks uuid[];
  v_meetings jsonb := '[]'::jsonb;
  n integer;
  r jsonb := '{}'::jsonb;
BEGIN
  SELECT coalesce(merged_into, id) INTO v_root FROM public.contacts WHERE id = p_contact;
  IF v_root IS NULL THEN RETURN jsonb_build_object('meetings', '[]'::jsonb); END IF;

  SELECT array_agg(id),
         array_agg(DISTINCT lower(email)) FILTER (WHERE email IS NOT NULL AND email <> ''),
         array_agg(DISTINCT phone) FILTER (WHERE phone IS NOT NULL AND phone <> '')
    INTO v_ids, v_emails, v_phones
    FROM public.contacts WHERE id = v_root OR merged_into = v_root;
  v_emails := coalesce(v_emails, '{}'); v_phones := coalesce(v_phones, '{}');

  -- Stejně jako admin_erase_contact (185): adresy, které nemá jiný kontakt.
  IF to_regclass('public.contact_addresses') IS NOT NULL THEN
    EXECUTE $q$
      SELECT $2 || coalesce(array_agg(DISTINCT a.value) FILTER (WHERE a.kind = 'email' AND NOT a.value = ANY($2)), '{}'),
             $3 || coalesce(array_agg(DISTINCT a.value) FILTER (WHERE a.kind = 'phone' AND NOT a.value = ANY($3)), '{}')
        FROM public.contact_addresses a
       WHERE a.contact_id = ANY($1)
         AND NOT EXISTS (SELECT 1 FROM public.contact_addresses b
                          WHERE b.kind = a.kind AND b.value = a.value AND NOT b.contact_id = ANY($1))
         AND NOT EXISTS (SELECT 1 FROM public.contacts o
                          WHERE NOT o.id = ANY($1)
                            AND ((a.kind = 'email' AND o.email IS NOT NULL AND lower(o.email) = a.value)
                              OR (a.kind = 'phone' AND o.phone = a.value)))
    $q$ INTO v_emails, v_phones USING v_ids, v_emails, v_phones;
  END IF;

  SELECT coalesce(array_agg(id), '{}') INTO v_projects FROM public.projects
   WHERE contact_id = ANY(v_ids) OR lower(client_email) = ANY(v_emails) OR client_phone = ANY(v_phones);

  -- Schůzky týmu: vrátit dřív, než je admin_erase_contact anonymizuje.
  SELECT coalesce(jsonb_agg(jsonb_build_object('member', e.organizer_member_id, 'google', e.google_event_id)), '[]'::jsonb)
    INTO v_meetings
    FROM public.calendar_events e
   WHERE e.organizer_member_id IS NOT NULL AND e.google_event_id IS NOT NULL
     AND (e.project_id = ANY(v_projects) OR lower(e.invite_to) = ANY(v_emails));
  r := r || jsonb_build_object('team_meetings', jsonb_array_length(v_meetings));

  IF cardinality(v_projects) > 0 THEN
    DELETE FROM team.calls WHERE project_id = ANY(v_projects);
    GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('team_calls', n);

    INSERT INTO public.storage_deletions (path, bucket)
      SELECT f.storage_path, 'chat-prilohy' FROM team.work_log_files f JOIN team.work_log l ON l.id = f.log_id
       WHERE l.project_id = ANY(v_projects)
    ON CONFLICT (path) DO NOTHING;
    DELETE FROM team.work_log_files f USING team.work_log l WHERE l.id = f.log_id AND l.project_id = ANY(v_projects);
    UPDATE team.work_log SET what = 'Práce u smazaného klienta', how = NULL, place = NULL, link = NULL
     WHERE project_id = ANY(v_projects);
    GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('team_work_logs', n);

    SELECT coalesce(array_agg(id), '{}') INTO v_tasks FROM team.tasks WHERE project_id = ANY(v_projects);
    IF cardinality(v_tasks) > 0 THEN
      INSERT INTO public.storage_deletions (path, bucket)
        SELECT f.storage_path, 'chat-prilohy' FROM team.delivery_files f WHERE f.task_id = ANY(v_tasks)
      ON CONFLICT (path) DO NOTHING;
      DELETE FROM team.delivery_files WHERE task_id = ANY(v_tasks);
      UPDATE team.deliveries SET what = 'Odevzdáno u smazaného klienta', how = NULL, links = '[]'::jsonb WHERE task_id = ANY(v_tasks);
      UPDATE team.task_events SET body = NULL WHERE task_id = ANY(v_tasks);
      UPDATE team.tasks SET title = 'Úkol u smazaného klienta', brief = NULL, feedback = NULL WHERE id = ANY(v_tasks);
    END IF;
    r := r || jsonb_build_object('team_tasks', cardinality(v_tasks));

    DELETE FROM team.notifications WHERE project_id = ANY(v_projects);
    GET DIAGNOSTICS n = ROW_COUNT; r := r || jsonb_build_object('team_notifications', n);
  END IF;

  RETURN r || jsonb_build_object('meetings', v_meetings);
END $$;

REVOKE ALL ON FUNCTION team.erase_for_contact(uuid) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION team.erase_for_contact(uuid) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION team.erase_for_contact(uuid) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT EXECUTE ON FUNCTION team.erase_for_contact(uuid) TO admin_app;
  END IF;
  -- team_app ji nesmí (výmaz dělá jen Kryštof).
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'team_app') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION team.erase_for_contact(uuid) FROM team_app';
  END IF;
END $$;
