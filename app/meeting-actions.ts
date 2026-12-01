'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import {
  INVITE_DELAY_MS,
  addGuest,
  applyMeetingSettings,
  assignRecording,
  listMeetings,
  recordingMeetingSuggestions,
  removeGuest,
  resendInvite,
  restoreGuest,
  convertEventToMeeting,
  convertToMeeting,
  createMeeting,
  guestsAvailable,
  hasGuests,
  resendEventInvites,
  undoMeeting as undoServiceMeeting,
  undoOutreachMeeting,
  recordArrangedMeeting,
  retryInvite,
  scheduleCalendarMeeting,
  scheduleOutreachMeeting,
  sendDueInvite,
  undoMeetingSetup,
  type ArrangedResult,
  type MeetingSetupResult,
  type ConvertMeetingResult,
  type MeetingListItem,
  type RecordingMeeting,
  type ScheduleResult,
} from '@/lib/admin/meetings'
import { loadMeetingStatus, planReminders, remindersAvailable, TICK_STALE_MS, type MeetingStatus } from '@/lib/admin/meeting-reminders'
import { disconnectGoogle, googleStatus } from '@/lib/admin/google/oauth'
import { vizeonMailConfigured } from '@/lib/admin/vizeon-mail'
import { smsConfigured } from '@/lib/admin/sms'
import { adminDb } from '@/lib/admin/db'
import { normalizePhone } from '@/lib/contacts/normalize'
import { findPhoneByEmail, type FoundPhone } from '@/lib/admin/contact-phone'
import { pragueWallClockToISO } from '@/lib/prague-time'
import { scheduleFromContext, type MeetingFormResult } from '@/lib/admin/meetings/entry'
import { setEventForClient } from '@/app/calendar-client-actions'
import { LEADS_INBOX_PATH } from '@/lib/lead-origins'

/**
 * Schůzka s firmou od AI asistenta jedním klikem (R-112): Google Meet,
 * událost v kalendáři a e-mail klientovi z krystof@vizeon.cz. E-mail čeká
 * 15 s na „Zpět" (stejně jako dotazník, R-097) a pak odejde přes `after()`.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const scheduleSchema = z.object({
  outreachId: z.string().regex(UUID),
  // Pražský čas z formuláře; okamžik z něj spočítá server.
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Neplatné datum.'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Neplatný čas.'),
  minutes: z.number().int().min(15).max(180),
  sendInvite: z.boolean(),
  inviteTo: z.string().trim().max(254).email('Neplatný e-mail klienta.').nullable(),
  subject: z
    .string()
    .trim()
    .min(1, 'Předmět je povinný.')
    .max(200)
    .refine((s) => !/[\r\n]/.test(s), 'Předmět musí být na jednom řádku.'),
  intro: z.string().trim().min(1, 'Text e-mailu je povinný.').max(4000),
  reminders: z.boolean().default(true),
})

function revalidate() {
  revalidatePath('/dashboard/calls')
  revalidatePath('/dashboard/ai-asistent')
  revalidatePath('/dashboard/calendar')
  revalidatePath('/dashboard')
}

export async function scheduleMeeting(raw: unknown): Promise<ScheduleResult> {
  await requireAuth()
  const parsed = scheduleSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }

  const { date, time, ...rest } = parsed.data
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  const result = await scheduleOutreachMeeting({ ...rest, startsAt: pragueWallClockToISO(y, m, d, h, min) })
  if (result.ok) {
    revalidate()
    if (result.inviteQueued) {
      const id = result.eventId
      after(async () => {
        await new Promise((r) => setTimeout(r, INVITE_DELAY_MS + 500))
        await sendDueInvite(id)
      })
    }
  }
  return result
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

function queueInvite(eventId: string) {
  after(async () => {
    await new Promise((r) => setTimeout(r, INVITE_DELAY_MS + 500))
    await sendDueInvite(eventId)
  })
}

const isoTime = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)), 'Neplatný čas.')

const calendarMeetingSchema = z.object({
  title: z.string().trim().min(1, 'Název je povinný.').max(120, 'Název může mít nejvýš 120 znaků.'),
  description: z.string().trim().max(500).nullable(),
  startsAt: isoTime,
  endsAt: isoTime,
  contactName: z.string().trim().max(120).nullable(),
  draft: draftSchema,
})

function draftOf(d: DraftParsed, phone: string | null) {
  return {
    email: d.email,
    phone,
    subject: d.subject,
    intro: d.intro,
    demoUrl: d.demoUrl || null,
    reminders: d.reminders,
  }
}

/**
 * Nová událost rovnou jako schůzka: Meet, pozvánka za 15 s, připomínky.
 * Od SC01 přes službu schůzek (R-177) s jedním hostem z formuláře; na databázi
 * bez migrace 162 po staru.
 */
