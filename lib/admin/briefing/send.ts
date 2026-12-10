import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { pragueParts } from '@/lib/ws/time'
import { loadBriefing, loadBriefingSettings } from './load'
import { briefingEmail } from './email'
import { BRIEFING_FROM_HOUR, isBriefingEmpty } from './model'

/**
 * Odeslání ranního přehledu (R-189). Volá ho route `/api/cron/ranni-prehled`,
 * kterou spouští `pg_cron` v Supabase (RP02). Pravidla:
 * * až od 7:00 pražského času, nejvýš jednou za pražský den (řádek
 *   `morning-brief` v `cron_runs`, migrace 148 — jméno smí mít jen malá
 *   písmena, číslice a pomlčku),
 * * jen když je vypínač v Profilu zapnutý (D-RP7),
 * * prázdný den = žádný e-mail, ale den je „vyřízený" a později už nepřijde.
 */

export const BRIEFING_GUARD = 'morning-brief'

export type BriefingMailer = (mail: { to: string; subject: string; html: string; text: string }) => Promise<boolean>

export type BriefingRun =
  | { sent: true; sections: number }
  | { sent: false; reason: 'no_recipient' | 'too_early' | 'disabled' | 'already_sent' | 'empty' | 'send_failed' }

/** Atomicky si zabere dnešní odeslání. Bez migrace 148 vrátí true (jako souhrn provozu). */
async function claimToday(): Promise<boolean> {
  try {
    const rows = await adminDb`
      INSERT INTO cron_runs (name, last_run_at, last_ok) VALUES (${BRIEFING_GUARD}, now(), true)
      ON CONFLICT (name) DO UPDATE SET last_run_at = now(), last_ok = true
      WHERE (cron_runs.last_run_at AT TIME ZONE 'Europe/Prague')::date < (now() AT TIME ZONE 'Europe/Prague')::date
      RETURNING name`
    return rows.length > 0
  } catch (err) {
    if (isMissingSchema(err)) return true
    throw err
  }
}

/** Odeslání se nepovedlo: zábor se uvolní, ať to další běh zkusí znovu. */
async function releaseClaim(): Promise<void> {
  await adminDb`UPDATE cron_runs SET last_run_at = now() - interval '2 days', last_ok = false WHERE name = ${BRIEFING_GUARD}`.catch(() => null)
}

export async function sendMorningBriefing(mailer: BriefingMailer, now: Date = new Date()): Promise<BriefingRun> {
  const to = process.env.ADMIN_EMAIL
  if (!to) return { sent: false, reason: 'no_recipient' }
  if (Math.floor(pragueParts(now).minutes / 60) < BRIEFING_FROM_HOUR) return { sent: false, reason: 'too_early' }
  const settings = await loadBriefingSettings()
  if (!settings.morning) return { sent: false, reason: 'disabled' }
  if (!(await claimToday())) return { sent: false, reason: 'already_sent' }
  try {
    const briefing = await loadBriefing(now)
    if (isBriefingEmpty(briefing)) return { sent: false, reason: 'empty' }
    const mail = briefingEmail(briefing)
    const ok = await mailer({ to, ...mail })
    if (!ok) {
      await releaseClaim()
      return { sent: false, reason: 'send_failed' }
    }
    return { sent: true, sections: briefing.sections.length }
  } catch (err) {
    await releaseClaim()
    throw err
  }
}
