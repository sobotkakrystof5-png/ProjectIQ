import 'server-only'
import { adminDb, type AdminQuery } from '@/lib/admin/db'
import {
  cancelIntro,
  cancelSms,
  cancelSubject,
  renderCancelEmail,
  reminderIntro,
  reminderSms,
  reminderSubject,
  renderMeetingEmail,
  type ReminderKind,
} from '@/lib/admin/meeting-email'
import { buildMeetingIcs } from '@/lib/admin/meeting-ics'
import { attendanceUrl } from '@/lib/admin/attendance'
import { sendSms, type SmsResult } from '@/lib/admin/sms'
import { sendVizeonMail, type SendResult } from '@/lib/admin/vizeon-mail'
import { createNotification } from '@/lib/notifications'
import { guestsAvailable } from '@/lib/admin/meetings/schema'

/**
 * Připomínky schůzek e-mailem a SMS (R-137, migrace 128).
 *
 * Plán: den předem e-mail a SMS, hodinu předem e-mail, 10 minut předem SMS.
 * Každá zpráva je řádek ve frontě `meeting_reminders`; text se skládá až při
 * odeslání z aktuálního času schůzky, takže přesun termínu stačí promítnout
 * do `send_at` (`planReminders`).
 *
 * Odesílá `processDueReminders`, kterou každou minutu volá úloha pg_cron v Supabase přes
 * `/api/cron/meeting-reminders` (Vercel Hobby pustí cron jen jednou denně,
 * R-006). Řádek si zamkne jeden UPDATE `pending` → `sending`, takže zpráva
 * neodejde dvakrát ani při dvou souběžných bězích. SMS se nikdy neposílá
 * znovu naslepo: řádek, který zůstal viset v `sending`, skončí jako `failed`.
 */

export type Channel = 'email' | 'sms'
type StepKind = Exclude<ReminderKind, 'changed'>

export const REMINDER_STEPS: { kind: StepKind; channel: Channel; minutesBefore: number }[] = [
  { kind: 'h24', channel: 'email', minutesBefore: 24 * 60 },
  { kind: 'h24', channel: 'sms', minutesBefore: 24 * 60 },
  { kind: 'h1', channel: 'email', minutesBefore: 60 },
  { kind: 'm10', channel: 'sms', minutesBefore: 10 },
]

/**
 * Připomínka, která by přišla dřív než tolik minut od naplánování, se
 * přeskočí: klient právě dostal pozvánku nebo zprávu o změně a další zpráva
 * hned za ní by byla otravná. U 10minutové jen pojistka proti minulosti.
 */
const SKIP_IF_SOONER_MIN: Record<StepKind, number> = { h24: 6 * 60, h1: 15, m10: 0 }

/**
 * Nejpozději kolik minut před začátkem smí zpožděná zpráva ještě odejít
 * (spouštěč chvíli neběžel). Pozdější by klienta mátla.
 */
const LATEST_BEFORE_START_MIN: Record<ReminderKind, number> = { h24: 3 * 60, h1: 15, m10: 0, changed: 0 }

const MAX_ATTEMPTS = 3
/** Spouštěč, který se neozval déle, se považuje za zastavený. */
export const TICK_STALE_MS = 10 * 60_000

export type PlannedReminder = { kind: StepKind; channel: Channel; sendAt: Date; status: 'pending' | 'skipped' }

/** Čistý plán připomínek pro jeden termín. Kanál bez kontaktu se vynechá. */
export function reminderPlan(
  startsAt: Date,
  now: Date,
  contacts: { email: boolean; sms: boolean },
): PlannedReminder[] {
  return REMINDER_STEPS.filter((s) => (s.channel === 'email' ? contacts.email : contacts.sms)).map((s) => {
    const sendAt = new Date(startsAt.getTime() - s.minutesBefore * 60_000)
    const tooSoon = sendAt.getTime() < now.getTime() + SKIP_IF_SOONER_MIN[s.kind] * 60_000
    return { kind: s.kind, channel: s.channel, sendAt, status: tooSoon ? 'skipped' : 'pending' }
  })
}

