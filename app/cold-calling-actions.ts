'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { lookupIco } from '@/lib/ares'
import {
  cityFromAddress,
  giveUpColdLead,
  recordColdCall,
  saveColdLead,
  undoColdCall,
  undoGiveUpColdLead,
  updateColdCallNote,
  type ColdResult,
  type GiveUpOk,
  type RecordColdCallOk,
} from '@/lib/admin/cold/calls'
import { COLD_MANUAL_TO, COLD_MEETING_OUTCOMES, COLD_OUTCOMES, COLD_STATUSES } from '@/lib/admin/cold/model'
import {
  createColdLead,
  deleteColdLead,
  restoreColdLeadStatus,
  setColdLeadStatus,
  undoCreateColdLead,
  type ColdStatusSnapshot,
} from '@/lib/admin/cold/manual'
import { setColdDailyGoal } from '@/lib/admin/cold/goal'
import { COLD_GOAL_MAX, COLD_GOAL_MIN } from '@/lib/admin/cold/progress'
import { coldLeadIdFor, restoreColdMeetingOutcome, setColdMeetingOutcome, type ColdMeetingOutcomeResult } from '@/lib/admin/cold/handoff'

// Cold calling (R-179, CC02, CC03): hovor, Zpět, Vzdát, doplnění údajů, ARES a Proběhla?.
// Schůzku z volacího režimu zakládá `domluvitSchuzku` (kontext `cold`).
// Logika a SQL jsou v lib/admin/cold/calls.ts; tady je jen přihlášení a Zod.

const PATH = '/dashboard/cold-calling'
const UUID = z.string().uuid('Firma nenalezena.')

function revalidate() {
  revalidatePath(PATH)
  // Warm a jeho Zpět mění Hovory a Kontakty (CC03).
  revalidatePath('/dashboard/calls')
  revalidatePath('/dashboard/kontakty')
}

const MAX_CALLBACK_DAYS = 366

const recordSchema = z.object({
  leadId: UUID,
  outcome: z.enum(COLD_OUTCOMES),
  note: z.string().max(2000, 'Poznámka je moc dlouhá (nejvýš 2 000 znaků).').nullable().optional(),
  callbackAt: z.string().datetime({ offset: true }).nullable().optional(),
  callerId: z.string().uuid().nullable().optional(),
  durationS: z.number().int().min(0).max(86_400).nullable().optional(),
})

export async function recordColdCallAction(raw: unknown): Promise<ColdResult<RecordColdCallOk>> {
  await requireAuth()
  const parsed = recordSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const d = parsed.data
  const now = new Date()
  let callbackAt: Date | null = null
  if (d.outcome === 'callback') {
    if (!d.callbackAt) return { ok: false, error: 'Vyberte prosím, kdy zavolat znovu.' }
    callbackAt = new Date(d.callbackAt)
    // Pár minut do minulosti je v pořádku (vybráno „teď"), dál ne.
    if (callbackAt.getTime() < now.getTime() - 5 * 60_000) return { ok: false, error: 'Termín dalšího hovoru je v minulosti.' }
    if (callbackAt.getTime() > now.getTime() + MAX_CALLBACK_DAYS * 86_400_000) return { ok: false, error: 'Termín je moc daleko, nejvýš za rok.' }
  }
  const res = await recordColdCall({
    leadId: d.leadId,
    outcome: d.outcome,
    note: d.note ?? null,
    callbackAt,
    callerId: d.callerId ?? null,
    durationS: d.durationS ?? null,
    now,
  })
  if (res.ok) revalidate()
  return res
}

export async function undoColdCallAction(callId: unknown): Promise<ColdResult<{ leadId: string }>> {
  await requireAuth()
  const parsed = UUID.safeParse(callId)
  if (!parsed.success) return { ok: false, error: 'Hovor nenalezen.' }
  const res = await undoColdCall(parsed.data)
  if (res.ok) revalidate()
  return res
}

const callNoteSchema = z.object({
  callId: z.string().uuid('Hovor nenalezen.'),
  note: z.string().max(2000, 'Poznámka je moc dlouhá (nejvýš 2 000 znaků).').nullable(),
})

/** Poznámka k minulému hovoru (Historie i panel firmy). */
export async function updateColdCallNoteAction(raw: unknown): Promise<ColdResult<{ note: string | null }>> {
  await requireAuth()
  const parsed = callNoteSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const res = await updateColdCallNote(parsed.data.callId, parsed.data.note)
  if (res.ok) revalidatePath(PATH)
  return res
}

