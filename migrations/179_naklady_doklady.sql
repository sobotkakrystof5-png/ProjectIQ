-- Migrace 179 (NA01, R-192): doklady k nákladům čtené AI
--
-- Nahraný doklad (PDF nebo fotka účtenky) čeká v `cost_documents` jako
-- `pending`, AI do něj zapíše, co přečetla, a náklad vznikne až po potvrzení
-- člověkem (D-NA1). Soubor leží v soukromém bucketu `chat-prilohy` pod cestou
-- `naklady/<rok>/<uuid>.<ext>` a stahuje se jen přes admin routu.
--
-- Náklad dostane měnu (D-NA8): účetnictví zná koruny a eura
-- (`finance_transactions_currency_check`, migrace 109), takže i náklad.
-- Doklad v jiné měně si svou měnu a částku nechá v `cost_documents`; náklad
-- z něj vznikne s částkou, kterou zadá člověk.
--
-- Aditivní a idempotentní. Bez ní admin běží jako dřív a Nahrát doklady
-- ukáže větu o čekající databázové změně.

CREATE TABLE IF NOT EXISTS cost_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'pending',
  source text NOT NULL DEFAULT 'upload',
  storage_path text NOT NULL,
  mime text NOT NULL,
  size_bytes integer NOT NULL,
  sha256 text NOT NULL,
  original_name text,
  extracted jsonb,
  extract_error text,
  ai_read_at timestamptz,
  supplier_name text,
  supplier_ico text,
  supplier_dic text,
  supplier_address text,
  document_number text,
  issued_on date,
  due_on date,
  amount numeric(12,2),
  currency text,
  variable_symbol text,
  category text,
  cost_id uuid REFERENCES costs(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  rejected_at timestamptz,
  retain_until date
);

DO $$ BEGIN
  ALTER TABLE cost_documents ADD CONSTRAINT cost_documents_status_check
    CHECK (status IN ('pending', 'confirmed', 'rejected'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE cost_documents ADD CONSTRAINT cost_documents_source_check
    CHECK (source IN ('upload', 'email'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE cost_documents ADD CONSTRAINT cost_documents_size_check
    CHECK (size_bytes > 0 AND size_bytes <= 10485760);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE cost_documents ADD CONSTRAINT cost_documents_currency_check
    CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Stejný soubor dvakrát = jeden doklad (přeposlaný e-mail, dvojí nahrání).
CREATE UNIQUE INDEX IF NOT EXISTS cost_documents_sha256_key ON cost_documents (sha256);
-- Duplicity podle obsahu (D-NA4) a seznam Ke kontrole.
CREATE INDEX IF NOT EXISTS cost_documents_supplier_number_idx
  ON cost_documents (supplier_ico, document_number) WHERE supplier_ico IS NOT NULL;
CREATE INDEX IF NOT EXISTS cost_documents_status_created_idx ON cost_documents (status, created_at);
-- Denní strop čtení AI (D-NA2).
CREATE INDEX IF NOT EXISTS cost_documents_ai_read_idx ON cost_documents (ai_read_at) WHERE ai_read_at IS NOT NULL;

ALTER TABLE costs ADD COLUMN IF NOT EXISTS document_id uuid REFERENCES cost_documents(id) ON DELETE SET NULL;
ALTER TABLE costs ADD COLUMN IF NOT EXISTS supplier_ico text;
ALTER TABLE costs ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'CZK';

DO $$ BEGIN
  ALTER TABLE costs ADD CONSTRAINT costs_currency_check CHECK (currency IN ('CZK', 'EUR'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Kategorie podle dřívějších nákladů od stejného dodavatele (D-NA3).
CREATE INDEX IF NOT EXISTS costs_supplier_ico_idx ON costs (supplier_ico, created_at DESC) WHERE supplier_ico IS NOT NULL;

COMMENT ON TABLE cost_documents IS
  'Přijaté doklady k nákladům (R-192): soubor v úložišti, co přečetla AI, stav kontroly a vazba na náklad.';

-- Práva pro roli adminu bez DDL (R-165).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON cost_documents TO admin_app;
    GRANT SELECT, INSERT, UPDATE ON costs TO admin_app;
  END IF;
END
$$;
