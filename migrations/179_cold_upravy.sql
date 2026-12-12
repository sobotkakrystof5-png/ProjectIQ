-- Migrace 179: oprava dat cold callingu po úpravách sekce (R-192)
--
-- Jen data, schéma se nemění. Kód z R-192 běží i bez téhle migrace; ta jen
-- srovná dřívější zápisy s tím, jak se teď počítá.
--
-- Co migrace dělá:
--  1. Nevolat z 8. 12. 2026 → Nemá cenu volat. První den volání znamenalo
--     tlačítko Nevolat „web je v pořádku, nemá cenu volat" (výsledek Nemá cenu
--     volat přibyl až večer, R-187). Přepíšou se hovory s výsledkem Nevolat
--     z toho dne (pražský čas) a firmy, jejichž poslední hovor je jeden z nich.
--     Nevolat z dalších dnů zůstává, ten je opravdové „nevolejte nám".
--  2. Firma se schůzkou z cold callingu má v Hovorech stav Velký zájem, ne
--     Studený kontakt (dřív ji služba schůzek zakládala jako studenou).
--
-- Idempotentní: druhý běh už nic nenajde. Bez tabulek cold callingu nic nedělá.

DO $$
BEGIN
  IF to_regclass('public.cold_leads') IS NULL OR to_regclass('public.cold_calls') IS NULL THEN
    RAISE NOTICE 'Migrace 179: tabulky cold callingu nejsou, nic se nemění.';
    RETURN;
  END IF;

  -- ─── 1. Nevolat z 8. 12. → Nemá cenu volat ─────────────────────────────────
  -- Nejdřív firmy (podle hovorů, dokud mají ještě výsledek Nevolat), pak hovory.
  UPDATE cold_leads l
     SET status = 'no_point', last_outcome = 'no_point', updated_at = now()
   WHERE l.status = 'do_not_call'
     AND EXISTS (
       SELECT 1
         FROM cold_calls c
        WHERE c.lead_id = l.id
          AND c.outcome = 'do_not_call'
          AND (c.called_at AT TIME ZONE 'Europe/Prague')::date = DATE '2026-12-08'
          AND NOT EXISTS (SELECT 1 FROM cold_calls n WHERE n.lead_id = l.id AND n.called_at > c.called_at)
     );

  UPDATE cold_calls
     SET outcome = 'no_point'
   WHERE outcome = 'do_not_call'
     AND (called_at AT TIME ZONE 'Europe/Prague')::date = DATE '2026-12-08';

  -- ─── 2. Schůzka z cold callingu = Velký zájem v Hovorech ──────────────────
  IF to_regclass('public.client_leads') IS NOT NULL THEN
    UPDATE client_leads cl
       SET lead_status = 'hot', updated_at = now()
      FROM cold_leads l
     WHERE l.client_lead_id = cl.id
       AND l.status = 'meeting'
       AND cl.lead_status = 'cold';
  END IF;
END $$;
