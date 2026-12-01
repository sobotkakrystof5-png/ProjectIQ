import 'server-only'
import { ensureContact } from '@/lib/admin/contacts'
import { linkOutreachContact } from '@/lib/admin/contact-sync'
import { loadOutreachSource, takeoverNote } from '@/lib/admin/outreach'
import { loadMailTarget, type MailTargetRef } from '@/lib/admin/lead-mail-target'
import { finishWebLeadMeeting, webLeadForMeeting } from '@/lib/admin/web-lead-handoff'
import { normalizeEmail, normalizePhone } from '@/lib/contacts/normalize'
import type { GuestRef } from './guests'
import {
  convertToMeeting,
  createMeeting,
  type CreateMeetingInput,
  type MeetingDeps,
  type MeetingInvite,
  type MeetingSource,
} from './service'

/**
 * Jeden formulář schůzky, šest vstupů (R-177, SC02). Kalendář, Schůzky,
 * Hovory, Kontakt, AI asistent, okno Poslat e-mail a Poptávky posílají totéž
 * a liší se jen tím, odkud schůzka vzniká (`source`) a ke kterému kontaktu
 * v Hovorech patří. Google Meet, hosté, pozvánky a připomínky dělá služba.
 */

export type MeetingContext =
  | { kind: 'kalendar' }
  | { kind: 'schuzky' }
  | { kind: 'kontakt'; contactId: string }
  | { kind: 'hovory'; leadId: string }
  | { kind: 'asistent'; outreachId: string }
  | { kind: 'email'; target: MailTargetRef }
  | { kind: 'poptavka'; projectId: string }

export type MeetingFormInput = {
  context: MeetingContext
  title: string
  startsAt: string
  durationMin: number
  note: string | null
  guests: GuestRef[]
  projectId: string | null
  sendInvites: boolean
  invite: MeetingInvite | null
  reminders: boolean
}

export type MeetingFormResult =
  | {
      ok: true
      eventId: string
      meetUrl: string
      invitesQueued: number
      /** Co udělá „Zpět": `delete` smaže schůzku, `revert` nechá událost bez Meetu (poptávka, R-176). */
      undo: 'delete' | 'revert'
      /** Schůzka vznikla, ale něco kolem ní ne (poptávka zůstala v Poptávkách). */
      warning: string | null
    }
  | { ok: false; error: string }

const GONE = 'Poptávka už mezi poptávkami není. Obnovte prosím stránku.'

export async function scheduleFromContext(input: MeetingFormInput, deps: MeetingDeps = {}): Promise<MeetingFormResult> {
  const base = {
    title: input.title,
    startsAt: input.startsAt,
    durationMin: input.durationMin,
    note: input.note,
    guests: input.guests,
    projectId: input.projectId,
    reminders: input.reminders,
    sendInvites: input.sendInvites,
    invite: input.invite,
  }
  const ctx = input.context

  switch (ctx.kind) {
    case 'kalendar':
    case 'schuzky':
    case 'kontakt':
      return created(await createMeeting({ ...base, source: ctx.kind }, deps))
    case 'hovory':
      return created(await createMeeting({ ...base, source: 'hovory', leadId: ctx.leadId }, deps))
    case 'asistent':
      return outreachMeeting(ctx.outreachId, 'asistent', base, deps)
    case 'email': {
      const target = await loadMailTarget(ctx.target)
      if (!target) return { ok: false, error: 'Kontakt nenalezen.' }
      if (target.kind === 'outreach') return outreachMeeting(target.id, 'email', base, deps)
      return created(await createMeeting({ ...base, source: 'email', leadId: target.leadId }, deps))
    }
    case 'poptavka':
      return webLeadMeeting(ctx.projectId, base, deps)
  }
}

type Base = Omit<CreateMeetingInput, 'source'>

function created(
  r: Awaited<ReturnType<typeof createMeeting>>,
  undo: 'delete' | 'revert' = 'delete',
  warning: string | null = null,
): MeetingFormResult {
  if (!r.ok) return r
  return { ok: true, eventId: r.eventId, meetUrl: r.meetUrl, invitesQueued: r.invitesQueued, undo, warning }
}

/**
 * Firma od AI asistenta (R-112): kontakt v Kontaktech (založí se), kontakt
 * v Hovorech, který k firmě patří, a firma se tím převezme. „Zpět" kontakt
 * v Hovorech nechá s „Domluvit schůzku", jako dřív.
 */
async function outreachMeeting(outreachId: string, source: MeetingSource, base: Base, deps: MeetingDeps): Promise<MeetingFormResult> {
  const firm = await loadOutreachSource(outreachId)
  if (!firm) return { ok: false, error: 'Firma nenalezena.' }
  if (!firm.contact_id) {
    const contactId = await ensureContact({
      name: firm.contact_name ?? firm.company_name,
      company: firm.company_name,
      email: firm.email,
      phone: firm.phone,
      source: 'growth-os',
    })
    if (contactId) await linkOutreachContact(outreachId, contactId)
  }
  return created(
    await createMeeting(
      {
        ...base,
        source,
        leadId: firm.client_lead_id,
        outreachLeadId: outreachId,
        keepLeadOnUndo: true,
        leadNote: takeoverNote(firm) || null,
      },
      deps,
    ),
  )
}

/**
 * Poptávka z webu (R-176): host z poptávky je její kontakt (údaje z veřejného
 * formuláře se do kontaktu nepropíšou). Termín z objednávky se upraví na
 * schůzku, jinak vznikne nová. Pak text poptávky do Hovorů a poptávka pryč.
 * „Zpět" nechá událost i řádek v Hovorech, aby se text poptávky neztratil.
 */
async function webLeadMeeting(projectId: string, base: Base, deps: MeetingDeps): Promise<MeetingFormResult> {
  const lead = await webLeadForMeeting(projectId)
  if (!lead) return { ok: false, error: GONE }

  const email = normalizeEmail(lead.email)
  const phone = normalizePhone(lead.phone)
  const guests: GuestRef[] = base.guests.map((g) => {
    if ('contactId' in g || !lead.contactId) return g
    const same =
      (email !== null && normalizeEmail(g.email ?? null) === email) || (phone !== null && normalizePhone(g.phone ?? null) === phone)
    return same ? { contactId: lead.contactId } : g
  })

  let eventId: string
  let result: MeetingFormResult
  if (lead.eventId) {
    const r = await convertToMeeting(
      lead.eventId,
      {
        guests,
        reminders: base.reminders,
        sendInvites: base.sendInvites,
        invite: base.invite,
        source: 'poptavka',
        override: { title: base.title, note: base.note ?? null, startsAt: base.startsAt, durationMin: base.durationMin },
      },
      deps,
    )
    if (!r.ok) return r
    eventId = r.eventId
    result = { ok: true, eventId, meetUrl: r.meetUrl, invitesQueued: r.invitesQueued, undo: 'revert', warning: null }
  } else {
    const r = await createMeeting({ ...base, guests, source: 'poptavka' }, deps)
    if (!r.ok) return r
    eventId = r.eventId
    result = created(r, 'revert')
  }

  const finished = await finishWebLeadMeeting(projectId, eventId).catch((err: unknown) => {
    console.error('[poptávky] dokončení schůzky z poptávky selhalo:', (err as Error).message.slice(0, 120))
    return { ok: false as const, error: 'Smažte ji prosím ručně, ať není dvakrát.' }
  })
  if (!finished.ok && result.ok) result.warning = `Schůzka je v kalendáři, poptávka ale zůstala v Poptávkách. ${finished.error}`
  return result
}
