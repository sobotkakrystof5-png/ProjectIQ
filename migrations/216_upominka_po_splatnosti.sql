-- Migrace 216: upomínka k faktuře po splatnosti (R-223)
--
-- Upomínka je řádek v `invoice_reminders` (migrace 180) s druhem `overdue_1`
-- až `overdue_9`, tedy pořadí upomínky k téže splatnosti. Stávající
-- UNIQUE (invoice_id, kind, due_on) tak drží „každá upomínka nejvýš jednou"
-- i při dvojkliku a připomínka den předem (`before_due`) zůstává beze změny.
--
-- Mění se jen omezení povolených druhů. Aditivní a idempotentní; starý build
-- zapisuje jen `before_due` a nové druhy nevytvoří.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'invoice_reminders_kind_check'
       AND conrelid = 'invoice_reminders'::regclass
       AND pg_get_constraintdef(oid) LIKE '%overdue%'
  ) THEN
    ALTER TABLE invoice_reminders DROP CONSTRAINT IF EXISTS invoice_reminders_kind_check;
    ALTER TABLE invoice_reminders ADD CONSTRAINT invoice_reminders_kind_check
      CHECK (kind = 'before_due' OR kind ~ '^overdue_[1-9]$');
  END IF;
END $$;

COMMENT ON TABLE invoice_reminders IS
  'Připomínky splatnosti den předem (R-194, migrace 180) a upomínky po splatnosti (R-223, migrace 216, druh overdue_N).';
