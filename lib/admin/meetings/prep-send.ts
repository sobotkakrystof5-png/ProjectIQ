import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { loadBriefingSettings } from '@/lib/admin/briefing/load'
import { loadMeetingPrep } from './prep'
import { prepQuestions } from './prep-model'
import { prepEmail } from './prep-email'

/**
 * E-mail s podklady hodinu před schůzkou (R-191, D-RP5). Volá ho minutový
 * spouštěč připomínek. Jen schůzky s Meetem a s kontaktem, jen adminovi
 * (`ADMIN_EMAIL`), jen se zapnutým vypínačem v Profilu. Každá schůzka
 * nejvýš jednou k danému začátku: zábor `prep_sent_for` (migrace 177).
 */

export const PREP_LEAD_MINUTES = 60
/** Víc schůzek během jedné minuty nečekáme; strop chrání spouštěč. */
const PREP_BATCH = 5

export type PrepMailer = (opts: { to: string; subject: string; html: string; text: string }) => Promise<unknown>

export type PrepRun = { sent: number; failed: number; reason?: 'no_recipient' | 'disabled' | 'no_schema' }

export async function sendDuePrepEmails(mailer: PrepMailer, now: Date = new Date()): Promise<PrepRun> {
  const to = process.env.ADMIN_EMAIL
  if (!to) return { sent: 0, failed: 0, reason: 'no_recipient' }
  const settings = await loadBriefingSettings()
  if (!settings.prep) return { sent: 0, failed: 0, reason: 'disabled' }

  let claimed: { id: string; previous: string | null }[]
  try {
    const nowIso = now.toISOString()
    claimed = await adminDb<{ id: string; previous: string | null }>`
      WITH due AS (
        SELECT e.id, e.prep_sent_for AS previous
          FROM calendar_events e
         WHERE e.meet_url IS NOT NULL AND e.contact_id IS NOT NULL
           AND e.starts_at > ${nowIso}::timestamptz
           AND e.starts_at <= ${nowIso}::timestamptz + make_interval(mins => ${PREP_LEAD_MINUTES})
           AND e.prep_sent_for IS DISTINCT FROM e.starts_at
         ORDER BY e.starts_at
         LIMIT ${PREP_BATCH}
         FOR UPDATE SKIP LOCKED
      )
      UPDATE calendar_events e
         SET prep_sent_for = e.starts_at, prep_sent_at = ${nowIso}::timestamptz
        FROM due
       WHERE e.id = due.id
      RETURNING e.id::text AS id, due.previous::text AS previous`
  } catch (err) {
    if (isMissingSchema(err)) return { sent: 0, failed: 0, reason: 'no_schema' }
    throw err
  }

  let sent = 0
  let failed = 0
  for (const row of claimed) {
    try {
      const prep = await loadMeetingPrep(row.id)
      if (!prep) continue
      const ok = await mailer({ to, ...prepEmail(prep, prepQuestions(prep, now).length, now) })
      if (ok === false) throw new Error('E-mail s podklady se nepodařilo odeslat.')
      sent++
    } catch (err) {
      failed++
      console.error('[prep] podklady ke schůzce se nepodařilo poslat', err instanceof Error ? err.message : String(err))
      // Další minuta to zkusí znovu (do začátku schůzky).
      await adminDb`UPDATE calendar_events SET prep_sent_for = ${row.previous}::timestamptz, prep_sent_at = NULL WHERE id = ${row.id}::uuid`.catch(
        () => undefined,
      )
    }
  }
  return { sent, failed }
}
