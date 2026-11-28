-- 148: Hlídání provozu (SP04, LAUNCH-PLAN Fáze 5).
--
-- csp_reports — hlášení porušení Content-Security-Policy z prohlížečů
--   (/api/public/csp-report). Jen denní agregát: direktiva, zdroj (origin nebo
--   klíčové slovo), cesta bez dotazu a s nahrazenými id, počet. Žádná IP,
--   žádný User-Agent, žádné celé URL. Úklid po 90 dnech dělá denní souhrn.
-- cron_runs — kdy který cron naposledy doběhl a jestli bez chyby. Denní souhrn
--   podle toho pozná cron, který neběžel. Chyba jen jako krátký kód (≤ 200 znaků).
--
-- Obě tabulky čte a píše jen admin (vlastník tabulek, DATABASE_URL). ws_app ani
-- portal_app do public nemají přístup. Idempotentní: druhý běh nic nezmění.

CREATE TABLE IF NOT EXISTS csp_reports (
  day         date        NOT NULL,
  directive   text        NOT NULL CHECK (directive ~ '^[a-z-]{1,40}$'),
  source      text        NOT NULL CHECK (length(source) BETWEEN 1 AND 120),
  path        text        NOT NULL CHECK (length(path) BETWEEN 1 AND 120),
  disposition text        NOT NULL DEFAULT 'enforce' CHECK (disposition IN ('enforce', 'report')),
  count       integer     NOT NULL DEFAULT 1 CHECK (count > 0),
  first_at    timestamptz NOT NULL DEFAULT now(),
  last_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, directive, source, path, disposition)
);

CREATE INDEX IF NOT EXISTS csp_reports_last_at_idx ON csp_reports (last_at);

COMMENT ON TABLE csp_reports IS
  'Porušení CSP po dnech (SP04). Bez IP a osobních údajů, cesta bez dotazu, id nahrazená :id. Mazání po 90 dnech.';

CREATE TABLE IF NOT EXISTS cron_runs (
  name        text        PRIMARY KEY CHECK (name ~ '^[a-z0-9-]{1,40}$'),
  last_run_at timestamptz NOT NULL,
  last_ok     boolean     NOT NULL,
  last_error  text        CHECK (last_error IS NULL OR length(last_error) <= 200)
);

COMMENT ON TABLE cron_runs IS
  'Poslední běh každého cronu (SP04). Denní souhrn provozu z ní pozná cron, který neběžel nebo spadl.';
