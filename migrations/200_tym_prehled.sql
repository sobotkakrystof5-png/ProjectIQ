-- Tým TM06 (R-214): Kryštofův přehled toho, co tým dělá.
--
-- Proud „Co se děje" čte zápisy práce, odevzdání, zprávy člověka z týmu
-- a poslání ke schválení (jen admin_app, nic nového pro team_app). Přibývá:
--   1. upozornění člověku z týmu, když klient u položky klikne Sedí
--      (`work_client_ok`) nebo Ještě upravit (`work_client_changes`),
--   2. indexy pro otisk proudu (živé obnovení) a pro výpis podle člověka.
--
-- Aditivní a idempotentní. Vyžaduje 195–199. Práva se nemění.

DO $$
BEGIN
  ALTER TABLE team.notifications DROP CONSTRAINT IF EXISTS notifications_type_kind;
  ALTER TABLE team.notifications ADD CONSTRAINT notifications_type_kind CHECK (type IN (
    'client_message', 'task_assigned', 'task_due', 'task_overdue', 'task_returned', 'task_approved', 'task_cancelled',
    'work_approved', 'work_returned', 'timer_running', 'work_client_ok', 'work_client_changes'
  ));
END $$;

CREATE INDEX IF NOT EXISTS portal_messages_team_idx ON portal.messages (team_member_id, created_at DESC) WHERE author = 'team';
CREATE INDEX IF NOT EXISTS team_audit_review_idx ON team.audit (created_at DESC) WHERE action = 'work.review_request';
CREATE INDEX IF NOT EXISTS team_deliveries_member_idx ON team.deliveries (member_id, created_at DESC);
