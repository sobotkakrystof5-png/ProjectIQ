-- Migrace 187: pevná cesta schémat (search_path) u funkcí bez ní (R-200, DECISIONS #093)
--
-- Supabase hlásí 32 funkcí s „role mutable search_path": funkce hledá tabulky
-- a funkce v cestě toho, kdo ji volá. Kdo smí zakládat objekty ve schématu
-- z cesty, mohl by podstrčit vlastní tabulku nebo funkci stejného jména.
--
-- Tady se 28 funkcím v plpgsql nastaví cesta `public, extensions, pg_temp`.
-- Je to přesně cesta, se kterou dnes běží: výchozí cesta databáze je
-- "$user", public, extensions, role aplikace jiné nastavení nemají a aplikace
-- si cestu sama nemění. pg_temp na konci, aby dočasné objekty nic nezakryly.
-- Funkce v plpgsql se do dotazu nikdy nevkládají, takže se nic nezpomalí.
--
-- Záměrně beze změny zůstávají čtyři SQL funkce: ws.current_account(),
-- portal.current_client(), is_alteno_pending() a is_vizeon_pending(). První
-- dvě volá 64 pravidel RLS a Postgres je vkládá rovnou do dotazu; nastavená
-- cesta by vkládání vypnula a zpomalila každý řádek. Všechny čtyři volají jen
-- vestavěné funkce a operátory, které se hledají v pg_catalog jako první,
-- takže je podstrčit nejde.
--
-- Idempotentní: chybějící funkce (testy, databáze bez hooku) se přeskočí.

DO $$
DECLARE
  f text;
  fns text[] := ARRAY[
    'public.admin_invoice_freeze()',
    'public.admin_invoice_no_delete()',
    'public.before_user_created_jen_admin(jsonb)',
    'public.expire_ai_suggestions()',
    'public.generate_recurring_costs(date,integer)',
    'public.offer_proposals_follow_project()',
    'public.outreach_leads_admin_changed()',
    'public.project_memory_forget()',
    'public.project_phases_progress()',
    'public.projects_lead_confirmed_sync()',
    'public.purge_client_retention(integer)',
    'public.purge_memory_retention(integer,integer)',
    'public.purge_offer_proposals()',
    'public.purge_offer_research()',
    'public.purge_outreach_emails()',
    'public.purge_outreach_retention()',
    'public.voice_forget_dictations()',
    'ws.add_touch_trigger(regclass)',
    'ws.close_account(uuid,text)',
    'ws.enable_account_rls(regclass,text)',
    'ws.erase_customer(uuid,uuid,text)',
    'ws.finish_scheduled_close(uuid)',
    'ws.loyalty_add_stamps(uuid,uuid,uuid,integer,date,uuid,uuid,text,text,text)',
    'ws.merge_customers(uuid,uuid,uuid,text)',
    'ws.reopen_account(uuid,text)',
    'ws.schedule_close_account(uuid,text)',
    'ws.touch_updated_at()',
    'ws.unschedule_close_account(uuid,text)'
  ];
BEGIN
  FOREACH f IN ARRAY fns LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions, pg_temp', to_regprocedure(f));
    END IF;
  END LOOP;
END
$$;
