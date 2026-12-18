-- 183 · Novinky ZakazIQ v klientském prostoru (R-195)
--
-- portal_app do schématu ws nevidí. Zveřejněné novinky pro klientský prostor
-- (ws.product_news s audience = 'klient', migrace 182) vydá jen tahle
-- funkce: nadpis, text, štítek a datum, nejvýš 20 a jen z posledních 120 dní.
-- Nic o účtech ani klientech, obsah je pro všechny členy prostoru stejný.
--
-- plpgsql, ať jde funkci založit i v testech bez schématu ws (tělo se
-- kontroluje až při volání). Práva: scripts/portal-grants.sql.

CREATE OR REPLACE FUNCTION portal.product_news(p_limit integer DEFAULT 5)
RETURNS TABLE (id uuid, title text, body text, tag text, published_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RETURN QUERY
    SELECT n.id, n.title, n.body, n.tag, n.published_at
    FROM ws.product_news n
    WHERE n.audience = 'klient'
      AND n.published_at IS NOT NULL
      AND n.published_at <= now()
      AND n.published_at > now() - interval '120 days'
    ORDER BY n.published_at DESC
    LIMIT least(greatest(coalesce(p_limit, 5), 1), 20);
END
$$;

REVOKE ALL ON FUNCTION portal.product_news(integer) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN
    GRANT EXECUTE ON FUNCTION portal.product_news(integer) TO portal_app;
  END IF;
END
$$;
