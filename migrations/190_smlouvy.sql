-- Migrace 190 (SM01, R-205): Smlouvy v adminu
--
-- Model celé oblasti podle docs/admin/SMLOUVY-PLAN.md, oddíl 4:
--   contract_rules / contract_rule_suggestions  Pravidla, která AI čte vždy, a návrhy z ručních oprav
--   contract_templates / contract_examples      šablony druhů a Kryštofovy vzory
--   contracts / contract_versions               smlouva a každá její verze (kolonky + články)
--   contract_signatures                          záznam podpisu, jen přidávat
--   contract_files                               originály, kopie od klienta, exporty (bucket chat-prilohy, prefix smlouvy/)
--   contract_obligations                         co ze smlouvy plyne a do kdy
--   contract_chat / contract_ai_calls            AI chat u smlouvy, denní strop a cena
--   signature_assets                             podpis Kryštofa jako SVG, nikdy přes veřejnou adresu
--
-- Pojistky v databázi:
--   * podepsanou verzi (content_sha256 vyplněný) nejde změnit ani smazat,
--   * záznam podpisu jde jen přidat,
--   * podepsanou smlouvu nejde smazat.
-- Výjimka jen pro budoucí úklid po retenci: transakce s
-- SET LOCAL zakaziq.contract_purge = 'on'.
--
-- Jeden admin, bez account_id. Aditivní a idempotentní. Práva jen pro admin_app (R-165, R-200).

-- ---------------------------------------------------------------- Pravidla