/** Smí zpráva ještě odejít? Po začátku schůzky (a u denní dřív) už ne. */
export function stillUseful(kind: ReminderKind, startsAt: Date, now: Date): boolean {
  return now.getTime() <= startsAt.getTime() - LATEST_BEFORE_START_MIN[kind] * 60_000
}

function isMissingSchema(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703'
}

type EventForPlan = {
  starts_at: string | Date
  meet_url: string | null
  invite_to: string | null
  meeting_phone: string | null
  reminders_on: boolean
}

type Target = { guestId: string | null; email: boolean; sms: boolean }

/** Upsert jedné připomínky; jedinečnost je na hosta, u události bez hostů na událost. */
function upsertReminder(eventId: string, guestId: string | null, step: PlannedReminder, migrated: boolean): AdminQuery {
  const conflict = guestId
    ? '(guest_id, kind, channel) WHERE guest_id IS NOT NULL'
    : migrated
      ? '(event_id, kind, channel) WHERE guest_id IS NULL'
      : '(event_id, kind, channel)'
  return {
    text: `INSERT INTO meeting_reminders (event_id, ${guestId ? 'guest_id, ' : ''}kind, channel, send_at, status)
           VALUES ($1, ${guestId ? '$6, ' : ''}$2, $3, $4, $5)
           ON CONFLICT ${conflict} DO UPDATE
              SET send_at = EXCLUDED.send_at, status = EXCLUDED.status, attempts = 0,
                  sent_at = NULL, provider_id = NULL, error = NULL, updated_at = now()
            WHERE meeting_reminders.status <> 'sending'
              AND (meeting_reminders.send_at IS DISTINCT FROM EXCLUDED.send_at
                   OR meeting_reminders.status = 'cancelled')`,
    params: [eventId, step.kind, step.channel, step.sendAt.toISOString(), step.status, ...(guestId ? [guestId] : [])],
  }
}

/**
 * Srovná frontu s aktuálním stavem schůzky: nový čas, přidaný nebo smazaný
 * kontakt, vypnuté připomínky. Řádek, kterému se čas nezměnil, nechá být —
 * odeslaná připomínka tak po úpravě názvu neodejde znovu. Bez migrace 128
 * nedělá nic.
 *
 * Schůzka s hosty (migrace 162) má řadu připomínek **na každého hosta**;
 * odebraný host už nic nedostane. Událost bez hostů (staré cesty) má jednu
 * řadu na událost jako dřív.
 */
export async function planReminders(eventId: string, now: Date = new Date()): Promise<void> {
  let event: EventForPlan | undefined
  try {
    ;[event] = await adminDb<EventForPlan>`
      SELECT starts_at, meet_url, invite_to, meeting_phone, reminders_on
        FROM calendar_events WHERE id = ${eventId}
    `
  } catch (err) {
    if (isMissingSchema(err)) return
    throw err
  }
  if (!event) return

  const migrated = await guestsAvailable()
  let targets: Target[] = [{ guestId: null, email: Boolean(event.invite_to), sms: Boolean(event.meeting_phone) }]
  const queries: AdminQuery[] = []
  if (migrated) {
    const [guests] = await adminDb.batch([
      {
        text: `SELECT id::text AS id, email, phone FROM meeting_guests
                WHERE event_id = $1 AND removed_at IS NULL ORDER BY created_at, id`,
        params: [eventId],
      },
    ])
    // Odebraní hosté (a události, které hosty dostaly dodatečně): nic dalšího.
    queries.push({
      text: `UPDATE meeting_reminders r SET status = 'cancelled', updated_at = now()
              WHERE r.event_id = $1 AND r.status = 'pending'
                AND (r.guest_id IS NULL AND EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = $1)
                     OR r.guest_id IN (SELECT id FROM meeting_guests WHERE event_id = $1 AND removed_at IS NOT NULL))`,
      params: [eventId],
    })
    if (guests.length > 0) {
      targets = guests.map((g) => ({ guestId: String(g.id), email: Boolean(g.email), sms: Boolean(g.phone) }))
    }
  }

  const active = event.reminders_on && Boolean(event.meet_url)
  for (const target of targets) {
    const plan = active ? reminderPlan(new Date(event.starts_at), now, { email: target.email, sms: target.sms }) : []
    for (const step of REMINDER_STEPS) {
      const planned = plan.find((p) => p.kind === step.kind && p.channel === step.channel)
      if (planned) {
        queries.push(upsertReminder(eventId, target.guestId, planned, migrated))
        continue
      }
      queries.push({
        text: `UPDATE meeting_reminders SET status = 'cancelled', updated_at = now()
                WHERE event_id = $1 AND kind = $2 AND channel = $3 AND status = 'pending'
                  ${target.guestId ? 'AND guest_id = $4' : migrated ? 'AND guest_id IS NULL' : ''}`,
        params: [eventId, step.kind, step.channel, ...(target.guestId ? [target.guestId] : [])],
      })
    }
  }
  await adminDb.batch(queries)
}