export async function giveUpColdLeadAction(leadId: unknown): Promise<ColdResult<GiveUpOk>> {
  await requireAuth()
  const parsed = UUID.safeParse(leadId)
  if (!parsed.success) return { ok: false, error: 'Firma nenalezena.' }
  const res = await giveUpColdLead(parsed.data)
  if (res.ok) revalidate()
  return res
}

const undoGiveUpSchema = z.object({
  leadId: UUID,
  status: z.enum(COLD_STATUSES),
  nextCallAt: z.string().datetime({ offset: true }).nullable(),
})

export async function undoGiveUpColdLeadAction(raw: unknown): Promise<ColdResult> {
  await requireAuth()
  const parsed = undoGiveUpSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Neplatné údaje.' }
  const d = parsed.data
  const res = await undoGiveUpColdLead(d.leadId, d.status, d.nextCallAt ? new Date(d.nextCallAt) : null)
  if (res.ok) revalidate()
  return res
}

const text = (max: number, msg: string) => z.string().max(max, msg).nullable().optional()

const fieldsSchema = z.object({
  company: z.string().trim().min(1, 'Napište prosím název firmy.').max(200, 'Název firmy je moc dlouhý.'),
  contactName: text(120, 'Jméno je moc dlouhé.'),
  phone: z.string().trim().min(1, 'Telefon je povinný.').max(40, 'Telefon je moc dlouhý.'),
  email: text(254, 'E-mail je moc dlouhý.'),
  website: text(300, 'Adresa webu je moc dlouhá.'),
  ico: text(20, 'IČO má 8 číslic.'),
  city: text(120, 'Město je moc dlouhé.'),
  industry: text(80, 'Obor je moc dlouhý.'),
  note: text(2000, 'Poznámka je moc dlouhá (nejvýš 2 000 znaků).'),
})

const saveSchema = fieldsSchema.extend({ id: UUID })

export async function saveColdLeadAction(raw: unknown): Promise<ColdResult> {
  await requireAuth()
  const parsed = saveSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const { id, ...f } = parsed.data
  const res = await saveColdLead(id, fieldsOf(f))
  if (res.ok) revalidate()
  return res
}

// ─── Ruční přidání a ruční stav ───────────────────────────────────────────────

const fieldsOf = (f: z.infer<typeof fieldsSchema>) => ({
  company: f.company,
  contactName: f.contactName ?? null,
  phone: f.phone,
  email: f.email ?? null,
  website: f.website ?? null,
  ico: f.ico ?? null,
  city: f.city ?? null,
  industry: f.industry ?? null,
  note: f.note ?? null,
})

export async function createColdLeadAction(raw: unknown): Promise<ColdResult<{ id: string; company: string }>> {
  await requireAuth()
  const parsed = fieldsSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const res = await createColdLead(fieldsOf(parsed.data))
  if (res.ok) revalidatePath(PATH)
  return res
}

export async function undoCreateColdLeadAction(id: unknown): Promise<ColdResult> {
  await requireAuth()
  const parsed = UUID.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Firma nenalezena.' }
  const res = await undoCreateColdLead(parsed.data)
  if (res.ok) revalidatePath(PATH)
  return res
}

/** Smazání firmy natrvalo (R-186). Bez Zpět, proto s potvrzením v panelu. */
export async function deleteColdLeadAction(id: unknown): Promise<ColdResult<{ company: string }>> {
  await requireAuth()
  const parsed = UUID.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Firma nenalezena.' }
  const res = await deleteColdLead(parsed.data)
  if (res.ok) revalidatePath(PATH)
  return res
}

const setStatusSchema = z.object({
  leadId: UUID,
  status: z.enum(COLD_MANUAL_TO),
  nextCallAt: z.string().datetime({ offset: true }).nullable().optional(),
})

export async function setColdLeadStatusAction(raw: unknown): Promise<ColdResult<{ previous: ColdStatusSnapshot }>> {
  await requireAuth()
  const parsed = setStatusSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const d = parsed.data
  let at: Date | null = null
  if (d.status === 'callback') {
    if (!d.nextCallAt) return { ok: false, error: 'Vyberte prosím, kdy zavolat znovu.' }
    at = new Date(d.nextCallAt)
    const now = Date.now()
    if (at.getTime() < now - 5 * 60_000) return { ok: false, error: 'Termín dalšího hovoru je v minulosti.' }
    if (at.getTime() > now + MAX_CALLBACK_DAYS * 86_400_000) return { ok: false, error: 'Termín je moc daleko, nejvýš za rok.' }
  }
  const res = await setColdLeadStatus(d.leadId, d.status, at)
  if (res.ok) revalidatePath(PATH)
  return res
}

