-- 174 · Přijatá nabídka → zakázka a koncept zálohy (R-188, NZ01)
--
-- Klient na /nabidka/<token> vybere variantu a hned vznikne zakázka s cenou té
-- varianty a koncept zálohové faktury. Neon HTTP nemá interaktivní transakci,
-- takže „jednou a jen jednou" nedrží zámek, ale unikátní indexy:
--   * jedna zakázka na nabídku (projects.offer_proposal_id),
--   * jeden koncept zálohy na zakázku (invoice_drafts, source = 'offer_accepted').
--
-- Trigger z migrace 142 navazoval novou zakázku na nejnovější odeslanou nabídku
-- kontaktu. Zakázka, která svou nabídku nese, se teď naváže přesně na ni —
-- jinak by u kontaktu se dvěma nabídkami mohla chytit tu druhou.
--
-- Idempotentní a aditivní: běží dvakrát po sobě bez chyby a nic nemaže.

-- ─── 1. Zakázka ví, ze které nabídky vznikla ────────────────────────────────
ALTER TABLE projects ADD COLUMN IF NOT EXISTS offer_proposal_id uuid
  REFERENCES offer_proposals(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS projects_offer_proposal_key
  ON projects (offer_proposal_id) WHERE offer_proposal_id IS NOT NULL;

-- ─── 2. Koncept zálohy z přijaté nabídky ────────────────────────────────────
ALTER TABLE invoice_drafts DROP CONSTRAINT IF EXISTS invoice_drafts_source_check;
ALTER TABLE invoice_drafts ADD CONSTRAINT invoice_drafts_source_check
  CHECK (source IN ('project_done', 'manual', 'assistant', 'recurring', 'offer_accepted'));

CREATE UNIQUE INDEX IF NOT EXISTS invoice_drafts_offer_accepted_key
  ON invoice_drafts (project_id) WHERE source = 'offer_accepted';

-- ─── 3. Trigger 142: zakázka s nabídkou se naváže na svou nabídku ───────────
CREATE OR REPLACE FUNCTION offer_proposals_follow_project() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  target uuid;
  root uuid;
BEGIN
  UPDATE offer_proposals
     SET final_price_czk = CASE WHEN NEW.price IS NULL THEN final_price_czk ELSE least(greatest(round(NEW.price), 0), 2000000000)::integer END,
         updated_at = now()
   WHERE project_id = NEW.id;
  IF FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.offer_proposal_id IS NOT NULL THEN
    -- Zakázka z přijaté nabídky (R-188): jen její nabídka, žádné hledání.
    SELECT p.id INTO target FROM offer_proposals p
     WHERE p.id = NEW.offer_proposal_id AND p.project_id IS NULL;
  ELSE
    IF NEW.contact_id IS NULL THEN
      RETURN NEW;
    END IF;
    SELECT coalesce(c.merged_into, c.id) INTO root FROM contacts c WHERE c.id = NEW.contact_id;
    IF root IS NULL THEN
      RETURN NEW;
    END IF;
    SELECT p.id INTO target
      FROM offer_proposals p
      JOIN contacts c ON c.id = p.contact_id
     WHERE coalesce(c.merged_into, c.id) = root
       AND p.project_id IS NULL
       AND p.status <> 'draft'
       AND p.sent_at > now() - interval '120 days'
     ORDER BY p.sent_at DESC
     LIMIT 1;
  END IF;
  IF target IS NULL THEN
    RETURN NEW;
  END IF;

  UPDATE offer_proposals
     SET project_id = NEW.id,
         outcome_source = CASE WHEN status = 'accepted' THEN outcome_source ELSE 'project' END,
         outcome_at = CASE WHEN status = 'accepted' THEN outcome_at ELSE now() END,
         status = 'accepted',
         final_price_czk = CASE WHEN NEW.price IS NULL THEN NULL ELSE least(greatest(round(NEW.price), 0), 2000000000)::integer END,
         updated_at = now()
   WHERE id = target;

  UPDATE offer_research r
     SET project_id = NEW.id, updated_at = now()
    FROM offer_proposals p
   WHERE p.id = target AND r.id = p.research_id AND r.project_id IS NULL;
  RETURN NEW;
END;
$$;
