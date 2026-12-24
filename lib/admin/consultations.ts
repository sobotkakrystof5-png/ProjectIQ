import 'server-only'
import { adminDb } from '@/lib/admin/db'
import type { createMeetEvent, deleteGoogleEvent, moveGoogleEvent } from '@/lib/admin/google/calendar'
import type { Fetch } from '@/lib/admin/google/oauth'
import { deleteMeetingInGoogle, moveMeetingInGoogle } from '@/lib/admin/meetings/google'
import { googleConfigured } from '@/lib/admin/google/oauth'
import { consultationInvite, renderConsultationEmail } from '@/lib/admin/consultation-email'
import { convertToMeeting, guestsAvailable, syncMeetingAfterEdit } from '@/lib/admin/meetings'
import { adoptConsultationEvent } from '@/lib/admin/meetings/consultation'
import { sendVizeonMail } from '@/lib/admin/vizeon-mail'
import { meetingWhen } from '@/lib/admin/meeting-email'
import { createNotification } from '@/lib/notifications'
import { projectPath } from '@/lib/lead-origins'
import { CHANNEL_LABELS, type ConsultationChannel } from '@/lib/types'
import { createTeamConsultationMeet, deleteTeamConsultationInGoogle, moveTeamConsultationInGoogle } from '@/lib/team/meetings'
import { TEAM_CALENDAR_PATH } from '@/lib/team/paths'

/**
 * Co se stane po rezervaci konzultace (KP14, R-126) — z `/klient` i z `/p`.
 *
 * Rezervaci samotnou zapisuje databáze (`consultation_book`, migrace 123).
 * Tady se jen dokončí to, co v Googlu a v poště nesmí rezervaci shodit:
 *  1. **Google Meet** — událost v kalendáři Kryštofa (R-114). Selže-li,
 *     rezervace platí dál a Kryštof dostane upozornění.
 *  2. **Potvrzení klientovi** z krystof@vizeon.cz přes Resend. Řádek si zamkne
 *     `confirmation_sent_at`, takže e-mail neodejde dvakrát.
 *  3. **Zvonek** Kryštofovi.
 *
 * Volá se s id rezervace, které vrátila databázová funkce — nikdy s ničím,
 * co přišlo z prohlížeče (DECISIONS #043). Běží vlastníkem tabulek, protože
 * Google token a pošta patří adminu, ne klientovi.
 *
 * **Od SC04 (R-177, D-S5)** je konzultace s Google Meet normální schůzka:
 * zrcadlovou událost převede služba schůzek (`convertToMeeting`) — Meet, host
 * (člen prostoru, u `/p` e-mail zakázky), pozvánka s `.ics` a odkazem na účast,
 * připomínky z `meeting_reminders`. Staré potvrzení (`renderConsultationEmail`)
 * zůstává pro kanály bez Meetu, pro Meet, který se nepovedl, a pro databázi
 * bez migrace 162.
 *
 * **Konzultace člověka z týmu** (R-214, D-T14, migrace 206): zakázka je jeho
 * a klient si vybral z jeho volna. Meet založí Google **z účtu toho člověka**
 * (`lib/team/meetings.ts`, jediné místo pro Google lidí z týmu), pozvánku,
 * přesun i zrušení posílá klientovi Google (TM08, DECISIONS #111) a odkaz
 * zapisuje `team.set_consultation_meet` (admin_app událost týmu měnit nesmí, 202). Když účet propojený nemá nebo
 * Google selže, konzultace platí, klient dostane potvrzení z krystof@vizeon.cz
 * bez odkazu a člověk i Kryštof upozornění.
 */

type Deps = {
  createMeet?: typeof createMeetEvent
  deleteMeet?: typeof deleteGoogleEvent
  moveMeet?: typeof moveGoogleEvent
  /** Jen pro testy konzultací týmu: podvržený Google (token i události). */
  teamFetch?: Fetch
  send?: typeof sendVizeonMail
  notify?: typeof createNotification
  googleReady?: () => boolean
}

type SlotRow = {
  id: string
  project_id: string
  scheduled_at: string | Date
  duration_minutes: number | null
  channel: ConsultationChannel
  client_wish: string
  meeting_link: string | null
  meet_status: string | null
  booked_via: 'odkaz' | 'prostor' | null
  client_email: string | null
  calendar_event_id: string | null
  google_event_id: string | null
  client_name: string
  project_email: string | null
  member_email: string | null
  member_name: string | null
  /** Zrcadlová událost už je schůzka s hosty (SC04). */
  has_guests: boolean
  /** Konzultace člověka z týmu (D-T14, migrace 206), jinak null. */
  team_member_id: string | null
  team_member_name: string | null
  /** Host události (u konzultace týmu: komu poslal pozvánku Google). */
  event_guest: string | null
}

