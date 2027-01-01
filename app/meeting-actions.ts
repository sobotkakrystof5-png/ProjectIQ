'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import {
  addGuest,
  applyMeetingSettings,
  assignRecording,
  linkRecordingsToCalendar,
  listMeetings,
  recordingMeetingSuggestions,
  unlinkRecordings,
  removeGuest,
  resendInvite,
  restoreGuest,
  convertToMeeting,
  guestsAvailable,
  hasGuests,
  resendEventInvites,
  undoMeeting as undoServiceMeeting,
  undoOutreachMeeting,
  recordArrangedMeeting,
  retryInvite,
  type ArrangedResult,
  type MeetingSetupResult,
  type ConvertMeetingResult,
  type MeetingListItem,
  type RecordingLink,
  type RecordingMeeting,
} from '@/lib/admin/meetings'
import { loadMeetingStatus, planReminders, remindersAvailable, TICK_STALE_MS, type MeetingStatus } from '@/lib/admin/meeting-reminders'
import { disconnectGoogle, googleStatus } from '@/lib/admin/google/oauth'
import { vizeonMailConfigured } from '@/lib/admin/vizeon-mail'
import { smsConfigured } from '@/lib/admin/sms'
import { adminDb } from '@/lib/admin/db'
import { attendanceUrl } from '@/lib/admin/attendance'
import { whatsappConfigured } from '@/lib/admin/whatsapp-api'
import type { WhatsappKind, WhatsappSent } from '@/lib/admin/meetings/whatsapp'
import { normalizePhone } from '@/lib/contacts/normalize'
import { findPhoneByEmail, type FoundPhone } from '@/lib/admin/contact-phone'
import { pragueWallClockToISO } from '@/lib/prague-time'
import { scheduleFromContext, type MeetingFormResult } from '@/lib/admin/meetings/entry'
import { setEventForClient } from '@/app/calendar-client-actions'
import { LEADS_INBOX_PATH } from '@/lib/lead-origins'
import { loadMeetingPrep } from '@/lib/admin/meetings/prep'
import { prepQuestions, type MeetingPrep, type PrepQuestion } from '@/lib/admin/meetings/prep-model'

/**
 * Akce schůzek adminu. Schůzku s Google Meet zakládá, převádí, posouvá a ruší
 * jen služba `@/lib/admin/meetings` (R-177); pozvánka čeká 15 s na „Zpět"
 * ve frontě odložených zpráv. „Schůzka domluvena" u firmy od asistenta je
 * zápis bez Meetu a bez e-mailu.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function revalidate() {
  revalidatePath('/dashboard/calls')
  revalidatePath('/dashboard/ai-asistent')
  revalidatePath('/dashboard/calendar')
  revalidatePath('/dashboard')
}

const arrangedSchema = z.object({
  outreachId: z.string().regex(UUID),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Neplatné datum.'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Neplatný čas.'),
  minutes: z.number().int().min(15).max(180),
  note: z
    .string()
    .trim()
    .max(300, 'Poznámka je moc dlouhá.')
    .refine((s) => !/[\r\n]/.test(s), 'Poznámka musí být na jednom řádku.'),
})

/**
 * „Schůzka domluvena": termín domluvený s klientem jinde se jen zapíše do
 * kalendáře a Hovorů. Bez Google Meetu a bez e-mailu; „Zpět" je `undoMeeting`.
 */
export async function recordMeeting(raw: unknown): Promise<ArrangedResult> {
  await requireAuth()
  const parsed = arrangedSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }

  const { date, time, ...rest } = parsed.data
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  const result = await recordArrangedMeeting({ ...rest, startsAt: pragueWallClockToISO(y, m, d, h, min) })
  if (result.ok) revalidate()
  return result
}

export async function undoMeeting(eventId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAuth()
  if (!UUID.test(eventId)) return { ok: false, error: 'Schůzka nenalezena.' }
  const result = await undoOutreachMeeting(eventId)
  revalidate()
  return result
}