export async function createCalendarMeeting(raw: unknown): Promise<MeetingSetupResult> {
  await requireAuth()
  const parsed = calendarMeetingSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const v = parsed.data
  const phone = smsPhone(v.draft.phone)
  if (!phone.ok) return phone
  const startsAt = new Date(v.startsAt).toISOString()
  const endsAt = new Date(v.endsAt).toISOString()

  if (await guestsAvailable()) {
    const result = await createMeeting({
      title: v.title,
      startsAt,
      durationMin: (Date.parse(endsAt) - Date.parse(startsAt)) / 60_000,
      note: v.description || null,
      guests: [{ name: v.contactName || null, email: v.draft.email, phone: v.draft.phone?.trim() || null }],
      source: 'kalendar',
      reminders: v.draft.reminders,
      sendInvites: true,
      invite: { subject: v.draft.subject, intro: v.draft.intro, demoUrl: v.draft.demoUrl || null },
    })
    if (!result.ok) return result
    revalidate()
    return { ok: true, eventId: result.eventId, meetUrl: result.meetUrl }
  }

  const result = await scheduleCalendarMeeting({
    ...draftOf(v.draft, phone.phone),
    title: v.title,
    description: v.description || null,
    startsAt,
    endsAt,
    contactName: v.contactName || null,
    phoneRaw: v.draft.phone?.trim() || null,
  })
  if (result.ok) {
    revalidate()
    queueInvite(result.eventId)
  }
  return result
}

/** Existující událost se stane schůzkou. */
export async function makeEventMeeting(raw: unknown): Promise<MeetingSetupResult> {
  await requireAuth()
  const parsed = z.object({ eventId: z.string().regex(UUID), draft: draftSchema }).safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const phone = smsPhone(parsed.data.draft.phone)
  if (!phone.ok) return phone
  const { eventId, draft } = parsed.data

  if (await guestsAvailable()) {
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

  const result = await convertEventToMeeting(eventId, draftOf(draft, phone.phone))
  if (result.ok) {
    revalidate()
    queueInvite(result.eventId)
  }
  return result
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
  const result = (await guestsAvailable()) ? await undoServiceMeeting(eventId, mode) : await undoMeetingSetup(eventId, mode)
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
  return result
}

// ─── Panel schůzky všude (R-177, SC03) ───────────────────────────────────────

export type MeetingPanelData = MeetingListItem & {
  /** Proběhla? Po schůzce se hosté nepřidávají a ukazuje se nahrávka. */
  past: boolean
}

/** Panel schůzky: čas, Meet, hosté s účastí, zakázka, kontakt, nahrávky. `null` = není to schůzka. */
export async function getMeetingPanel(eventId: string): Promise<MeetingPanelData | null> {
  await requireAuth()
  if (!UUID.test(eventId)) return null
  const [meeting] = await listMeetings({ from: '1970-01-01T00:00:00Z', to: '9999-01-01T00:00:00Z', eventId })
  if (!meeting) return null
  return { ...meeting, past: new Date(meeting.endsAt).getTime() <= Date.now() }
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

/** Schůzky, ke kterým nahrávka nejspíš patří (do tří hodin od začátku). */
export async function recordingSuggestions(voiceId: string): Promise<RecordingMeeting[]> {
  await requireAuth()
  if (!UUID.test(voiceId)) return []
  return recordingMeetingSuggestions(voiceId)
}