async function loadSlot(slotId: string, migrated: boolean): Promise<SlotRow | null> {
  const [rows] = await adminDb.batch([
    {
      text: `SELECT cs.id::text, cs.project_id::text, cs.scheduled_at, cs.duration_minutes, cs.channel,
                    cs.client_wish, cs.meeting_link, cs.meet_status, cs.booked_via, cs.client_email,
                    cs.calendar_event_id::text, e.google_event_id,
                    p.client_name, p.client_email AS project_email, m.email AS member_email, m.name AS member_name,
                    ${migrated ? 'EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id)' : 'false'} AS has_guests,
                    to_jsonb(cs) ->> 'team_member_id' AS team_member_id,
                    to_jsonb(e) ->> 'invite_to' AS event_guest
               FROM consultation_slots cs
               JOIN projects p ON p.id = cs.project_id
               LEFT JOIN calendar_events e ON e.id = cs.calendar_event_id
               LEFT JOIN portal.members m ON m.id = cs.portal_member_id
              WHERE cs.id = $1`,
      params: [slotId],
    },
  ])
  const row = (rows[0] as unknown as SlotRow | undefined) ?? null
  if (!row) return null
  // Jméno člověka jen u jeho konzultace (schéma team nemusí v testech být).
  row.team_member_name = null
  if (row.team_member_id) {
    const named = await adminDb<{ name: string }>`SELECT name FROM team.members WHERE id = ${row.team_member_id}`
    row.team_member_name = named[0]?.name ?? null
  }
  return row
}

const iso = (v: string | Date) => new Date(v).toISOString()
const minutesOf = (row: SlotRow) => row.duration_minutes ?? 60

/** Kam jde potvrzení: člen z prostoru, u odkazu `/p` jen e-mail ze zakázky (audit 2026-11-15). */
function recipientOf(row: SlotRow): string | null {
  const to = row.booked_via === 'prostor' ? (row.member_email ?? row.client_email) : row.project_email
  return to?.trim() || null
}

function manageUrlOf(row: SlotRow): string | null {
  if (row.booked_via !== 'prostor') return null
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  return base.startsWith('https://') ? `${base}/klient/projekt/${row.project_id}` : null
}

/**
 * Konzultace s Meetem, ze které schůzka udělat nejde (databáze bez migrace 162,
 * rezervace bez zrcadlové události): Meet se tu nezakládá (R-177, jen služba
 * schůzek). Rezervace platí a Kryštof dostane upozornění, ať pošle odkaz sám.
 */
async function meetUnavailable(row: SlotRow, deps: Deps): Promise<SlotRow> {
  if (row.channel !== 'meet' || row.meet_status !== 'pending') return row
  const claimed = await adminDb<{ id: string }>`
    UPDATE consultation_slots SET meet_status = 'creating'
    WHERE id = ${row.id} AND meet_status = 'pending'
    RETURNING id::text
  `
  if (!claimed[0]) return row
  return failMeet(row, iso(row.scheduled_at), 'Ke konzultaci chybí událost v kalendáři nebo aktualizace databáze.', deps)
}

/** Kdo je host schůzky: člen z prostoru, u odkazu `/p` klient zakázky. */
function guestNameOf(row: SlotRow): string | null {
  return (row.booked_via === 'prostor' ? row.member_name?.trim() : null) || row.client_name || null
}

async function failMeet(row: SlotRow, startsAt: string, reason: string, deps: Deps): Promise<SlotRow> {
  console.error('[konzultace] Meet se nevytvořil:', reason)
  const marked = await adminDb<{ id: string }>`
    UPDATE consultation_slots SET meet_status = 'failed' WHERE id = ${row.id} AND meet_status = 'creating'
    RETURNING id::text
  `
  // Rezervaci mezitím klient zrušil — není o čem psát.
  if (!marked[0]) return { ...row, meet_status: 'failed' }
  await (deps.notify ?? createNotification)({
    type: 'consultation_meet_failed',
    title: `Odkaz na Meet se nevytvořil — ${row.client_name}`,
    body: `Konzultace ${meetingWhen(startsAt)} platí. Pošlete klientovi odkaz sami.`,
    link: projectPath(row.project_id),
  })
  return { ...row, meet_status: 'failed' }
}