export async function resendMeetingInvite(eventId: string): Promise<{ ok: boolean; error?: string }> {
  await requireAuth()
  if (!UUID.test(eventId)) return { ok: false, error: 'Schůzka nenalezena.' }
  // Schůzka s hosty (R-177): znovu všem, komu pozvánka neodešla nebo nedorazila.
  const status = (await hasGuests(eventId)) ? await resendEventInvites(eventId) : await retryInvite(eventId)
  revalidate()
  return status === 'sent' ? { ok: true } : { ok: false, error: 'E-mail se nepodařilo odeslat.' }
}

export async function disconnectGoogleAccount(): Promise<void> {
  await requireAuth()
  await disconnectGoogle()
  revalidatePath('/dashboard/profil')
}

// ─── Schůzka přímo z kalendáře (R-137) ────────────────────────────────────────

export type MeetingReadiness = {
  /** Je v databázi migrace 128? Bez ní přepínač schůzky v kalendáři není. */
  available: boolean
  google: boolean
  mail: boolean
  sms: boolean
  /** Běží spouštěč připomínek? `null` = ještě nikdy neběžel. */
  trigger: boolean | null
}

export async function getMeetingReadiness(): Promise<MeetingReadiness> {
  await requireAuth()
  const [available, google] = await Promise.all([remindersAvailable(), googleStatus()])
  let trigger: boolean | null = null
  if (available) {
    const rows = await adminDb<{ tick: string | Date | null }>`SELECT reminders_tick_at AS tick FROM admin_settings WHERE id`
    const tick = rows[0]?.tick
    trigger = tick ? Date.now() - new Date(tick).getTime() < TICK_STALE_MS : null
  }
  return {
    available,
    google: google.configured && google.connected,
    mail: vizeonMailConfigured(),
    sms: smsConfigured(),
    trigger,
  }
}

/** Telefon klienta podle e-mailu z Kontaktů, Hovorů, zakázek a od asistenta. */
export async function findClientPhone(email: unknown): Promise<FoundPhone | null> {
  await requireAuth()
  const parsed = z.string().trim().max(254).email().safeParse(email)
  if (!parsed.success) return null
  return findPhoneByEmail(parsed.data)
}

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .url('Odkaz na ukázku musí být celá adresa, například https://…')
  .refine((u) => u.startsWith('https://'), 'Odkaz na ukázku musí začínat https://.')

const draftSchema = z.object({
  email: z.string().trim().max(254).email('Zadejte prosím e-mail klienta. Pošleme na něj pozvánku.'),
  phone: z.string().trim().max(40).nullable(),
  subject: z
    .string()
    .trim()
    .min(1, 'Předmět je povinný.')
    .max(200)
    .refine((v) => !/[\r\n]/.test(v), 'Předmět musí být na jednom řádku.'),
  intro: z.string().trim().min(1, 'Text pozvánky je povinný.').max(4000),
  demoUrl: httpsUrl.nullable(),
  reminders: z.boolean(),
})

type DraftParsed = z.infer<typeof draftSchema>

/** Telefon pro SMS v mezinárodním tvaru, nebo chyba pro formulář. */
function smsPhone(raw: string | null): { ok: true; phone: string | null } | { ok: false; error: string } {
  if (!raw?.trim()) return { ok: true, phone: null }
  const phone = normalizePhone(raw)
  return phone ? { ok: true, phone } : { ok: false, error: 'Telefon nejde přečíst. Zkontrolujte ho prosím i s předvolbou.' }
}

/** Existující událost se stane schůzkou. */
export async function makeEventMeeting(raw: unknown): Promise<MeetingSetupResult> {
  await requireAuth()
  const parsed = z.object({ eventId: z.string().regex(UUID), draft: draftSchema }).safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const phone = smsPhone(parsed.data.draft.phone)
  if (!phone.ok) return phone
  const { eventId, draft } = parsed.data

  if (!(await guestsAvailable())) {
    return { ok: false, error: 'Schůzky teď nejde zakládat, databáze čeká na aktualizaci. Zkuste to prosím za chvíli.' }
  }
  // Jméno hosta z kontaktu v Hovorech, který k události patří.
  const [lead] = await adminDb<{ name: string | null }>`
    SELECT coalesce(nullif(btrim(l.contact_name), ''), nullif(btrim(l.company_name), '')) AS name
      FROM client_leads l
     WHERE l.calendar_event_id = ${eventId} OR l.id = (SELECT lead_id FROM calendar_events WHERE id = ${eventId})
     LIMIT 1
  `
  const result: ConvertMeetingResult = await convertToMeeting(eventId, {
    guests: [{ name: lead?.name ?? null, email: draft.email, phone: draft.phone?.trim() || null }],
    reminders: draft.reminders,
    sendInvites: true,
    invite: { subject: draft.subject, intro: draft.intro, demoUrl: draft.demoUrl || null },
  })
  if (!result.ok) return result
  revalidate()
  return { ok: true, eventId: result.eventId, meetUrl: result.meetUrl }
}

