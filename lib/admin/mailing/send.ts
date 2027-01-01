import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { sendVizeonMail, vizeonMailConfigured, type VizeonMail, type SendResult } from '@/lib/admin/vizeon-mail'
import { createNotification } from '@/lib/notifications'
import { appBaseUrl } from '@/lib/utils'
import type { ConsentBasis } from './consent-model'
import { inSendWindow, renderMail, shouldPause, type RenderedMail } from './model'
import { PEOPLE_CTE } from './people'
import { AUDIENCE_SQL, audienceParams, isMailingReady, pauseWave } from './store'

/**
 * Odesílání vln (R-216). Volá ho minutový spouštěč: spustí naplánovanou vlnu
 * (v tu chvíli se určí příjemci) a pošle pár e-mailů, jen v pracovní dny 8–18
 * a do denního stropu. Klíč idempotence = id zprávy, takže ani po pádu
 * funkce uprostřed odeslání nedostane nikdo totéž dvakrát.
 */

export const PER_RUN = 3
const MAX_ATTEMPTS = 3

type Deps = { now?: Date; send?: (mail: VizeonMail) => Promise<SendResult>; notify?: typeof createNotification }

/** Zvláštní adresa pro rozesílku (např. subdoména), až bude ověřená v Resendu. */
const mailingFrom = (): string | undefined => process.env.VIZEON_MAILING_FROM || undefined