/**
 * Konzultace s Meetem jako schůzka (SC04): zrcadlová událost se převede službou
 * schůzek. Host dostane pozvánku s `.ics` a odkazem na účast (po odkladu fronty
 * odložených zpráv), připomínky jdou z `meeting_reminders`. Staré potvrzení se
 * pak neposílá (`confirmation_sent_at` se zapíše hned).
 */
async function ensureMeeting(row: SlotRow, deps: Deps): Promise<SlotRow> {
  if (row.meet_status !== 'pending' || !row.calendar_event_id) return row
  const claimed = await adminDb<{ id: string }>`
    UPDATE consultation_slots SET meet_status = 'creating'
    WHERE id = ${row.id} AND meet_status = 'pending'
    RETURNING id::text
  `
  if (!claimed[0]) return row

  const startsAt = iso(row.scheduled_at)
  if (!(deps.googleReady ?? googleConfigured)()) return failMeet(row, startsAt, 'Google účet není nastavený.', deps)

  const to = recipientOf(row)
  const invite = consultationInvite({ startsAt, topic: row.client_wish, manageUrl: manageUrlOf(row) })
  let result: Awaited<ReturnType<typeof convertToMeeting>>
  try {
    result = await convertToMeeting(
      row.calendar_event_id,
      {
        guests: to ? [{ name: guestNameOf(row), email: to }] : [],
        reminders: true,
        sendInvites: to !== null,
        invite: { ...invite, demoUrl: null },
        source: 'prostor',
      },
      { createMeet: deps.createMeet, deleteMeet: deps.deleteMeet },
    )
  } catch (err) {
    result = { ok: false, error: (err as Error).message }
  }
  if (!result.ok) return failMeet(row, startsAt, result.error, deps)

  await adminDb`
    UPDATE consultation_slots
       SET meeting_link = ${result.meetUrl}, meet_status = 'ready', confirmation_sent_at = coalesce(confirmation_sent_at, now())
     WHERE id = ${row.id}
  `
  return { ...row, meeting_link: result.meetUrl, meet_status: 'ready', has_guests: result.guestIds.length > 0 }
}

/* ─── Konzultace člověka z týmu (D-T14, migrace 206) ───────────────────────── */

/** Zvonek v /tym. Selhání nesmí shodit rezervaci. */
async function notifyTeamMember(
  memberId: string,
  type: 'consultation_booked' | 'consultation_moved' | 'consultation_cancelled' | 'consultation_meet_failed',
  title: string,
  body: string,
  projectId: string,
): Promise<void> {
  try {
    await adminDb`
      INSERT INTO team.notifications (member_id, type, title, body, link, project_id)
      VALUES (${memberId}, ${type}, ${title.slice(0, 200)}, ${body.slice(0, 400)}, ${TEAM_CALENDAR_PATH}, ${projectId})
    `
  } catch (err) {
    console.error('[konzultace] zvonek pro tým se nezapsal:', err instanceof Error ? err.name : 'unknown')
  }
}

const teamLabel = (row: SlotRow) => row.team_member_name?.trim() || 'člověk z týmu'

async function failTeamMeet(row: SlotRow, memberId: string, reason: string, deps: Deps): Promise<SlotRow> {
  console.error('[konzultace] Meet z účtu člověka z týmu se nevytvořil:', reason.slice(0, 200))
  const marked = await adminDb<{ id: string }>`
    UPDATE consultation_slots SET meet_status = 'failed' WHERE id = ${row.id} AND meet_status = 'creating'
    RETURNING id::text
  `
  if (!marked[0]) return { ...row, meet_status: 'failed' }
  const when = meetingWhen(iso(row.scheduled_at))
  await notifyTeamMember(
    memberId,
    'consultation_meet_failed',
    `Ke konzultaci s ${row.client_name} chybí odkaz na Meet`,
    `Konzultace ${when} platí. Propojte Google v Profilu, nebo klientovi pošlete odkaz sami.`,
    row.project_id,
  )
  await (deps.notify ?? createNotification)({
    type: 'consultation_meet_failed',
    title: `Odkaz na Meet se nevytvořil — ${row.client_name} (${teamLabel(row)})`,
    body: `Konzultace ${when} platí. ${teamLabel(row)} má klientovi poslat odkaz.`,
    link: projectPath(row.project_id),
  })
  return { ...row, meet_status: 'failed' }
}