/** U existující schůzky: kam posílat připomínky a jestli vůbec. */
export async function saveMeetingSettings(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAuth()
  const parsed = z
    .object({
      eventId: z.string().regex(UUID),
      email: z.string().trim().max(254).email('Zadejte prosím e-mail klienta.').nullable(),
      phone: z.string().trim().max(40).nullable(),
      reminders: z.boolean(),
    })
    .safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const phone = smsPhone(parsed.data.phone)
  if (!phone.ok) return phone
  await applyMeetingSettings(parsed.data.eventId, {
    phone: phone.phone,
    remindersOn: parsed.data.reminders,
    email: parsed.data.email,
  })
  await planReminders(parsed.data.eventId)
  revalidate()
  return { ok: true }
}

/** „Zpět" u schůzky z kalendáře, dokud pozvánka neodešla. */
export async function undoCalendarMeeting(
  eventId: string,
  mode: 'delete' | 'revert',
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAuth()
  if (!UUID.test(eventId) || (mode !== 'delete' && mode !== 'revert')) return { ok: false, error: 'Schůzka nenalezena.' }
  const result = await undoServiceMeeting(eventId, mode)
  revalidate()
  return result
}

/** Stav připomínek pro detail události v kalendáři. */
export async function getMeetingStatus(eventId: string): Promise<MeetingStatus | null> {
  await requireAuth()
  if (!UUID.test(eventId)) return null
  return loadMeetingStatus(eventId)
}

// ─── Jeden formulář schůzky všude (R-177, SC02) ──────────────────────────────

const uuid = z.string().regex(UUID, 'Kontakt nenalezen.')

const guestSchema = z.union([
  z.object({ contactId: uuid }).strict(),
  z
    .object({
      name: z.string().trim().max(120, 'Jméno může mít nejvýš 120 znaků.').nullable(),
      email: z.string().trim().max(254).email('E-mail hosta nejde přečíst. Zkontrolujte ho prosím.').nullable(),
      phone: z.string().trim().max(40).nullable(),
    })
    .strict(),
])

const contextSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('kalendar') }),
  z.object({ kind: z.literal('schuzky') }),
  z.object({ kind: z.literal('kontakt'), contactId: uuid }),
  z.object({ kind: z.literal('hovory'), leadId: uuid }),
  z.object({ kind: z.literal('asistent'), outreachId: uuid }),
  z.object({ kind: z.literal('email'), target: z.object({ kind: z.enum(['lead', 'contact', 'outreach']), id: uuid }) }),
  z.object({ kind: z.literal('poptavka'), projectId: uuid }),
  z.object({
    kind: z.literal('cold'),
    leadId: uuid,
    callerId: uuid.nullable(),
    callNote: z.string().trim().max(2000, 'Poznámka k hovoru je moc dlouhá.').nullable(),
    durationS: z.number().int().min(0).max(86_400).nullable(),
  }),
  z.object({
    kind: z.literal('warm'),
    leadId: uuid,
    callerId: uuid.nullable(),
    callNote: z.string().trim().max(2000, 'Poznámka k hovoru je moc dlouhá.').nullable(),
    durationS: z.number().int().min(0).max(86_400).nullable(),
  }),
])

