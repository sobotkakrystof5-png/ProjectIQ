import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { planReminders } from '@/lib/admin/meeting-reminders'
import { guestsAvailable, isMissingSchema } from './schema'

/**
 * Konzultace z klientského prostoru jako schůzka (R-177, D-S5, SC04, migrace 163).
 *
 * Rezervace (`consultation_slots`) má zrcadlovou událost v kalendáři
 * (`calendar_events.consultation_slot_id`). Schůzkou se stává ta událost:
 * Meet, host (člen prostoru, u odkazu `/p` e-mail zakázky), pozvánka, připomínky
 * a účast jdou službou jako u každé jiné schůzky. Přesun a zrušení adminem
 * musí navíc pohnout rezervací, aby změnu viděl klient (`admin_consultation_*`).
 */

let sqlKnown = false

/** Je v databázi migrace 163 (přesun a zrušení konzultace adminem)? */
export async function consultationSqlAvailable(): Promise<boolean> {
  if (sqlKnown) return true
  const rows = await adminDb<{ ok: boolean }>`
    SELECT to_regprocedure('public.admin_consultation_move(uuid, timestamptz)') IS NOT NULL AS ok
  `
  sqlKnown = rows[0]?.ok === true
  return sqlKnown
}

/** Jen pro testy, které pouštějí migraci uprostřed běhu. */
export function resetConsultationProbeForTests(): void {
  sqlKnown = false
}

/** Rezervace konzultace, ke které událost patří, nebo `null`. */
export async function consultationSlotOf(eventId: string): Promise<string | null> {
  const rows = await adminDb<{ slot: string | null }>`
    SELECT to_jsonb(e) ->> 'consultation_slot_id' AS slot FROM calendar_events e WHERE e.id = ${eventId}
  `
  return rows[0]?.slot ?? null
}

/**
 * Komu jde pozvánka a připomínky: u rezervace z prostoru člen, který ji udělal
 * (případně e-mail uložený k rezervaci), u odkazu `/p` jen e-mail zakázky —
 * adresu z formuláře `/p` server nikomu nepíše (audit 2026-11-15).
 */
export const RECIPIENT_SQL = `CASE WHEN cs.booked_via = 'prostor'
       THEN coalesce(nullif(btrim(m.email), ''), nullif(btrim(cs.client_email), ''))
       ELSE nullif(btrim(p.client_email), '') END`

type Adoptable = {
  event_id: string
  email: string
  name: string | null
  contact_id: string | null
  confirmed_at: string | Date | null
  day_before_sent: boolean
  two_hours_sent: boolean
}

/** `$1` = jedna událost, nebo `NULL` pro všechny; `$2` = nejvýš kolik. */
const ADOPTABLE_SQL = `SELECT e.id::text AS event_id, ${RECIPIENT_SQL} AS email,
                 left(coalesce(nullif(btrim(m.name), ''), p.client_name), 120) AS name,
                 (SELECT c.id::text FROM contacts c
                   WHERE lower(c.email) = lower(${RECIPIENT_SQL}) AND to_jsonb(c) ->> 'merged_into' IS NULL
                   ORDER BY c.created_at LIMIT 1) AS contact_id,
                 cs.confirmation_sent_at AS confirmed_at,
                 coalesce(cs.reminder_day_before_sent, false) AS day_before_sent,
                 coalesce(cs.reminder_2h_before_sent, false) AS two_hours_sent
            FROM calendar_events e
            JOIN consultation_slots cs ON cs.id = e.consultation_slot_id
            JOIN projects p ON p.id = cs.project_id
            LEFT JOIN portal.members m ON m.id = cs.portal_member_id
           WHERE e.meet_url IS NOT NULL AND e.starts_at > now() AND cs.booked_via IS NOT NULL
             AND ${RECIPIENT_SQL} IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id)
             AND ($1::uuid IS NULL OR e.id = $1::uuid)
           ORDER BY e.starts_at
           LIMIT $2`