/**
 * Meet z Google účtu člověka (`createTeamConsultationMeet`). Když pozvánka
 * klientovi neodejde, host u události zmizí a klient dostane potvrzení
 * s odkazem z krystof@vizeon.cz.
 */
async function ensureTeamMeet(row: SlotRow, memberId: string, deps: Deps): Promise<SlotRow> {
  if (row.channel !== 'meet' || row.meet_status !== 'pending' || !row.calendar_event_id) return row
  const claimed = await adminDb<{ id: string }>`
    UPDATE consultation_slots SET meet_status = 'creating'
    WHERE id = ${row.id} AND meet_status = 'pending'
    RETURNING id::text
  `
  if (!claimed[0]) return row

  const startsAt = iso(row.scheduled_at)
  if (!(deps.googleReady ?? googleConfigured)()) return failTeamMeet(row, memberId, 'Google účet není nastavený.', deps)
  const to = recipientOf(row)
  const res = await createTeamConsultationMeet(
    memberId,
    {
      eventId: row.calendar_event_id,
      requestId: row.id,
      title: `Konzultace: ${row.client_name}`,
      description: [row.client_wish, 'Konzultace z klientského prostoru ZakazIQ.'].filter(Boolean).join('\n\n'),
      startsAt,
      endsAt: new Date(new Date(startsAt).getTime() + minutesOf(row) * 60_000).toISOString(),
      guest: to,
    },
    { fetchImpl: deps.teamFetch },
  )
  if (!res.ok) return failTeamMeet(row, memberId, res.error, deps)
  if (!res.invited) {
    // Potvrzení s odkazem pošle ZakazIQ (sendConfirmation); u přesunu taky.
    await adminDb`UPDATE calendar_events SET invite_to = NULL WHERE id = ${row.calendar_event_id}`
    await adminDb`UPDATE consultation_slots SET confirmation_sent_at = NULL WHERE id = ${row.id}`
  }
  return { ...row, meeting_link: res.meetUrl, meet_status: 'ready', has_guests: res.invited, event_guest: res.invited ? to : null }
}

async function finishTeamBooking(row0: SlotRow, memberId: string, notify: boolean, deps: Deps): Promise<void> {
  const row = await ensureTeamMeet(row0, memberId, deps)
  if (row.has_guests) {
    await adminDb`UPDATE consultation_slots SET confirmation_sent_at = now() WHERE id = ${row.id} AND confirmation_sent_at IS NULL`
  } else {
    await sendConfirmation(row, 'booked', deps)
  }
  if (!notify) return
  const when = meetingWhen(iso(row.scheduled_at))
  await notifyTeamMember(memberId, 'consultation_booked', `Nová konzultace — ${row.client_name}`, `${when} · ${row.client_wish}`, row.project_id)
  await (deps.notify ?? createNotification)({
    type: 'consultation_booked',
    title: `Nová konzultace u ${teamLabel(row)} — ${row.client_name}`,
    body: `${when} · ${row.client_wish}`.slice(0, 300),
    link: projectPath(row.project_id),
  })
}

async function finishTeamMove(row: SlotRow, memberId: string, move: { googleEventId: string | null; minutes: number }, deps: Deps): Promise<void> {
  const startsAt = iso(row.scheduled_at)
  let googleOk = false
  if (move.googleEventId) {
    const endsAt = new Date(new Date(startsAt).getTime() + move.minutes * 60_000).toISOString()
    googleOk = await moveTeamConsultationInGoogle(memberId, move.googleEventId, { startsAt, endsAt }, { fetchImpl: deps.teamFetch })
  }
  // Hostovi události změnu oznámil Google; jinak nové potvrzení ze ZakazIQ.
  if (googleOk && row.event_guest) {
    await adminDb`UPDATE consultation_slots SET confirmation_sent_at = now() WHERE id = ${row.id}`
  } else {
    await sendConfirmation(row, 'moved', deps)
  }
  const when = meetingWhen(startsAt)
  await notifyTeamMember(memberId, 'consultation_moved', `Klient přesunul konzultaci — ${row.client_name}`, `Nově ${when}.`, row.project_id)
  await (deps.notify ?? createNotification)({
    type: 'consultation_changed',
    title: `Klient přesunul konzultaci u ${teamLabel(row)} — ${row.client_name}`,
    body: `Nově ${when}.`,
    link: projectPath(row.project_id),
  })
}

