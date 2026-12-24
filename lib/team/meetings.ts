import 'server-only'
import { createMeetEvent, deleteGoogleEvent, inviteGoogleAttendees, moveGoogleEvent } from '@/lib/admin/google/calendar'
import { GoogleNotConnectedError, type Fetch } from '@/lib/admin/google/oauth'
import { callInstant } from './calls-model'
import { teamDb, type TeamRow } from './db'
import { teamAccessToken } from './google'
import { meetingDbErrorText, type MeetingInput, type TeamMeeting } from './meetings-model'

// Schůzky s klientem z Google účtu člověka z týmu (R-214, TM08, D-T7).
// Pořadí, aby klient nikdy nedostal pozvánku k něčemu, co u nás neexistuje:
// 1) událost s Meetem v Googlu člověka bez hostů, 2) zápis team.add_meeting
// (zakázka, kolize, limity hlídá databáze; když selže, událost se smaže),
// 3) host se přidá a pozvánku pošle Google z účtu člověka.

export type MeetingResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }
type Deps = { fetchImpl?: Fetch }

const missing = (err: unknown) => ['42883', '42P01', '3F000'].includes((err as { code?: string })?.code ?? '')
const iso = (v: unknown): string => new Date(v as string).toISOString()

function dbError(err: unknown): string {
  const e = err as { code?: string; message?: string }
  if (!['P0001', 'P0002', 'P0409', 'P0429', '23P01', '42501'].includes(e?.code ?? '')) {
    console.error('[tym/schuzky] databáze:', err instanceof Error ? err.name : 'unknown', e?.code ?? '')
  }
  return meetingDbErrorText(e?.code, e?.message)
}

function googleError(err: unknown): string {
  if (err instanceof GoogleNotConnectedError) return err.message
  console.error('[tym/schuzky] Google:', err instanceof Error ? err.message.slice(0, 200) : 'unknown')
  return 'Google Kalendář teď neodpovídá. Zkuste to prosím za chvíli.'
}

export function toMeeting(r: TeamRow): TeamMeeting {
  return {
    id: String(r.id),
    projectId: r.project_id ? String(r.project_id) : null,
    projectName: typeof r.project_name === 'string' ? r.project_name : null,
    title: String(r.title ?? ''),
    note: typeof r.note === 'string' && r.note.trim() ? r.note : null,
    guest: typeof r.guest === 'string' && r.guest ? r.guest : null,
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    meetUrl: typeof r.meet_url === 'string' && r.meet_url.startsWith('https://meet.google.com/') ? r.meet_url : null,
  }
}