const meetingFormSchema = z.object({
  context: contextSchema,
  title: z.string().trim().min(1, 'Název je povinný.').max(120, 'Název může mít nejvýš 120 znaků.'),
  // Pražský čas z formuláře; okamžik z něj spočítá server.
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Vyberte prosím den schůzky.'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Vyberte prosím čas schůzky.'),
  minutes: z.number().int().min(15, 'Schůzka může trvat 15 minut až 12 hodin.').max(720, 'Schůzka může trvat 15 minut až 12 hodin.'),
  note: z.string().trim().max(500, 'Poznámka může mít nejvýš 500 znaků.').nullable(),
  guests: z.array(guestSchema).min(1, 'Přidejte aspoň jeden kontakt.').max(10, 'Ke schůzce jde přidat nejvýš 10 kontaktů.'),
  projectId: uuid.nullable(),
  clientVisible: z.boolean(),
  sendInvites: z.boolean(),
  subject: z
    .string()
    .trim()
    .max(200)
    .refine((v) => !/[\r\n]/.test(v), 'Předmět musí být na jednom řádku.'),
  intro: z.string().trim().max(4000, 'Text pozvánky je moc dlouhý.'),
  demoUrl: httpsUrl.nullable(),
  reminders: z.boolean(),
})

export type MeetingFormActionResult = MeetingFormResult

/**
 * „Domluvit schůzku" z jakéhokoli místa adminu: jeden formulář, jedna služba.
 * Pozvánka odejde každému hostovi za 15 s (do té doby „Zpět").
 */
export async function domluvitSchuzku(raw: unknown): Promise<MeetingFormActionResult> {
  await requireAuth()
  const parsed = meetingFormSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const v = parsed.data
  if (v.sendInvites && (!v.subject || !v.intro)) return { ok: false, error: 'Doplňte prosím předmět a text pozvánky.' }
  if (!(await guestsAvailable())) {
    return { ok: false, error: 'Schůzky teď nejde zakládat, databáze čeká na aktualizaci. Zkuste to prosím za chvíli.' }
  }

  const [y, m, d] = v.date.split('-').map(Number)
  const [h, min] = v.time.split(':').map(Number)
  const result = await scheduleFromContext({
    context: v.context,
    title: v.title,
    startsAt: pragueWallClockToISO(y, m, d, h, min),
    durationMin: v.minutes,
    note: v.note || null,
    guests: v.guests,
    projectId: v.projectId,
    sendInvites: v.sendInvites,
    invite: v.sendInvites ? { subject: v.subject, intro: v.intro, demoUrl: v.demoUrl || null } : null,
    reminders: v.reminders,
  })
  if (!result.ok) return result

  // Zakázka a „Vidí klient" (KP22): stejně jako u události z kalendáře.
  if (v.projectId) {
    const forClient = await setEventForClient({
      eventId: result.eventId,
      projectId: v.projectId,
      visible: v.clientVisible,
      title: v.title,
      note: '',
    })
    if (!forClient.ok) result.warning = `Schůzka je v kalendáři, ale klientovi se neukázala: ${forClient.error}`
  }

  revalidate()
  revalidatePath('/dashboard/kontakty')
  revalidatePath(LEADS_INBOX_PATH)
  if (v.context.kind === 'cold') revalidatePath('/dashboard/cold-calling')
  if (v.context.kind === 'warm') revalidatePath('/dashboard/warm-calls')
  return result
}

// ─── Panel schůzky všude (R-177, SC03) ───────────────────────────────────────

export type MeetingPanelData = MeetingListItem & {
  /** Proběhla? Po schůzce se hosté nepřidávají a ukazuje se nahrávka. */
  past: boolean
  /** Odkaz „Potvrdit účast" podle id hosta, do zprávy přes WhatsApp (R-208). */
  attendanceUrls: Record<string, string>
  /** WhatsApp Business API nastavené: zprávu jde odeslat z adminu (R-209). */
  whatsappApi: boolean
  /** Poslední zpráva přes WhatsApp API podle id hosta. */
  whatsappSent: Record<string, WhatsappSent>
}