export function composeFor(wave: { subject: string; body: string }, to: { company: string | null; demoUrl: string | null; consent: { basis: ConsentBasis; givenAt: string }; token: string }): RenderedMail & { headers: Record<string, string> } {
  const base = `${appBaseUrl()}/m/${to.token}`
  return {
    ...renderMail(wave, to, { track: (i) => `${base}/${i}`, unsubscribe: `${base}/odhlasit` }),
    // Odhlášení jedním klikem přímo v Gmailu a Apple Mailu (RFC 8058).
    headers: { 'List-Unsubscribe': `<${base}/jedno-kliknuti>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  }
}

/** Naplánovaná vlna, které nadešel čas. Navazující čeká, až předchozí doběhne. */
async function startDueWave(now: Date): Promise<void> {
  const [w] = await adminDb`
    SELECT w.id::text AS id, w.subject, w.body, w.segments, w.parent_id::text AS parent_id FROM mailing_waves w
     WHERE w.status = 'scheduled' AND w.send_at <= ${now.toISOString()}::timestamptz
       AND (w.parent_id IS NULL OR EXISTS (SELECT 1 FROM mailing_waves p WHERE p.id = w.parent_id AND p.status = 'done'))
     ORDER BY w.send_at LIMIT 1`
  if (!w) return
  const params = audienceParams({ segments: w.segments as string[], parentId: w.parent_id as string | null, subject: String(w.subject), body: String(w.body) })
  // Stav i příjemci v jednom příkazu: souběžný běh vlnu podruhé nespustí. Text se
  // porovná s přečteným, aby se příjemci nevybrali podle jiné verze.
  await adminDb.batch([{
    text: `WITH started AS (UPDATE mailing_waves SET status = 'sending', started_at = now(), updated_at = now()
                             WHERE id = $5::uuid AND status = 'scheduled' AND body = $6 AND subject = $7 RETURNING id),
           ${PEOPLE_CTE}, a AS (${AUDIENCE_SQL})
           INSERT INTO mailing_messages (wave_id, email, company, demo_url, segment)
           SELECT started.id, a.email, a.company, a.demo_url, a.main_segment FROM started CROSS JOIN a
           ON CONFLICT (wave_id, email) DO NOTHING`,
    params: [...params, w.id, w.body, w.subject],
  }])
}

async function claim() {
  const [m] = await adminDb`
    UPDATE mailing_messages SET status = 'sending', claimed_at = now(), attempts = attempts + 1
     WHERE id = (SELECT m.id FROM mailing_messages m JOIN mailing_waves w ON w.id = m.wave_id
                  WHERE w.status = 'sending' AND m.status = 'queued'
                    AND (SELECT count(*) FROM mailing_messages d
                          WHERE d.sent_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Prague') AT TIME ZONE 'Europe/Prague')) < w.daily_limit
                  ORDER BY w.started_at, m.created_at, m.id LIMIT 1 FOR UPDATE OF m SKIP LOCKED)
     RETURNING id::text AS id, wave_id::text AS wave_id, email, company, demo_url, segment, token::text AS token, attempts,
               (SELECT w.subject FROM mailing_waves w WHERE w.id = wave_id) AS subject, (SELECT w.body FROM mailing_waves w WHERE w.id = wave_id) AS body`
  return m
}

/** Mezi spuštěním vlny a odesláním se člověk mohl odhlásit, odmítnout v hovoru nebo souhlas odvolat (R-220). */
async function permissionFor(email: string): Promise<{ id: string; basis: ConsentBasis; givenAt: string } | null> {
  const [[r]] = await adminDb.batch([{
    text: `WITH ${PEOPLE_CTE} SELECT id::text AS id, basis, given_at FROM permitted WHERE email = $1 AND NOT EXISTS (SELECT 1 FROM blocked WHERE email = $1)`,
    params: [email],
  }])
  return r ? { id: String(r.id), basis: r.basis as ConsentBasis, givenAt: new Date(r.given_at as string | Date).toISOString() } : null
}

const transient = (error: string): boolean => /^Resend (429|5\d\d)|^Resend: /.test(error)

export async function processMailing(deps: Deps = {}): Promise<{ sent: number; failed: number; skipped: number } | null> {
  const now = deps.now ?? new Date()
  const notify = deps.notify ?? createNotification
  if (!(await isMailingReady())) return null
  if (!deps.send && !vizeonMailConfigured()) return null
  const out = { sent: 0, failed: 0, skipped: 0 }

  await startDueWave(now)
  // Funkce spadla uprostřed: znovu do fronty, Resend stejný klíč podruhé nepošle (24 h).
  await adminDb`UPDATE mailing_messages SET status = CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN 'failed' ELSE 'queued' END
                 WHERE status = 'sending' AND claimed_at < now() - interval '10 minutes'`
  await pauseBadWaves(notify)

  if (inSendWindow(now)) {
    for (let i = 0; i < PER_RUN; i++) {
      const m = await claim()
      if (!m) break
      const consent = await permissionFor(String(m.email))
      if (!consent) {
        await adminDb`UPDATE mailing_messages SET status = 'skipped' WHERE id = ${m.id}::uuid`
        out.skipped += 1
        continue
      }
      const mail = composeFor(
        { subject: String(m.subject), body: String(m.body) },
        { company: m.company as string | null, demoUrl: m.demo_url as string | null, consent, token: String(m.token) },
      )
      const res = await (deps.send ?? sendVizeonMail)({ to: String(m.email), ...mail, from: mailingFrom(), idempotencyKey: `mailing-${m.id}` })
      if (res.ok) {
        await adminDb`UPDATE mailing_messages SET status = 'sent', sent_at = now(), provider_id = ${res.id}, consent_id = ${consent.id}::uuid, error = NULL WHERE id = ${m.id}::uuid`
        out.sent += 1
        continue
      }
      const again = transient(res.error) && Number(m.attempts) < MAX_ATTEMPTS
      await adminDb`UPDATE mailing_messages SET status = ${again ? 'queued' : 'failed'}, error = ${res.error} WHERE id = ${m.id}::uuid`
      if (again) break
      out.failed += 1
    }
  }

  const done = await adminDb`
    UPDATE mailing_waves w SET status = 'done', finished_at = now(), updated_at = now()
     WHERE w.status = 'sending' AND NOT EXISTS (SELECT 1 FROM mailing_messages m WHERE m.wave_id = w.id AND m.status IN ('queued', 'sending'))
    RETURNING w.id::text AS id, w.name, (SELECT count(*)::int FROM mailing_messages m WHERE m.wave_id = w.id AND m.sent_at IS NOT NULL) AS sent`
  for (const w of done) {
    await notify({ type: 'mailing', title: `Vlna odešla: ${w.name}`.slice(0, 200), body: `Odeslané e-maily: ${w.sent}.`, link: `/dashboard/mailing/${w.id}` })
  }
  return out
}

async function pauseBadWaves(notify: typeof createNotification): Promise<void> {
  const rows = await adminDb`
    SELECT w.id::text AS id, w.name, count(m.sent_at)::int AS sent,
           count(*) FILTER (WHERE d.status IN ('bounced', 'suppressed'))::int AS undelivered,
           count(*) FILTER (WHERE d.status = 'complained')::int AS complained
      FROM mailing_waves w JOIN mailing_messages m ON m.wave_id = w.id LEFT JOIN email_deliveries d ON d.provider_id = m.provider_id
     WHERE w.status = 'sending' GROUP BY w.id, w.name`
  for (const r of rows) {
    const reason = shouldPause({ sent: Number(r.sent), undelivered: Number(r.undelivered), complained: Number(r.complained) })
    if (!reason || !(await pauseWave(String(r.id), true, reason))) continue
    await notify({ type: 'mailing', title: `Vlna je pozastavená: ${r.name}`.slice(0, 200), body: reason, link: `/dashboard/mailing/${r.id}` })
  }
}