CREATE TABLE IF NOT EXISTS contract_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  body text NOT NULL,
  source text NOT NULL DEFAULT 'manual',
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE contract_rules ADD CONSTRAINT contract_rules_body_check CHECK (char_length(body) <= 20000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_rules ADD CONSTRAINT contract_rules_source_check CHECK (source IN ('manual', 'learned'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS contract_rules_created_idx ON contract_rules (created_at DESC);

-- ---------------------------------------------------------------- Šablony a vzory

CREATE TABLE IF NOT EXISTS contract_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  title text NOT NULL,
  articles jsonb NOT NULL DEFAULT '[]'::jsonb,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE contract_templates ADD CONSTRAINT contract_templates_kind_check
    CHECK (kind IN ('dilo', 'sprava', 'nda', 'vlastni'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Jedna platná šablona na druh; starší verze zůstávají kvůli smlouvám, které z nich vznikly.
CREATE UNIQUE INDEX IF NOT EXISTS contract_templates_active_kind_key ON contract_templates (kind) WHERE active;

CREATE TABLE IF NOT EXISTS contract_examples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE contract_examples ADD CONSTRAINT contract_examples_kind_check
    CHECK (kind IN ('dilo', 'sprava', 'nda', 'vlastni', 'ostatni'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_examples ADD CONSTRAINT contract_examples_body_check CHECK (char_length(body) <= 200000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------- Smlouvy

CREATE TABLE IF NOT EXISTS contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text,
  kind text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  source text NOT NULL DEFAULT 'generated',
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  offer_proposal_id uuid REFERENCES offer_proposals(id) ON DELETE SET NULL,
  parent_contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  replaced_by_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  template_id uuid REFERENCES contract_templates(id) ON DELETE SET NULL,
  rules_version_id uuid REFERENCES contract_rules(id) ON DELETE SET NULL,
  counterparty jsonb NOT NULL DEFAULT '{}'::jsonb,
  our_party jsonb,
  valid_from date,
  valid_to date,
  auto_renew boolean NOT NULL DEFAULT false,
  notice_days integer,
  current_version_id uuid,
  signed_version_id uuid,
  signed_at timestamptz,
  sent_at timestamptz,
  sent_to text,
  sent_provider_id text,
  ended_at timestamptz,
  client_visible boolean NOT NULL DEFAULT true,
  client_reminders boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_kind_check
    CHECK (kind IN ('dilo', 'sprava', 'nda', 'vlastni', 'ostatni'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_status_check
    CHECK (status IN ('draft', 'signed', 'active', 'ended', 'terminated', 'replaced'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_source_check CHECK (source IN ('generated', 'uploaded'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_title_check CHECK (char_length(title) BETWEEN 1 AND 300);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_notice_check CHECK (notice_days IS NULL OR notice_days BETWEEN 0 AND 3650);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_validity_check CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- Podepsaná smlouva bez data podpisu nedává smysl (nahraná stará smlouva ho dostane z dokumentu).
DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_signed_check CHECK (status = 'draft' OR signed_at IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS contracts_number_key ON contracts (number) WHERE number IS NOT NULL;
CREATE INDEX IF NOT EXISTS contracts_status_idx ON contracts (status, valid_to);
CREATE INDEX IF NOT EXISTS contracts_contact_idx ON contracts (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS contracts_project_idx ON contracts (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS contracts_offer_idx ON contracts (offer_proposal_id) WHERE offer_proposal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS contracts_parent_idx ON contracts (parent_contract_id) WHERE parent_contract_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS contract_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  n integer NOT NULL,
  articles jsonb NOT NULL DEFAULT '[]'::jsonb,
  fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  author text NOT NULL DEFAULT 'krystof',
  instruction text,
  summary text,
  content_sha256 text,
  pdf_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, n)
);

DO $$ BEGIN
  ALTER TABLE contract_versions ADD CONSTRAINT contract_versions_author_check CHECK (author IN ('krystof', 'ai', 'import'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_versions ADD CONSTRAINT contract_versions_instruction_check CHECK (instruction IS NULL OR char_length(instruction) <= 4000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_current_version_fkey
    FOREIGN KEY (current_version_id) REFERENCES contract_versions(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contracts ADD CONSTRAINT contracts_signed_version_fkey
    FOREIGN KEY (signed_version_id) REFERENCES contract_versions(id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------- Podpis

CREATE TABLE IF NOT EXISTS contract_signatures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  version_id uuid NOT NULL REFERENCES contract_versions(id) ON DELETE RESTRICT,
  signed_at timestamptz NOT NULL DEFAULT now(),
  content_sha256 text NOT NULL,
  pdf_sha256 text,
  signature_sha256 text,
  ip text,
  user_agent text,
  auth_user_id text
);

CREATE INDEX IF NOT EXISTS contract_signatures_contract_idx ON contract_signatures (contract_id, signed_at);

CREATE TABLE IF NOT EXISTS signature_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  svg text NOT NULL,
  sha256 text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE signature_assets ADD CONSTRAINT signature_assets_svg_check
    CHECK (char_length(svg) BETWEEN 20 AND 200000 AND svg LIKE '<svg%');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS signature_assets_active_key ON signature_assets ((true)) WHERE active;

-- ---------------------------------------------------------------- Soubory

CREATE TABLE IF NOT EXISTS contract_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  kind text NOT NULL,
  storage_path text NOT NULL,
  mime text NOT NULL,
  size_bytes integer NOT NULL,
  sha256 text NOT NULL,
  original_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE contract_files ADD CONSTRAINT contract_files_kind_check
    CHECK (kind IN ('original', 'client_signed', 'signed_pdf', 'export'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_files ADD CONSTRAINT contract_files_size_check CHECK (size_bytes > 0 AND size_bytes <= 20971520);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_files ADD CONSTRAINT contract_files_path_check CHECK (storage_path LIKE 'smlouvy/%');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS contract_files_contract_idx ON contract_files (contract_id, kind);
CREATE UNIQUE INDEX IF NOT EXISTS contract_files_contract_sha_key ON contract_files (contract_id, sha256, kind);

-- ---------------------------------------------------------------- Povinnosti

CREATE TABLE IF NOT EXISTS contract_obligations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  party text NOT NULL DEFAULT 'us',
  title text NOT NULL,
  detail text,
  due_on date,
  recurrence text,
  recurrence_day integer,
  remind_days integer[] NOT NULL DEFAULT '{7,1}',
  status text NOT NULL DEFAULT 'suggested',
  source text NOT NULL DEFAULT 'manual',
  article_key text,
  client_visible boolean NOT NULL DEFAULT true,
  done_at timestamptz,
  last_reminded_for date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE contract_obligations ADD CONSTRAINT contract_obligations_party_check CHECK (party IN ('us', 'client'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_obligations ADD CONSTRAINT contract_obligations_status_check
    CHECK (status IN ('suggested', 'active', 'done', 'dropped'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_obligations ADD CONSTRAINT contract_obligations_source_check CHECK (source IN ('manual', 'ai'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_obligations ADD CONSTRAINT contract_obligations_recurrence_check
    CHECK ((recurrence IS NULL AND recurrence_day IS NULL)
        OR (recurrence = 'monthly' AND recurrence_day IS NOT NULL AND recurrence_day BETWEEN 1 AND 31)
        OR (recurrence = 'yearly' AND due_on IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_obligations ADD CONSTRAINT contract_obligations_title_check CHECK (char_length(title) BETWEEN 1 AND 300);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS contract_obligations_due_idx ON contract_obligations (status, due_on);
CREATE INDEX IF NOT EXISTS contract_obligations_contract_idx ON contract_obligations (contract_id);

-- ---------------------------------------------------------------- AI

CREATE TABLE IF NOT EXISTS contract_rule_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  text text NOT NULL,
  from_contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'suggested',
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);

DO $$ BEGIN
  ALTER TABLE contract_rule_suggestions ADD CONSTRAINT contract_rule_suggestions_status_check
    CHECK (status IN ('suggested', 'accepted', 'dropped'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS contract_chat (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  role text NOT NULL,
  text text NOT NULL,
  patch jsonb,
  applied_version_id uuid REFERENCES contract_versions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE contract_chat ADD CONSTRAINT contract_chat_role_check CHECK (role IN ('user', 'assistant'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE contract_chat ADD CONSTRAINT contract_chat_text_check CHECK (char_length(text) <= 20000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS contract_chat_contract_idx ON contract_chat (contract_id, created_at);

CREATE TABLE IF NOT EXISTS contract_ai_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid REFERENCES contracts(id) ON DELETE SET NULL,
  kind text NOT NULL,
  model text NOT NULL,
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE contract_ai_calls ADD CONSTRAINT contract_ai_calls_kind_check
    CHECK (kind IN ('fill', 'chat', 'import', 'obligations', 'learn'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS contract_ai_calls_created_idx ON contract_ai_calls (created_at);

-- ---------------------------------------------------------------- Pojistky

-- Podepsaná verze je neměnná.
CREATE OR REPLACE FUNCTION contract_version_frozen() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.content_sha256 IS NOT NULL AND coalesce(current_setting('zakaziq.contract_purge', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Podepsanou verzi smlouvy nejde změnit' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_contract_version_frozen ON contract_versions;
CREATE TRIGGER trg_contract_version_frozen BEFORE UPDATE OR DELETE ON contract_versions
  FOR EACH ROW EXECUTE FUNCTION contract_version_frozen();

-- Záznam podpisu jde jen přidat.
CREATE OR REPLACE FUNCTION contract_signature_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF coalesce(current_setting('zakaziq.contract_purge', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Záznam podpisu nejde změnit ani smazat' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_contract_signature_append_only ON contract_signatures;
CREATE TRIGGER trg_contract_signature_append_only BEFORE UPDATE OR DELETE ON contract_signatures
  FOR EACH ROW EXECUTE FUNCTION contract_signature_append_only();

-- Podepsanou smlouvu nejde smazat.
CREATE OR REPLACE FUNCTION contract_signed_undeletable() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.signed_at IS NOT NULL AND coalesce(current_setting('zakaziq.contract_purge', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Podepsanou smlouvu nejde smazat' USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS trg_contract_signed_undeletable ON contracts;
CREATE TRIGGER trg_contract_signed_undeletable BEFORE DELETE ON contracts
  FOR EACH ROW EXECUTE FUNCTION contract_signed_undeletable();

COMMENT ON TABLE contracts IS 'Smlouvy (R-205): druh, stav, strany, platnost a ukazatele na aktuální a podepsanou verzi.';
COMMENT ON TABLE contract_versions IS 'Verze smlouvy (R-205): kolonky a články, podepsaná verze (content_sha256) je neměnná.';
COMMENT ON TABLE contract_signatures IS 'Záznam podpisu smlouvy (R-205): čas, otisk obsahu a PDF, IP, jen přidávat.';
COMMENT ON TABLE signature_assets IS 'Podpis Kryštofa jako SVG (R-205), vkládá ho jen server do PDF.';
COMMENT ON TABLE contract_rules IS 'Pravidla smluv (R-205): text, který AI čte před každým vyplněním a úpravou, ve verzích.';

-- ---------------------------------------------------------------- Fronta odkladu

-- Podepsaná smlouva klientovi jde přes frontu admin_deferred (Zpět 15 s, plán Z6):
-- nový druh contract_send. Seznam opakuje 162 a přidává jen ten jeden.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'admin_deferred' AND relkind = 'r') THEN
    ALTER TABLE admin_deferred DROP CONSTRAINT IF EXISTS admin_deferred_kind_check;
    ALTER TABLE admin_deferred ADD CONSTRAINT admin_deferred_kind_check CHECK (kind IN (
      'project_email', 'survey_request', 'invoice_draft_done',
      'detractor_alert', 'phase_email', 'portal_invite', 'google_event_delete',
      'meeting_cancel_notice', 'meeting_invite', 'contract_send'
    ));
  END IF;
END
$$;

-- ---------------------------------------------------------------- Práva (R-165)

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      contract_rules, contract_rule_suggestions, contract_templates, contract_examples,
      contracts, contract_versions, contract_files, contract_obligations, contract_chat,
      contract_ai_calls, signature_assets
      TO admin_app;
    -- Záznam podpisu: jen číst a přidávat.
    GRANT SELECT, INSERT ON contract_signatures TO admin_app;
  END IF;
END
$$;