/**
 * Zpráva klientovi, že se schůzka přesunula (R-137). Jen když už dostal
 * pozvánku; dokud pozvánka čeká na odeslání, přečte si nový čas sama.
 * Vrací, jestli se něco zařadilo.
 */
export async function queueChangeNotice(eventId: string, options: { delaySeconds?: number } = {}): Promise<boolean> {
  // Odklad dá prostor pro „Zpět" po rychlém přesunu z kalendáře.
  const delay = Math.max(0, Math.min(Math.round(options.delaySeconds ?? 0), 600))
  try {
    const migrated = await guestsAvailable()
    const queries: AdminQuery[] = [
      {
        // Událost bez hostů (staré cesty): jedna zpráva na událost.
        text: `WITH ev AS (
                 SELECT id, invite_to, meeting_phone FROM calendar_events
                  WHERE id = $1 AND meet_url IS NOT NULL AND invite_status = 'sent'
                    ${migrated ? 'AND NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = calendar_events.id)' : ''}
               ), ins AS (
                 INSERT INTO meeting_reminders (event_id, kind, channel, send_at, status)
                 SELECT ev.id, 'changed', ch.channel, now() + make_interval(secs => $2::double precision), 'pending'
                   FROM ev
                   CROSS JOIN (VALUES ('email'), ('sms')) AS ch(channel)
                  WHERE (ch.channel = 'email' AND ev.invite_to IS NOT NULL)
                     OR (ch.channel = 'sms' AND ev.meeting_phone IS NOT NULL)
                 ON CONFLICT (event_id, kind, channel) ${migrated ? 'WHERE guest_id IS NULL' : ''} DO UPDATE
                    SET send_at = EXCLUDED.send_at, status = 'pending', attempts = 0, sent_at = NULL,
                        provider_id = NULL, error = NULL, updated_at = now()
                  WHERE meeting_reminders.status <> 'sending'
                 RETURNING 1
               )
               SELECT count(*)::int AS n FROM ins`,
        params: [eventId, delay],
      },
    ]
    if (migrated) {
      // Hosté: zprávu dostane každý, komu už pozvánka odešla.
      queries.push({
        text: `WITH gs AS (
                 SELECT g.id, g.event_id, g.email, g.phone FROM meeting_guests g
                   JOIN calendar_events e ON e.id = g.event_id
                  WHERE g.event_id = $1 AND e.meet_url IS NOT NULL
                    AND g.invite_status = 'sent' AND g.removed_at IS NULL
               ), ins AS (
                 INSERT INTO meeting_reminders (event_id, guest_id, kind, channel, send_at, status)
                 SELECT gs.event_id, gs.id, 'changed', ch.channel, now() + make_interval(secs => $2::double precision), 'pending'
                   FROM gs
                   CROSS JOIN (VALUES ('email'), ('sms')) AS ch(channel)
                  WHERE (ch.channel = 'email' AND gs.email IS NOT NULL)
                     OR (ch.channel = 'sms' AND gs.phone IS NOT NULL)
                 ON CONFLICT (guest_id, kind, channel) WHERE guest_id IS NOT NULL DO UPDATE
                    SET send_at = EXCLUDED.send_at, status = 'pending', attempts = 0, sent_at = NULL,
                        provider_id = NULL, error = NULL, updated_at = now()
                  WHERE meeting_reminders.status <> 'sending'
                 RETURNING 1
               )
               SELECT count(*)::int AS n FROM ins`,
        params: [eventId, delay],
      })
    }
    const results = await adminDb.batch(queries)
    return results.some((rows) => Number(rows[0]?.n ?? 0) > 0)
  } catch (err) {
    if (isMissingSchema(err)) return false
    throw err
  }
}