/** U koho je konzultace (před zrušením klientem, kdy rezervace ještě existuje). */
export async function consultationTeamMember(slotId: string): Promise<string | null> {
  const rows = await adminDb<{ m: string | null }>`
    SELECT to_jsonb(cs) ->> 'team_member_id' AS m FROM consultation_slots cs WHERE cs.id = ${slotId}
  `
  return rows[0]?.m ?? null
}

async function sendConfirmation(row: SlotRow, kind: 'booked' | 'moved', deps: Deps): Promise<void> {
  if (row.booked_via === null) return
  const to = recipientOf(row)
  if (!to) {
    // Bez adresy se nemá kam poslat — ať to denní pojistka nezkouší pořád znovu.
    await adminDb`UPDATE consultation_slots SET confirmation_sent_at = now() WHERE id = ${row.id} AND confirmation_sent_at IS NULL`
    return
  }
  const claimed = await adminDb<{ id: string }>`
    UPDATE consultation_slots SET confirmation_sent_at = now()
    WHERE id = ${row.id} AND confirmation_sent_at IS NULL
    RETURNING id::text
  `
  if (!claimed[0]) return

  const startsAt = iso(row.scheduled_at)
  const mail = renderConsultationEmail({
    kind,
    startsAt,
    minutes: minutesOf(row),
    topic: row.client_wish,
    joinUrl: row.meeting_link && row.meeting_link !== '#' ? row.meeting_link : null,
    channelLabel: CHANNEL_LABELS[row.channel] ?? 'Google Meet',
    manageUrl: manageUrlOf(row),
  })
  let ok = false
  try {
    const res = await (deps.send ?? sendVizeonMail)({
      to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      idempotencyKey: `consultation:${row.id}:${new Date(startsAt).getTime()}`,
    })
    ok = res.ok
    if (!res.ok) console.error('[konzultace] Potvrzení neodešlo:', res.error)
  } catch (err) {
    console.error('[konzultace] Potvrzení neodešlo:', (err as Error).message)
  }
  // Neodeslané potvrzení zkusí znovu denní pojistka.
  if (!ok) await adminDb`UPDATE consultation_slots SET confirmation_sent_at = NULL WHERE id = ${row.id}`
}

/** Po rezervaci (`notify`) nebo z denní pojistky (bez zvonku). */
export async function finishConsultationBooking(
  slotId: string,
  options: { notify?: boolean } = {},
  deps: Deps = {},
): Promise<void> {
  const migrated = await guestsAvailable()
  const loaded = await loadSlot(slotId, migrated)
  if (!loaded) return
  if (loaded.team_member_id) return finishTeamBooking(loaded, loaded.team_member_id, options.notify !== false, deps)
  const asMeeting = migrated && loaded.channel === 'meet' && loaded.calendar_event_id !== null
  const row = asMeeting ? await ensureMeeting(loaded, deps) : await meetUnavailable(loaded, deps)
  // Schůzce odešla (nebo čeká) pozvánka hostovi; staré potvrzení jen bez ní.
  if (row.has_guests) {
    await adminDb`UPDATE consultation_slots SET confirmation_sent_at = now() WHERE id = ${row.id} AND confirmation_sent_at IS NULL`
  } else {
    await sendConfirmation(row, 'booked', deps)
  }
  if (options.notify !== false) {
    await (deps.notify ?? createNotification)({
      type: 'consultation_booked',
      title: `Nová konzultace — ${row.client_name}`,
      body: `${meetingWhen(iso(row.scheduled_at))} · ${row.client_wish}`.slice(0, 300),
      link: projectPath(row.project_id),
    })
  }
}

/**
 * Po přesunu klientem (databáze už posunula rezervaci, událost i Hovory):
 * u schůzky služba — Google, nové připomínky, nový odkaz na účast a zpráva
 * o změně hostům, kterým odešla pozvánka; jinak po staru nové potvrzení. Zvonek.
 */
