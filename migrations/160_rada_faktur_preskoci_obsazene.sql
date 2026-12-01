-- Migrace 160: řada faktur přeskočí čísla, která už v evidenci jsou
--
-- Chyba (2026-12-01): oprava faktury 2026002 padala na „Tohle číslo faktury
-- už v evidenci je." Další číslo řady se počítalo jen z počítadla
-- `admin_settings.invoice_sequences` a z `MAX(number_seq)`. Nahrané PDF
-- (archiv, `number_seq` NULL) s číslem 2026003 tím pádem řada neviděla,
-- vystavila 2026003 znovu a narazila na `invoices_number_issued_key`.
--
-- Oprava: po výpočtu dalšího čísla se přeskočí každé číslo, které už nese
-- jiná vystavená faktura (`direction = 'issued'`), a počítadlo se posune
-- za něj. Přijaté faktury (čísla dodavatelů) se nepočítají, stejně jako
-- v unikátním indexu. Vše ostatní je beze změny z migrace 140.
--
-- Idempotentní (CREATE OR REPLACE), bez změny dat. Starý build funguje dál.

CREATE OR REPLACE FUNCTION admin_invoice_issue(p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_year      text := left(p_data->>'issued_on', 4);
  v_seq       jsonb;
  v_n         integer;
  v_net       numeric;
  v_vat       numeric;
  v_amount    numeric;
  v_claimed   numeric := NULLIF(p_data->>'amount', '')::numeric;
  v_items     jsonb := p_data->'items';
  v_id        uuid;
  v_contact   jsonb := NULLIF(jsonb_strip_nulls(jsonb_build_object(
                 'email', NULLIF(left(btrim(p_data->'client_contact'->>'email'), 254), ''),
                 'phone', NULLIF(left(btrim(p_data->'client_contact'->>'phone'), 40), '')
               )), '{}'::jsonb);
BEGIN
  IF v_year !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'admin_invoice_bad_date' USING ERRCODE = '22007';
  END IF;
  IF v_items IS NULL OR jsonb_typeof(v_items) <> 'array'
     OR jsonb_array_length(v_items) < 1 OR jsonb_array_length(v_items) > 50 THEN
    RAISE EXCEPTION 'admin_invoice_items' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(SUM(net), 0), COALESCE(SUM(round(net * COALESCE((item->>'vatRate')::numeric, 0) / 100)), 0)
    INTO v_net, v_vat
  FROM jsonb_array_elements(v_items) AS item,
       LATERAL (SELECT round((item->>'quantity')::numeric * round((item->>'unitPrice')::numeric * 100)) AS net) AS calc;

  v_amount := (v_net + v_vat) / 100;
  IF v_claimed IS NOT NULL AND abs(v_claimed - v_amount) > 0.004 THEN
    RAISE EXCEPTION 'admin_invoice_amount_mismatch' USING ERRCODE = '23514';
  END IF;

  SELECT invoice_sequences INTO v_seq FROM public.admin_settings WHERE id = true FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.admin_settings (id) VALUES (true);
    SELECT invoice_sequences INTO v_seq FROM public.admin_settings WHERE id = true FOR UPDATE;
  END IF;

  SELECT GREATEST(
           COALESCE((v_seq->>v_year)::integer, 0),
           COALESCE(MAX(number_seq) - v_year::integer * 1000, 0)
         ) + 1
    INTO v_n
  FROM public.invoices
  WHERE number_seq BETWEEN v_year::integer * 1000 + 1 AND v_year::integer * 1000 + 999;

  -- Číslo už může nést nahrané PDF nebo ručně zapsaná faktura bez `number_seq`.
  WHILE v_n <= 999 AND EXISTS (
    SELECT 1 FROM public.invoices
    WHERE invoice_number = v_year || lpad(v_n::text, 3, '0') AND direction = 'issued'
  ) LOOP
    v_n := v_n + 1;
  END LOOP;

  IF v_n > 999 THEN
    RAISE EXCEPTION 'admin_invoice_sequence_full' USING ERRCODE = '23505';
  END IF;

  UPDATE public.admin_settings
     SET invoice_sequences = jsonb_set(COALESCE(v_seq, '{}'::jsonb), ARRAY[v_year], to_jsonb(v_n)),
         updated_at = now()
   WHERE id = true;

  INSERT INTO public.invoices (
    invoice_number, number_seq, direction, pdf_generated,
    project_id, client_name, client_ico, client_dic, client_address,
    issued_on, supplied_on, due_on, amount, vat_total, currency, note, items, issuer,
    invoice_kind, share_percent, settlement, client_contact
  ) VALUES (
    v_year || lpad(v_n::text, 3, '0'),
    v_year::integer * 1000 + v_n,
    'issued',
    true,
    NULLIF(p_data->>'project_id', '')::uuid,
    NULLIF(p_data->>'client_name', ''),
    NULLIF(p_data->>'client_ico', ''),
    NULLIF(p_data->>'client_dic', ''),
    NULLIF(p_data->>'client_address', ''),
    (p_data->>'issued_on')::date,
    NULLIF(p_data->>'supplied_on', '')::date,
    NULLIF(p_data->>'due_on', '')::date,
    v_amount,
    v_vat / 100,
    COALESCE(NULLIF(p_data->>'currency', ''), 'CZK'),
    NULLIF(p_data->>'note', ''),
    v_items,
    p_data->'issuer',
    NULLIF(p_data->>'invoice_kind', ''),
    NULLIF(p_data->>'share_percent', '')::numeric,
    CASE WHEN jsonb_typeof(p_data->'settlement') = 'object' THEN p_data->'settlement' END,
    v_contact
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END
$$;

-- Kontrola po spuštění:
--   SELECT prosrc LIKE '%invoice_number = v_year%' FROM pg_proc WHERE proname = 'admin_invoice_issue';  -- true