const restoreStatusSchema = z.object({
  leadId: UUID,
  current: z.enum(COLD_MANUAL_TO),
  previous: z.object({ status: z.enum(COLD_STATUSES), nextCallAt: z.string().datetime({ offset: true }).nullable() }),
})

export async function restoreColdLeadStatusAction(raw: unknown): Promise<ColdResult> {
  await requireAuth()
  const parsed = restoreStatusSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Neplatné údaje.' }
  const d = parsed.data
  const res = await restoreColdLeadStatus(d.leadId, d.current, d.previous)
  if (res.ok) revalidatePath(PATH)
  return res
}

export type ColdAresResult = ColdResult<{ name: string; city: string | null }>

/** Název a město z ARES podle IČO; nic se neukládá, formulář si to doplní sám. */
export async function lookupColdLeadAresAction(rawIco: unknown): Promise<ColdAresResult> {
  await requireAuth()
  const parsed = z.string().max(20).safeParse(rawIco)
  if (!parsed.success) return { ok: false, error: 'IČO má 8 číslic.' }
  const res = await lookupIco(parsed.data)
  switch (res.status) {
    case 'ok':
      return { ok: true, name: res.subject.name, city: cityFromAddress(res.subject.address) }
    case 'invalid':
      return { ok: false, error: 'Tohle IČO nesedí. Zkontrolujte prosím číslice.' }
    case 'not_found':
      return { ok: false, error: 'V rejstříku firma s tímhle IČO není.' }
    case 'unavailable':
      return { ok: false, error: 'Rejstřík teď neodpovídá. Údaje napište ručně, nebo to zkuste za chvíli.' }
  }
}

// ─── Proběhla? (CC03) ────────────────────────────────────────────────────────

const meetingOutcomeSchema = z.object({ leadId: UUID, outcome: z.enum(COLD_MEETING_OUTCOMES) })

export async function setColdMeetingOutcomeAction(raw: unknown): Promise<ColdMeetingOutcomeResult> {
  await requireAuth()
  const parsed = meetingOutcomeSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const res = await setColdMeetingOutcome(parsed.data.leadId, parsed.data.outcome)
  if (res.ok) revalidatePath(PATH)
  return res
}

const restoreOutcomeSchema = z.object({
  leadId: UUID,
  previous: z.object({
    outcome: z.enum(COLD_MEETING_OUTCOMES).nullable(),
    at: z.string().datetime({ offset: true }).nullable(),
  }),
})

export async function restoreColdMeetingOutcomeAction(raw: unknown): Promise<ColdResult> {
  await requireAuth()
  const parsed = restoreOutcomeSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const done = await restoreColdMeetingOutcome(parsed.data.leadId, parsed.data.previous)
  revalidatePath(PATH)
  return done ? { ok: true } : { ok: false, error: 'Firma nenalezena.' }
}

// ─── Odkaz z Kontaktů a Hovorů (CC03) ───────────────────────────────────────

const historySchema = z.object({ contactId: z.string().uuid().nullable(), clientLeadId: z.string().uuid().nullable() })

/** Id firmy z cold callingu ke kontaktu nebo ke kontaktu v Hovorech; `null` = žádná. */
export async function coldHistoryLinkAction(raw: unknown): Promise<string | null> {
  await requireAuth()
  const parsed = historySchema.safeParse(raw)
  if (!parsed.success) return null
  const { contactId, clientLeadId } = parsed.data
  if (clientLeadId) return coldLeadIdFor({ clientLeadId })
  if (contactId) return coldLeadIdFor({ contactId })
  return null
}

const goalSchema = z.object({
  callerId: z.string().uuid('Volající nenalezen.'),
  goal: z
    .number({ error: 'Napište počet hovorů číslem.' })
    .int('Napište celý počet hovorů.')
    .min(COLD_GOAL_MIN, `Cíl je aspoň ${COLD_GOAL_MIN} hovor.`)
    .max(COLD_GOAL_MAX, `Cíl je nejvýš ${COLD_GOAL_MAX} hovorů denně.`),
})

/** Denní cíl hovorů (R-184). Vrací předchozí hodnotu pro Zpět. */
export async function setColdDailyGoalAction(raw: unknown): Promise<ColdResult<{ previous: number }>> {
  await requireAuth()
  const parsed = goalSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const res = await setColdDailyGoal(parsed.data.callerId, parsed.data.goal)
  if (res.ok) revalidatePath(PATH)
  return res
}