export async function finishConsultationMove(
  slotId: string,
  move: { googleEventId: string | null; minutes: number },
  deps: Deps = {},
): Promise<void> {
  const migrated = await guestsAvailable()
  let row = await loadSlot(slotId, migrated)
  if (!row) return
  if (row.team_member_id) return finishTeamMove(row, row.team_member_id, move, deps)
  const startsAt = iso(row.scheduled_at)
  if (migrated && row.calendar_event_id && !row.has_guests) {
    // Konzultace rezervovaná před SC04: napřed schůzkou, ať zprávu o změně dostane.
    if (await adoptConsultationEvent(row.calendar_event_id)) row = { ...row, has_guests: true }
  }
  if (row.has_guests && row.calendar_event_id) {
    await syncMeetingAfterEdit(
      row.calendar_event_id,
      { timeChanged: true, notifyClient: true, noticeDelaySeconds: 0 },
      { moveMeet: deps.moveMeet },
    )
    await adminDb`UPDATE consultation_slots SET confirmation_sent_at = now() WHERE id = ${row.id}`
    await (deps.notify ?? createNotification)({
      type: 'consultation_changed',
      title: `Klient přesunul konzultaci — ${row.client_name}`,
      body: `Nově ${meetingWhen(startsAt)}.`,
      link: projectPath(row.project_id),
    })
    return
  }
  if (move.googleEventId) {
    const endsAt = new Date(new Date(startsAt).getTime() + move.minutes * 60_000).toISOString()
    await (deps.moveMeet ?? moveMeetingInGoogle)(move.googleEventId, { startsAt, endsAt }).catch((err) =>
      console.error('[konzultace] Přesun v Googlu selhal:', (err as Error).message),
    )
  }
  await sendConfirmation(row, 'moved', deps)
  await (deps.notify ?? createNotification)({
    type: 'consultation_changed',
    title: `Klient přesunul konzultaci — ${row.client_name}`,
    body: `Nově ${meetingWhen(startsAt)}.`,
    link: projectPath(row.project_id),
  })
}

/** Po zrušení klientem: událost v Googlu pryč, zvonek. Data už smazala databáze. */
export async function finishConsultationCancel(
  cancelled: { googleEventId: string | null; projectId: string; clientName: string; startsAt: string; teamMemberId?: string | null },
  deps: Deps = {},
): Promise<void> {
  const memberId = cancelled.teamMemberId ?? null
  if (memberId) {
    // Událost je v Googlu člověka; zrušení hostovi oznámí Google.
    if (cancelled.googleEventId) {
      await deleteTeamConsultationInGoogle(memberId, cancelled.googleEventId, { fetchImpl: deps.teamFetch })
    }
    const when = meetingWhen(cancelled.startsAt)
    await notifyTeamMember(memberId, 'consultation_cancelled', `Klient zrušil konzultaci — ${cancelled.clientName}`, `Byla domluvená na ${when}. Čas je zase volný.`, cancelled.projectId)
    await (deps.notify ?? createNotification)({
      type: 'consultation_changed',
      title: `Klient zrušil konzultaci u člověka z týmu — ${cancelled.clientName}`,
      body: `Byla domluvená na ${when}.`,
      link: projectPath(cancelled.projectId),
    })
    return
  }
  if (cancelled.googleEventId) {
    await (deps.deleteMeet ?? deleteMeetingInGoogle)(cancelled.googleEventId).catch((err) =>
      console.error('[konzultace] Smazání v Googlu selhalo:', (err as Error).message),
    )
  }
  await (deps.notify ?? createNotification)({
    type: 'consultation_changed',
    title: `Klient zrušil konzultaci — ${cancelled.clientName}`,
    body: `Byla domluvená na ${meetingWhen(cancelled.startsAt)}. Čas je zase volný.`,
    link: projectPath(cancelled.projectId),
  })
}

/**
 * Denní pojistka (cron `send-reminders`): rezervace, kterým po rezervaci
 * nedoběhl Meet nebo potvrzení (spadlá funkce, výpadek Googlu či Resendu).
 * Zaseknuté „zakládá se" starší deseti minut se vrátí do fronty.
 */
export async function finishUnfinishedConsultations(deps: Deps = {}): Promise<number> {
  let ids: { id: string }[]
  try {
    await adminDb`
      UPDATE consultation_slots SET meet_status = 'pending'
      WHERE meet_status = 'creating' AND created_at < now() - interval '10 minutes' AND scheduled_at > now()
    `
    ids = await adminDb<{ id: string }>`
      SELECT id::text FROM consultation_slots
      WHERE scheduled_at > now()
        AND created_at < now() - interval '10 minutes'
        AND (meet_status = 'pending' OR (booked_via IS NOT NULL AND confirmation_sent_at IS NULL))
      ORDER BY scheduled_at
      LIMIT 20
    `
  } catch (err) {
    // Databáze bez migrace 123 — nic k dokončení.
    if ((err as { code?: string })?.code === '42703') return 0
    throw err
  }
  for (const { id } of ids) await finishConsultationBooking(id, { notify: false }, deps)
  return ids.length
}