/**
 * „Zpět" po rychlém přesunu: zruší čekající zprávu o změně. Když už odešla
 * (od `since`), vrátí `alreadySent`, aby šla klientovi zpráva o návratu
 * na původní čas.
 */
export async function cancelPendingChangeNotice(eventId: string, since: Date): Promise<{ alreadySent: boolean }> {
  try {
    const [, sent] = await adminDb.batch([
      {
        text: `UPDATE meeting_reminders SET status = 'cancelled', updated_at = now()
                WHERE event_id = $1 AND kind = 'changed' AND status = 'pending'`,
        params: [eventId],
      },
      {
        text: `SELECT 1 FROM meeting_reminders
                WHERE event_id = $1 AND kind = 'changed' AND status IN ('sending', 'sent') AND updated_at >= $2`,
        params: [eventId, since.toISOString()],
      },
    ])
    return { alreadySent: sent.length > 0 }
  } catch (err) {
    if (isMissingSchema(err)) return { alreadySent: false }
    throw err
  }
}

/** Co je potřeba k oznámení o zrušení (událost už je smazaná, údaje nese záměr). */
export type CancellationNotice = {
  eventId: string
  /** Host schůzky (migrace 162); každý dostane vlastní e-mail. */
  guestId?: string
  startsAt: string
  endsAt: string
  meetUrl: string
  inviteTo: string | null
  phone: string | null
}

export type CancellationResult = {
  email: 'sent' | 'failed' | 'none'
  sms: 'sent' | 'failed' | 'none'
  error: string | null
}

/**
 * Pošle klientovi e-mail (se souborem, který schůzku odebere z kalendáře)
 * a SMS, že se schůzka ruší. Po začátku schůzky už nic. SMS se nikdy
 * neopakuje naslepo: odejde jen tehdy, když e-mail prošel, nebo když jde
 * o poslední pokus (`smsAllowed`).
 */
export async function sendMeetingCancellation(
  notice: CancellationNotice,
  options: { now?: Date; smsAllowed?: boolean } & Pick<ReminderSenders, 'mail' | 'sms'> = {},
): Promise<CancellationResult> {
  const now = options.now ?? new Date()
  const mail = options.mail ?? sendVizeonMail
  const sms = options.sms ?? sendSms
  if (new Date(notice.startsAt).getTime() <= now.getTime()) return { email: 'none', sms: 'none', error: null }

  let email: CancellationResult['email'] = 'none'
  let error: string | null = null
  if (notice.inviteTo) {
    const { text, html } = renderCancelEmail(cancelIntro(notice.startsAt, now))
    const ics = buildMeetingIcs({
      eventId: notice.eventId,
      startsAt: notice.startsAt,
      endsAt: notice.endsAt,
      title: 'Schůzka s Kryštofem Sobotkou (VIZEON)',
      meetUrl: notice.meetUrl,
      description: 'Schůzka je zrušená.',
      sequence: icsSequence(now),
      now,
      cancelled: true,
    })
    const res = await mail({
      to: notice.inviteTo,
      subject: cancelSubject(notice.startsAt, now),
      text,
      html,
      idempotencyKey: `meeting-cancel:${notice.eventId}:${notice.guestId ? `${notice.guestId}:` : ''}${new Date(notice.startsAt).toISOString()}`,
      attachments: [
        {
          filename: 'schuzka.ics',
          contentType: 'text/calendar; charset=utf-8; method=CANCEL',
          content: Buffer.from(ics, 'utf8'),
        },
      ],
    })
    email = res.ok ? 'sent' : 'failed'
    if (!res.ok) error = `E-mail: ${res.error}`
  }

  let smsState: CancellationResult['sms'] = 'none'
  if (notice.phone && (email !== 'failed' || options.smsAllowed)) {
    const res = await sms({ to: notice.phone, text: cancelSms(notice.startsAt, now) })
    smsState = res.ok ? 'sent' : 'failed'
    if (!res.ok) error = [error, `SMS: ${res.error}`].filter(Boolean).join(' · ')
  }
  return { email, sms: smsState, error }
}