/** Panel schůzky: čas, Meet, hosté s účastí, zakázka, kontakt, nahrávky. `null` = není to schůzka. */
export async function getMeetingPanel(eventId: string): Promise<MeetingPanelData | null> {
  await requireAuth()
  if (!UUID.test(eventId)) return null
  const [meeting] = await listMeetings({ from: '1970-01-01T00:00:00Z', to: '9999-01-01T00:00:00Z', eventId })
  if (!meeting) return null
  const past = new Date(meeting.endsAt).getTime() <= Date.now()
  const attendanceUrls: Record<string, string> = {}
  const whatsappSent: Record<string, WhatsappSent> = {}
  if (!past && meeting.guests.some((g) => g.phone)) {
    const [rows] = await adminDb.batch([
      {
        text: `SELECT id::text AS id, attendance_token::text AS token FROM meeting_guests
                WHERE event_id = $1 AND removed_at IS NULL AND attendance_token IS NOT NULL`,
        params: [eventId],
      },
    ])
    for (const r of rows as { id: string; token: string }[]) attendanceUrls[r.id] = attendanceUrl(r.token)
    try {
      const [sent] = await adminDb.batch([
        {
          text: `SELECT DISTINCT ON (guest_id) guest_id::text AS guest_id, kind, status, error, created_at
                   FROM whatsapp_messages
                  WHERE event_id = $1 AND guest_id IS NOT NULL
                  ORDER BY guest_id, created_at DESC`,
          params: [eventId],
        },
      ])
      for (const r of sent as { guest_id: string; kind: WhatsappKind; status: string; error: string | null; created_at: string | Date }[]) {
        whatsappSent[r.guest_id] = {
          kind: r.kind,
          at: new Date(r.created_at).toISOString(),
          ok: r.status === 'sent',
          error: r.error,
        }
      }
    } catch (err) {
      // Bez migrace 191 se jen neukáže, co odešlo.
      const code = (err as { code?: string })?.code
      if (code !== '42P01' && code !== '42501') throw err
    }
  }
  return { ...meeting, past, attendanceUrls, whatsappApi: whatsappConfigured(), whatsappSent }
}

/** Podklady pro sekci v panelu schůzky (R-191, RP02); načtou se až po rozbalení. */
export async function getMeetingPrep(
  eventId: string,
): Promise<{ prep: MeetingPrep; questions: PrepQuestion[]; nowIso: string } | null> {
  await requireAuth()
  if (!UUID.test(eventId)) return null
  const prep = await loadMeetingPrep(eventId)
  if (!prep) return null
  const now = new Date()
  return { prep, questions: prepQuestions(prep, now), nowIso: now.toISOString() }
}

function revalidateMeetings() {
  revalidate()
  revalidatePath('/dashboard/schuzky')
  revalidatePath('/dashboard/kontakty')
}

const panelGuestSchema = z.object({
  eventId: z.string().regex(UUID, 'Schůzka nenalezena.'),
  guest: z.union([
    z.object({ contactId: z.string().regex(UUID, 'Kontakt nenalezen.') }).strict(),
    z
      .object({
        name: z.string().trim().max(120, 'Jméno může mít nejvýš 120 znaků.').nullable(),
        email: z.string().trim().max(254).email('E-mail hosta nejde přečíst. Zkontrolujte ho prosím.').nullable(),
        phone: z.string().trim().max(40).nullable(),
      })
      .strict(),
  ]),
})

/**
 * „Přidat kontakt" ke schůzce: pozvánka odejde jen jemu za 15 s, do té doby
 * „Zpět" (`undoAddMeetingGuest`). Ostatním hostům se nic neposílá.
 */
export async function addMeetingGuest(raw: unknown): Promise<{ ok: true; guestId: string; inviteQueued: boolean } | { ok: false; error: string }> {
  await requireAuth()
  const parsed = panelGuestSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  if (!(await guestsAvailable())) return { ok: false, error: 'Databáze čeká na aktualizaci. Zkuste to prosím za chvíli.' }
  const result = await addGuest(parsed.data.eventId, parsed.data.guest, { sendInvite: true })
  if (result.ok) revalidateMeetings()
  return result
}

/** „Zpět" po přidání hosta: dokud pozvánka neodešla, host zmizí a nic nedostane. */
export async function undoAddMeetingGuest(guestId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAuth()
  if (!UUID.test(guestId)) return { ok: false, error: 'Host nenalezen.' }
  const result = await removeGuest(guestId, { notify: false })
  if (!result.ok) return result
  revalidateMeetings()
  return result.mode === 'deleted' ? { ok: true } : { ok: false, error: 'Pozvánka už odešla, host zůstal odebraný bez zprávy.' }
}

