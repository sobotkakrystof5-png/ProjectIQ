/**
 * Nejmenší schéma CRM pro testy Reklam (R-205): jen sloupce, které čtou dotazy
 * `lib/admin/ads/crm.ts` a `attributions.ts`. Skutečné tabulky mají sloupců víc
 * (migrace 010, 051, 102, 104, 106, 107, 162, 184); tady jde o vazby a filtry.
 */
export const ADS_CRM_BASE = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL DEFAULT 'Kontakt',
  company text,
  source text NOT NULL DEFAULT 'manual',
  merged_into uuid REFERENCES contacts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name text,
  company text,
  service_type text,
  contact_id uuid REFERENCES contacts(id),
  source text,
  lead_origin text,
  lead_confirmed boolean NOT NULL DEFAULT false,
  lead_pending boolean GENERATED ALWAYS AS (source IS NOT NULL AND source <> 'manual' AND NOT lead_confirmed) STORED,
  project_type text NOT NULL DEFAULT 'client',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid REFERENCES contacts(id),
  lead_status text NOT NULL DEFAULT 'cold',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid REFERENCES contacts(id),
  lead_id uuid,
  project_id uuid,
  event_type text NOT NULL DEFAULT 'manual',
  appointment_type text,
  starts_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE meeting_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES contacts(id),
  removed_at timestamptz
);
CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid REFERENCES projects(id),
  amount numeric(12,2) NOT NULL,
  currency text NOT NULL DEFAULT 'CZK',
  direction text NOT NULL DEFAULT 'issued',
  issued_on date NOT NULL,
  paid_on date,
  cancelled_at timestamptz
);
CREATE TABLE lead_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES client_leads(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id));
`