export async function loadTeamMeetings(memberId: string): Promise<TeamMeeting[]> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.my_meetings()`
    return rows.map(toMeeting)
  } catch (err) {
    if (missing(err)) return []
    throw err
  }
}

export async function createTeamMeeting(
  memberId: string,
  input: MeetingInput,
  deps: Deps = {},
): Promise<MeetingResult<{ id: string; invited: boolean; meetUrl: string }>> {
  const startsAt = callInstant(input.day, input.time)
  const endsAt = new Date(startsAt.getTime() + input.minutes * 60_000)
  if (startsAt.getTime() < Date.now() - 10 * 60_000) return { ok: false, error: 'Schůzka nemůže být v minulosti.' }
  const token = (f: Fetch) => teamAccessToken(memberId, f)

  let event: { googleEventId: string; meetUrl: string }
  try {
    event = await createMeetEvent(
      {
        title: input.title,
        description: [input.note, 'Schůzka z prostoru Tým ZakazIQ.'].filter(Boolean).join('\n\n'),
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        requestId: input.id,
      },
      { fetchImpl: deps.fetchImpl, token },
    )
  } catch (err) {
    return { ok: false, error: googleError(err) }
  }

  try {
    await teamDb({ memberId })`
      SELECT team.add_meeting(${input.id}, ${input.projectId}, ${input.title}, ${startsAt.toISOString()}::timestamptz,
                              ${endsAt.toISOString()}::timestamptz, ${input.note}, ${input.guest}, ${event.googleEventId}, ${event.meetUrl})`
  } catch (err) {
    await deleteGoogleEvent(event.googleEventId, { fetchImpl: deps.fetchImpl, token }).catch((e: unknown) =>
      console.error('[tym/schuzky] úklid události v Googlu selhal:', e instanceof Error ? e.name : 'unknown'),
    )
    return { ok: false, error: dbError(err) }
  }

  let invited = false
  if (input.guest) {
    invited = await inviteGoogleAttendees(event.googleEventId, [input.guest], { fetchImpl: deps.fetchImpl, token }).then(
      () => true,
      (err: unknown) => {
        console.error('[tym/schuzky] pozvánka hosta selhala:', err instanceof Error ? err.name : 'unknown')
        return false
      },
    )
  }
  return { ok: true, id: input.id, invited, meetUrl: event.meetUrl }
}

/** Přesun: nejdřív u nás (databáze ověří), pak v Googlu s oznámením hostům; když Google selže, vrátí se čas. */
export async function moveTeamMeeting(
  memberId: string,
  input: { id: string; day: string; time: string; minutes: number },
  deps: Deps = {},
): Promise<MeetingResult> {
  const before = (await loadTeamMeetings(memberId)).find((m) => m.id === input.id)
  if (!before) return { ok: false, error: meetingDbErrorText('P0002', undefined) }
  const startsAt = callInstant(input.day, input.time)
  const endsAt = new Date(startsAt.getTime() + input.minutes * 60_000)
  const db = teamDb({ memberId })
  let googleId: string | null
  try {
    const rows = await db<{ g: string | null }>`SELECT team.move_meeting(${input.id}, ${startsAt.toISOString()}::timestamptz, ${endsAt.toISOString()}::timestamptz) AS g`
    googleId = rows[0]?.g ?? null
  } catch (err) {
    return { ok: false, error: dbError(err) }
  }
  if (!googleId) return { ok: true }
  try {
    await moveGoogleEvent(googleId, { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }, {
      fetchImpl: deps.fetchImpl,
      token: (f) => teamAccessToken(memberId, f),
      sendUpdates: 'all',
    })
    return { ok: true }
  } catch (err) {
    await db`SELECT team.move_meeting(${input.id}, ${before.startsAt}::timestamptz, ${before.endsAt}::timestamptz)`.catch(() => undefined)
    return { ok: false, error: googleError(err) }
  }
}

/** Zrušení: u nás hned, v Googlu smazání s oznámením hostům. */
export async function cancelTeamMeeting(memberId: string, id: string, deps: Deps = {}): Promise<MeetingResult<{ googleFailed: boolean }>> {
  let googleId: string | null
  try {
    const rows = await teamDb({ memberId })<{ g: string | null }>`SELECT team.cancel_meeting(${id}) AS g`
    googleId = rows[0]?.g ?? null
  } catch (err) {
    return { ok: false, error: dbError(err) }
  }
  if (!googleId) return { ok: true, googleFailed: false }
  const googleFailed = await deleteGoogleEvent(googleId, {
    fetchImpl: deps.fetchImpl,
    token: (f) => teamAccessToken(memberId, f),
    sendUpdates: 'all',
  }).then(
    () => false,
    (err: unknown) => {
      console.error('[tym/schuzky] smazání v Googlu selhalo:', err instanceof Error ? err.name : 'unknown')
      return true
    },
  )
  return { ok: true, googleFailed }
}

/** Výmaz kontaktu klienta (GDPR, TM10): událost schůzky týmu v Googlu toho člověka, bez zprávy hostům. */
export async function deleteTeamMeetingInGoogle(memberId: string, googleEventId: string, deps: Deps = {}): Promise<void> {
  await deleteGoogleEvent(googleEventId, { fetchImpl: deps.fetchImpl, token: (f) => teamAccessToken(memberId, f) })
}

/* ─── Konzultace z /klient u zakázky člověka (R-214, TM08b, D-T14, migrace 206) ── */

/**
 * Meet ke konzultaci z Google účtu člověka. Pořadí jako u schůzky: událost bez
 * hostů → odkaz u nás (`team.set_consultation_meet`; když selže, událost se
 * v Googlu smaže) → klient jako host, pozvánku pošle Google.
 */
export async function createTeamConsultationMeet(
  memberId: string,
  input: { eventId: string; requestId: string; title: string; description: string; startsAt: string; endsAt: string; guest: string | null },
  deps: Deps = {},
): Promise<MeetingResult<{ meetUrl: string; invited: boolean }>> {
  const g = { fetchImpl: deps.fetchImpl, token: (f: Fetch) => teamAccessToken(memberId, f) }
  let event: { googleEventId: string; meetUrl: string }
  try {
    event = await createMeetEvent(
      { title: input.title, description: input.description, startsAt: input.startsAt, endsAt: input.endsAt, requestId: input.requestId },
      g,
    )
  } catch (err) {
    return { ok: false, error: googleError(err) }
  }
  try {
    await teamDb({ memberId })`SELECT team.set_consultation_meet(${input.eventId}, ${event.googleEventId}, ${event.meetUrl})`
  } catch (err) {
    await deleteGoogleEvent(event.googleEventId, g).catch((e: unknown) =>
      console.error('[tym/konzultace] úklid události v Googlu selhal:', e instanceof Error ? e.name : 'unknown'),
    )
    return { ok: false, error: dbError(err) }
  }
  const invited = input.guest
    ? await inviteGoogleAttendees(event.googleEventId, [input.guest], g).then(
        () => true,
        (err: unknown) => {
          console.error('[tym/konzultace] pozvánka klienta selhala:', err instanceof Error ? err.name : 'unknown')
          return false
        },
      )
    : false
  return { ok: true, meetUrl: event.meetUrl, invited }
}

/** Přesun konzultace klientem: v Googlu člověka s oznámením hostovi. */
export async function moveTeamConsultationInGoogle(
  memberId: string,
  googleEventId: string,
  when: { startsAt: string; endsAt: string },
  deps: Deps = {},
): Promise<boolean> {
  return moveGoogleEvent(googleEventId, when, {
    fetchImpl: deps.fetchImpl,
    token: (f) => teamAccessToken(memberId, f),
    sendUpdates: 'all',
  }).then(
    () => true,
    (err: unknown) => {
      console.error('[tym/konzultace] přesun v Googlu selhal:', err instanceof Error ? err.name : 'unknown')
      return false
    },
  )
}

/** Zrušení konzultace klientem: smazání v Googlu člověka s oznámením hostovi. */
export async function deleteTeamConsultationInGoogle(memberId: string, googleEventId: string, deps: Deps = {}): Promise<boolean> {
  return deleteGoogleEvent(googleEventId, {
    fetchImpl: deps.fetchImpl,
    token: (f) => teamAccessToken(memberId, f),
    sendUpdates: 'all',
  }).then(
    () => true,
    (err: unknown) => {
      console.error('[tym/konzultace] smazání v Googlu selhalo:', err instanceof Error ? err.name : 'unknown')
      return false
    },
  )
}