type Claimed = {
  id: string
  event_id: string
  kind: ReminderKind
  channel: Channel
  attempts: number
  send_at: string | Date
  starts_at: string | Date
  ends_at: string | Date
  title: string
  meet_url: string | null
  invite_to: string | null
  meeting_phone: string | null
  invite_demo_url: string | null
  reminders_on: boolean
  /** Z7 (migrace 157); bez ní null. */
  attendance_token: string | null
  attendance: string | null
  /** Host (migrace 162), nebo `null` u řady na událost. */
  guest_id: string | null
  guest_removed: boolean
}

export type ReminderSenders = {
  mail?: typeof sendVizeonMail
  sms?: (input: { to: string; text: string }) => Promise<SmsResult>
  notify?: typeof createNotification
}

export type TickResult = { sent: number; failed: number; skipped: number }

/** Pořadí verze souboru do kalendáře: minuty od roku 2020, takže každá další zpráva má vyšší. */
export function icsSequence(now: Date = new Date()): number {
  return Math.floor((now.getTime() - Date.UTC(2020, 0, 1)) / 60_000)
}

async function deliver(row: Claimed, now: Date, senders: Required<ReminderSenders>): Promise<SmsResult | SendResult> {
  const startsAt = new Date(row.starts_at).toISOString()
  const meetUrl = row.meet_url as string
  if (row.channel === 'sms') {
    return senders.sms({ to: row.meeting_phone as string, text: reminderSms(row.kind, startsAt, meetUrl, now) })
  }
  const minutes = Math.round((new Date(row.ends_at).getTime() - new Date(row.starts_at).getTime()) / 60_000)
  // Odkaz na potvrzení účasti (Z7) jen ve zprávě den předem a o přesunu;
  // hodinu předem už je na odpověď pozdě.
  const withAttendance = (row.kind === 'h24' || row.kind === 'changed') && Boolean(row.attendance_token)
  const confirmed = withAttendance && row.attendance === 'confirmed'
  const { text, html } = renderMeetingEmail({
    intro: reminderIntro(row.kind, startsAt, now, { link: withAttendance, confirmed }),
    startsAt,
    minutes,
    meetUrl,
    demoUrl: row.invite_demo_url,
    attendanceUrl: withAttendance ? attendanceUrl(row.attendance_token as string) : null,
    attendanceConfirmed: confirmed,
  })
  const attachments =
    row.kind === 'changed'
      ? [
          {
            filename: 'schuzka.ics',
            contentType: 'text/calendar; charset=utf-8; method=PUBLISH',
            content: Buffer.from(
              buildMeetingIcs({
                eventId: row.event_id,
                startsAt,
                endsAt: new Date(row.ends_at).toISOString(),
                title: 'Schůzka s Kryštofem Sobotkou (VIZEON)',
                meetUrl,
                description: `Připojit se: ${meetUrl}`,
                sequence: icsSequence(now),
                now,
              }),
              'utf8',
            ),
          },
        ]
      : undefined
  return senders.mail({
    to: row.invite_to as string,
    subject: reminderSubject(row.kind, startsAt, now),
    text,
    html,
    // Nový čas = nový klíč; opakovaný pokus téže zprávy ale nic nezdvojí.
    idempotencyKey: `meeting-reminder:${row.id}:${new Date(row.send_at).toISOString()}`,
    attachments,
  })
}