/**
 * Odebere hosta. Kdo pozvánku dostal, zůstane v historii a na přání mu po 15 s
 * odejde zpráva o zrušení; „Zpět" (`restoreMeetingGuest`) ho vrátí.
 */
export async function removeMeetingGuest(
  guestId: string,
  notify: boolean,
): Promise<{ ok: true; mode: 'deleted' | 'removed'; noticeQueued: boolean } | { ok: false; error: string }> {
  await requireAuth()
  if (!UUID.test(guestId)) return { ok: false, error: 'Host nenalezen.' }
  const result = await removeGuest(guestId, { notify: notify === true })
  if (result.ok) revalidateMeetings()
  return result
}

export async function restoreMeetingGuest(guestId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAuth()
  if (!UUID.test(guestId)) return { ok: false, error: 'Host nenalezen.' }
  const result = await restoreGuest(guestId)
  if (result.ok) revalidateMeetings()
  return result
}

/** „Poslat znovu" jednomu hostovi. */
export async function resendGuestInviteAction(guestId: string): Promise<{ ok: boolean; error?: string }> {
  await requireAuth()
  if (!UUID.test(guestId)) return { ok: false, error: 'Host nenalezen.' }
  const status = await resendInvite(guestId)
  revalidateMeetings()
  if (status === 'sent') return { ok: true }
  return { ok: false, error: status === 'skipped' ? 'Host nemá e-mail, nebo schůzka nemá text pozvánky.' : 'E-mail se nepodařilo odeslat.' }
}

/** Nahrávka Voice ke schůzce (`eventId = null` odpojí). Cizí id neprojde. */
export async function assignRecordingToMeeting(
  voiceId: string,
  eventId: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAuth()
  if (!UUID.test(voiceId) || (eventId !== null && !UUID.test(eventId))) return { ok: false, error: 'Nahrávka nebo schůzka nenalezena.' }
  const result = await assignRecording(voiceId, eventId)
  if (result === 'ok') {
    revalidatePath('/dashboard/schuzky')
    return { ok: true }
  }
  return {
    ok: false,
    error:
      result === 'no-meeting'
        ? 'Tahle schůzka nenalezena.'
        : result === 'unavailable'
          ? 'Databáze čeká na aktualizaci. Zkuste to prosím za chvíli.'
          : 'Nahrávka nenalezena.',
  }
}

const linksSchema = z
  .array(z.object({ voiceId: z.string().uuid(), eventId: z.string().uuid(), previousContactId: z.string().uuid().nullable() }).strict())
  .max(500)

/**
 * Nahrávky bez schůzky přiřadí ke schůzkám z kalendáře podle času (R-196).
 * Nové nahrávky se přiřazují samy po konci schůzky; tohle je pro starší.
 */
export async function linkRecordingsByCalendar(): Promise<{ ok: true; links: RecordingLink[] } | { ok: false; error: string }> {
  await requireAuth()
  try {
    const links = await linkRecordingsToCalendar()
    if (links.length) revalidatePath('/dashboard/schuzky')
    return { ok: true, links }
  } catch (err) {
    console.error('[Schůzky] Přiřazení nahrávek selhalo.', err instanceof Error ? err.name : 'unknown')
    return { ok: false, error: 'Nahrávky se nepodařilo přiřadit. Zkuste to prosím znovu.' }
  }
}

/** Zpět po `linkRecordingsByCalendar`. */
export async function undoLinkRecordings(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAuth()
  const parsed = linksSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Vrátit to nejde.' }
  try {
    await unlinkRecordings(parsed.data)
  } catch (err) {
    console.error('[Schůzky] Vrácení přiřazení nahrávek selhalo.', err instanceof Error ? err.name : 'unknown')
    return { ok: false, error: 'Vrátit to nejde. Zkuste to prosím znovu.' }
  }
  revalidatePath('/dashboard/schuzky')
  return { ok: true }
}

/** Schůzky, ke kterým nahrávka nejspíš patří (do tří hodin od začátku). */
export async function recordingSuggestions(voiceId: string): Promise<RecordingMeeting[]> {
  await requireAuth()
  if (!UUID.test(voiceId)) return []
  return recordingMeetingSuggestions(voiceId)
}
