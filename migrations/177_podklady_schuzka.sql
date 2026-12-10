-- 177 · Podklady ke schůzce: e-mail Kryštofovi hodinu předem (R-191, RP02)
--
-- Podklady jdou adminovi, ne hostům, proto nejsou v `meeting_reminders`
-- (ta je od migrace 162 vázaná na hosta a jeho doručení). Stačí dva sloupce
-- u události: kdy podklady odešly a k jakému začátku schůzky. Posunutá
-- schůzka má jiný začátek, takže podklady odejdou znovu k novému času.
-- Zrušená schůzka se maže, nepošle se nic.
--
-- Idempotentní: jde pustit znovu. Práva `admin_app` platí na celou tabulku,
-- nové sloupce je dědí.

ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS prep_sent_for timestamptz;
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS prep_sent_at  timestamptz;

COMMENT ON COLUMN calendar_events.prep_sent_for IS
  'Začátek schůzky, ke kterému odešly podklady adminovi (R-191). Jiný než starts_at = schůzka se posunula, podklady půjdou znovu.';