/**
 * Pošle připomínky, kterým nadešel čas. Volá ji spouštěč každou minutu
 * a denní cron jako pojistku. Zapíše čas běhu do `admin_settings`.
 */
export async function processDueReminders(
  options: { now?: Date; limit?: number; budgetMs?: number } & ReminderSenders = {},
): Promise<TickResult> {
  const senders: Required<ReminderSenders> = {
    mail: options.mail ?? sendVizeonMail,
    sms: options.sms ?? sendSms,
    notify: options.notify ?? createNotification,
  }
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100)
  // Běh smí trvat 60 s a jedno odeslání čeká až 10 s. Novou zprávu proto
  // zabírá jen do 40 s, ať poslední odeslání i pojistka pozvánek doběhnou.
  const deadline = Date.now() + (options.budgetMs ?? 40_000)
  const result: TickResult = { sent: 0, failed: 0, skipped: 0 }

  try {
    // Zpráva, která zůstala viset rozeslaná napůl (spadlá funkce), se znovu
    // neposílá — u SMS by mohla přijít dvakrát. Kryštof uvidí, že neodešla.
    await adminDb`
      UPDATE meeting_reminders
         SET status = 'failed', error = 'Nejisté, jestli odešla. Odesílání se přerušilo.', updated_at = now()
       WHERE status = 'sending' AND updated_at < now() - interval '10 minutes'
    `
  } catch (err) {
    if (isMissingSchema(err)) return result
    throw err
  }

  // Zabírá se **po jedné**. Dřív se zamklo deset zpráv najednou, a když
  // poskytovatel zpomalil, zbytek zůstal ve `sending` a po deseti minutách
  // skončil jako „nejisté, jestli odešla" (audit 2026-11-24, #26). Co už tenhle
  // běh zkusil (opakovaný pokus), další zábor vynechá — zkusí ho až příští běh.
  const touched: string[] = []
  const migrated = await guestsAvailable()
  // Příjemce a odkaz na účast: u hosta z hosta, u řady na událost z události.
  const recipient = migrated
    ? `CASE WHEN r.guest_id IS NULL THEN e.invite_to ELSE (SELECT g.email FROM meeting_guests g WHERE g.id = r.guest_id) END AS invite_to,
       CASE WHEN r.guest_id IS NULL THEN e.meeting_phone ELSE (SELECT g.phone FROM meeting_guests g WHERE g.id = r.guest_id) END AS meeting_phone,
       CASE WHEN r.guest_id IS NULL THEN to_jsonb(e) ->> 'attendance_token'
            ELSE (SELECT g.attendance_token::text FROM meeting_guests g WHERE g.id = r.guest_id) END AS attendance_token,
       CASE WHEN r.guest_id IS NULL THEN to_jsonb(e) ->> 'attendance'
            ELSE (SELECT g.attendance FROM meeting_guests g WHERE g.id = r.guest_id) END AS attendance,
       r.guest_id::text AS guest_id,
       coalesce((SELECT g.removed_at IS NOT NULL FROM meeting_guests g WHERE g.id = r.guest_id), false) AS guest_removed`
    : `e.invite_to, e.meeting_phone,
       to_jsonb(e) ->> 'attendance_token' AS attendance_token,
       to_jsonb(e) ->> 'attendance' AS attendance,
       NULL::text AS guest_id, false AS guest_removed`
  const claimNext = async (): Promise<Claimed | null> => {
    const [rows] = await adminDb.batch([
      {
        // Výběr jednoho řádku je zvlášť (MATERIALIZED), ať ho plánovač nespustí
        // pro každý řádek znovu: zprávy se stejným časem (e-mail a SMS, víc
        // hostů) by se jinak zamkly všechny najednou a zbytek uvízl ve `sending`.
        text: `WITH pick AS MATERIALIZED (
                 SELECT id FROM meeting_reminders
                  WHERE status = 'pending' AND send_at <= now()
                    AND NOT (id::text = ANY (string_to_array($1, ',')))
                  ORDER BY send_at, id
                  LIMIT 1
                  FOR UPDATE SKIP LOCKED
               )
               UPDATE meeting_reminders r
                  SET status = 'sending', attempts = r.attempts + 1, updated_at = now()
                 FROM pick, calendar_events e
                WHERE r.id = pick.id AND e.id = r.event_id
               RETURNING r.id::text AS id, r.event_id::text AS event_id, r.kind, r.channel, r.attempts, r.send_at,
                         e.starts_at, e.ends_at, e.title, e.meet_url, e.invite_demo_url, e.reminders_on,
                         ${recipient}`,
        params: [touched.join(',')],
      },
    ])
    return (rows[0] as unknown as Claimed | undefined) ?? null
  }

  while (touched.length < limit && Date.now() < deadline) {
    const row = await claimNext()
    if (!row) break
    touched.push(row.id)
    const now = options.now ?? new Date()
    const startsAt = new Date(row.starts_at)
    const recipient = row.channel === 'email' ? row.invite_to : row.meeting_phone

    // Čas schůzky se změnil bez nového plánu (cesta mimo `updateCalendarEvent`):
    // připomínka by přišla moc brzy, tak se jen posune na správný čas.
    const step = REMINDER_STEPS.find((st) => st.kind === row.kind)
    if (step) {
      const expected = new Date(startsAt.getTime() - step.minutesBefore * 60_000)
      if (expected.getTime() > now.getTime() + 5 * 60_000) {
        await adminDb`
          UPDATE meeting_reminders
             SET status = 'pending', send_at = ${expected.toISOString()}, attempts = 0, error = NULL, updated_at = now()
           WHERE id = ${row.id}
        `
        continue
      }
    }

    let skip: { status: 'skipped' | 'cancelled'; why: string } | null = null
    if (!row.meet_url) skip = { status: 'cancelled', why: 'Schůzka nemá odkaz na připojení.' }
    else if (row.guest_removed) skip = { status: 'cancelled', why: 'Host už na schůzce není.' }
    else if (row.kind !== 'changed' && !row.reminders_on) skip = { status: 'cancelled', why: 'Připomínky jsou vypnuté.' }
    else if (!recipient) skip = { status: 'cancelled', why: 'Chybí kontakt.' }
    else if (!stillUseful(row.kind, startsAt, now)) skip = { status: 'skipped', why: 'Na odeslání už bylo pozdě.' }

    if (skip) {
      await adminDb`
        UPDATE meeting_reminders SET status = ${skip.status}, error = ${skip.why}, updated_at = now()
         WHERE id = ${row.id}
      `
      result.skipped++
      continue
    }

    let sent: SmsResult | SendResult
    try {
      sent = await deliver(row, now, senders)
    } catch (err) {
      sent = { ok: false, error: (err as Error).message.slice(0, 300) }
    }

    if (sent.ok) {
      await adminDb`
        UPDATE meeting_reminders
           SET status = 'sent', sent_at = now(), provider_id = ${sent.id}, error = NULL, updated_at = now()
         WHERE id = ${row.id}
      `
      result.sent++
      continue
    }

    const retry = 'retry' in sent ? sent.retry : true
    if (retry && row.attempts < MAX_ATTEMPTS) {
      // Další pokus při příštím běhu spouštěče (za minutu).
      await adminDb`
        UPDATE meeting_reminders SET status = 'pending', error = ${sent.error.slice(0, 300)}, updated_at = now()
         WHERE id = ${row.id}
      `
      continue
    }
    await adminDb`
      UPDATE meeting_reminders SET status = 'failed', error = ${sent.error.slice(0, 300)}, updated_at = now()
       WHERE id = ${row.id}
    `
    result.failed++
    await senders.notify({
      type: 'meeting_reminder_failed',
      title: `Připomínka schůzky neodešla: ${row.title}`.slice(0, 200),
      body: `${row.channel === 'sms' ? 'SMS' : 'E-mail'}: ${sent.error}`.slice(0, 500),
      link: '/dashboard/calendar',
    })
  }

  try {
    await adminDb`UPDATE admin_settings SET reminders_tick_at = now() WHERE id`
  } catch (err) {
    if (!isMissingSchema(err)) throw err
  }
  return result
}