/**
 * Konzultace rezervovaná před SC04 (Meet už má, hosty ne) se převede na schůzku
 * jednou a bez dvojích zpráv: dostane hosta se stavem pozvánky „odešla" (potvrzení
 * dostal po staru), zapnuté připomínky z `meeting_reminders` a připomínky, které
 * mu už poslal starý systém (den předem, 2 h předem), se přeskočí. Od té chvíle ji
 * `upcoming-reminders.ts` vynechává. Vrací, jestli se něco převzalo.
 */
async function adopt(row: Adoptable): Promise<boolean> {
  try {
    const [inserted] = await adminDb.batch([
      {
        text: `INSERT INTO meeting_guests (event_id, contact_id, name, email, invite_status, invite_sent_at)
               SELECT $1, $2, $3, $4, $5, $6
                WHERE NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = $1)
               RETURNING id`,
        params: [
          row.event_id,
          row.contact_id,
          row.name,
          row.email.slice(0, 254),
          row.confirmed_at ? 'sent' : null,
          row.confirmed_at ? new Date(row.confirmed_at).toISOString() : null,
        ],
      },
      {
        text: `UPDATE calendar_events
                  SET reminders_on = true, source = coalesce(source, 'prostor'),
                      contact_id = coalesce(contact_id, $2::uuid)
                WHERE id = $1`,
        params: [row.event_id, row.contact_id],
      },
    ])
    if (inserted.length === 0) return false
  } catch (err) {
    // Souběžné převzetí (minutový spouštěč a přesun najednou) narazí na jedinečnost e-mailu.
    if ((err as { code?: string })?.code === '23505') return false
    throw err
  }
  await planReminders(row.event_id)
  if (row.day_before_sent || row.two_hours_sent) {
    await adminDb`
      UPDATE meeting_reminders SET status = 'skipped', updated_at = now()
       WHERE event_id = ${row.event_id} AND status = 'pending'
         AND ((kind = 'h24' AND ${row.day_before_sent}::boolean) OR (kind IN ('h24', 'h1') AND ${row.two_hours_sent}::boolean))
    `
  }
  return true
}

/** Převzetí jedné konzultace (před přesunem nebo zrušením adminem). */
export async function adoptConsultationEvent(eventId: string): Promise<boolean> {
  if (!(await guestsAvailable())) return false
  const [rows] = await adminDb.batch([{ text: ADOPTABLE_SQL, params: [eventId, 1] }])
  const row = rows[0] as unknown as Adoptable | undefined
  return row ? adopt(row) : false
}

/**
 * Minutový spouštěč: konzultace rezervované před SC04 převezme po dávkách.
 * Bez migrace 162 nedělá nic.
 */
export async function adoptLegacyConsultations(limit = 20): Promise<number> {
  if (!(await guestsAvailable())) return 0
  let rows: Adoptable[]
  try {
    const [found] = await adminDb.batch([
      { text: ADOPTABLE_SQL, params: [null, Math.max(1, Math.min(limit, 100))] },
    ])
    rows = found as unknown as Adoptable[]
  } catch (err) {
    if (isMissingSchema(err)) return 0
    throw err
  }
  let adopted = 0
  for (const row of rows) if (await adopt(row)) adopted++
  return adopted
}

/**
 * Snímek zrušené konzultace pro „Zpět" (téma, e-mail klienta) smí v databázi
 * ležet nejvýš hodinu (DECISIONS #079). Minutový spouštěč starší vynuluje.
 * Bez migrace 163 nedělá nic.
 */
export async function purgeConsultationSnapshots(): Promise<number> {
  try {
    const rows = await adminDb<{ id: string }>`
      UPDATE consultation_cancellations SET slot = NULL
       WHERE slot IS NOT NULL AND cancelled_at < now() - interval '1 hour'
      RETURNING id::text
    `
    return rows.length
  } catch (err) {
    if (isMissingSchema(err)) return 0
    throw err
  }
}