/**
 * Denní pojistka (`send-reminders`): když čekají připomínky a spouštěč se
 * neozval přes `TICK_STALE_MS`, upozorní Kryštofa do zvonku. Vrací, jestli upozornil.
 */
export async function warnIfTriggerStopped(notify: typeof createNotification = createNotification): Promise<boolean> {
  let rows: { pending: number; tick: string | Date | null }[]
  try {
    rows = await adminDb<{ pending: number; tick: string | Date | null }>`
      SELECT (SELECT count(*)::int FROM meeting_reminders WHERE status = 'pending') AS pending,
             (SELECT reminders_tick_at FROM admin_settings WHERE id) AS tick
    `
  } catch (err) {
    if (isMissingSchema(err)) return false
    throw err
  }
  const { pending, tick } = rows[0] ?? { pending: 0, tick: null }
  if (pending === 0) return false
  if (tick && Date.now() - new Date(tick).getTime() < TICK_STALE_MS) return false
  await notify({
    type: 'meeting_reminder_failed',
    title: 'Připomínky schůzek teď neodcházejí',
    body: 'Spouštěč, který je posílá každou minutu, neběží. Zkontrolujte úlohu zakaziq-meeting-reminders v Supabase (pg_cron).',
    link: '/dashboard/calendar',
  })
  return true
}

export type ReminderRow = {
  kind: ReminderKind
  channel: Channel
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'cancelled'
  sendAt: string
  sentAt: string | null
  error: string | null
}

export type MeetingStatus = {
  reminders: ReminderRow[]
  remindersOn: boolean
  /** Běží spouštěč? `null` = ještě nikdy neběžel. */
  triggerOk: boolean | null
}

/** Stav připomínek jedné schůzky pro detail v kalendáři. Bez migrace `null`. */
export async function loadMeetingStatus(eventId: string): Promise<MeetingStatus | null> {
  try {
    const [rows, meta] = await adminDb.batch([
      {
        text: `SELECT kind, channel, status, send_at, sent_at, error
                 FROM meeting_reminders WHERE event_id = $1
                ORDER BY send_at, channel`,
        params: [eventId],
      },
      {
        text: `SELECT (SELECT reminders_on FROM calendar_events WHERE id = $1) AS reminders_on,
                      (SELECT reminders_tick_at FROM admin_settings WHERE id) AS tick`,
        params: [eventId],
      },
    ])
    const m = meta[0] as { reminders_on: boolean | null; tick: string | Date | null } | undefined
    return {
      reminders: rows.map((r) => ({
        kind: r.kind as ReminderKind,
        channel: r.channel as Channel,
        status: r.status as ReminderRow['status'],
        sendAt: new Date(r.send_at as string).toISOString(),
        sentAt: r.sent_at ? new Date(r.sent_at as string).toISOString() : null,
        error: (r.error as string | null) ?? null,
      })),
      remindersOn: Boolean(m?.reminders_on),
      triggerOk: m?.tick ? Date.now() - new Date(m.tick).getTime() < TICK_STALE_MS : null,
    }
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}

/** Je migrace 128 v databázi? Bez ní se přepínač schůzky v kalendáři neukáže. */
export async function remindersAvailable(): Promise<boolean> {
  try {
    await adminDb`SELECT 1 FROM meeting_reminders LIMIT 0`
    return true
  } catch (err) {
    if (isMissingSchema(err)) return false
    throw err
  }
}
