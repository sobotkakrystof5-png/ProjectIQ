'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { COLD_MEETING_OUTCOMES } from '@/lib/admin/cold/model'
import { recordWarmCall, setWarmMeetingOutcome, undoWarmCall, type RecordWarmCallOk } from '@/lib/admin/warm/calls'
import {
  addAllFromHovory,
  addWarmFromHovory,
  addWarmPerson,
  createWarmList,
  deleteWarmList,
  removeWarmLead,
  renameWarmList,
  restoreWarmList,
  returnWarmLead,
  saveWarmPerson,
  setWarmLeadList,
  undoAddAll,
  undoAddWarm,
  undoRemoveWarmLead,
  warmListOptions,
  type DeletedWarmList,
  type EnrollOk,
} from '@/lib/admin/warm/manage'
import { WARM_BUTTONS, WARM_STATUSES, type WarmStatus } from '@/lib/admin/warm/model'
import { warmIdForClientLead } from '@/lib/admin/warm/people'
import type { WarmResult } from '@/lib/admin/warm/ready'
import { pragueToday } from '@/lib/ws/time'

// Warm Calls (R-219): tady je jen přihlášení, Zod a obnovení stránek. Logika a SQL jsou v lib/admin/warm/.

function revalidate() {
  revalidatePath('/dashboard/warm-calls')
  // Termín, stav a poznámka žijí v Hovorech a kalendář je kreslí.
  revalidatePath('/dashboard/calls')
  revalidatePath('/dashboard/calendar')
  revalidatePath('/dashboard')
}

const PERSON = z.string().uuid('Člověk nenalezen. Obnovte prosím stránku.')
const LIST = z.string().uuid('Seznam nenalezen. Obnovte prosím stránku.')
const listName = z.string().trim().min(1, 'Napište prosím název seznamu.').max(80, 'Název seznamu je moc dlouhý.')
const instant = z.string().datetime({ offset: true }).nullable().optional()
const text = (max: number, msg: string) => z.string().max(max, msg).nullable().optional()

async function run<S extends z.ZodType, T>(schema: S, raw: unknown, fn: (d: z.output<S>) => Promise<WarmResult<T>>): Promise<WarmResult<T>> {
  await requireAuth()
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const res = await fn(parsed.data)
  if (res.ok) revalidate()
  return res
}

/** Termín hovoru: nejvýš rok dopředu, pár minut do minulosti („teď") projde. */
function futureCall(raw: string | null | undefined): { ok: true; at: Date | null } | { ok: false; error: string } {
  if (!raw) return { ok: true, at: null }
  const at = new Date(raw)
  if (at.getTime() < Date.now() - 5 * 60_000) return { ok: false, error: 'Termín hovoru je v minulosti.' }
  if (at.getTime() > Date.now() + 366 * 86_400_000) return { ok: false, error: 'Termín je moc daleko, nejvýš za rok.' }
  return { ok: true, at }
}

const recordSchema = z.object({
  leadId: PERSON,
  // Schůzku zapisuje služba schůzek (`domluvitSchuzku`, kontext `warm`).
  outcome: z.enum(WARM_BUTTONS as [string, ...string[]]).refine((o) => o !== 'meeting', 'Schůzku domluvte prosím přes formulář schůzky.'),
  note: text(2000, 'Poznámka je moc dlouhá (nejvýš 2 000 znaků).'),
  callbackAt: instant,
  callerId: z.string().uuid().nullable().optional(),
  durationS: z.number().int().min(0).max(86_400).nullable().optional(),
})

export async function recordWarmCallAction(raw: unknown): Promise<WarmResult<RecordWarmCallOk>> {
  return run(recordSchema, raw, async (d) => {
    const when = futureCall(d.outcome === 'callback' ? d.callbackAt : null)
    if (!when.ok) return when
    const existingMeeting = d.outcome === 'meeting_existing'
    return recordWarmCall({
      leadId: d.leadId,
      outcome: existingMeeting ? 'meeting' : (d.outcome as Exclude<(typeof WARM_BUTTONS)[number], 'meeting_existing'>),
      existingMeeting,
      note: d.note ?? null,
      callbackAt: when.at,
      callerId: d.callerId ?? null,
      durationS: d.durationS ?? null,
    })
  })
}

export async function undoWarmCallAction(callId: unknown): Promise<WarmResult> {
  return run(z.string().uuid('Hovor nenalezen.'), callId, (id) => undoWarmCall(id))
}

export async function setWarmMeetingOutcomeAction(raw: unknown): Promise<WarmResult> {
  const res = await run(z.object({ leadId: PERSON, outcome: z.enum(COLD_MEETING_OUTCOMES).nullable() }), raw, (d) => setWarmMeetingOutcome(d.leadId, d.outcome))
  if (res.ok) revalidatePath('/dashboard/cold-calling')
  return res
}

// ── Seznamy ──────────────────────────────────────────────────────────────────

export async function createWarmListAction(name: unknown): Promise<WarmResult<{ id: string; name: string }>> {
  return run(listName, name, createWarmList)
}
export async function renameWarmListAction(raw: unknown): Promise<WarmResult> {
  return run(z.object({ id: LIST, name: listName }), raw, (d) => renameWarmList(d.id, d.name))
}
export async function deleteWarmListAction(id: unknown): Promise<WarmResult<{ deleted: DeletedWarmList }>> {
  return run(LIST, id, deleteWarmList)
}
export async function restoreWarmListAction(raw: unknown): Promise<WarmResult> {
  return run(z.object({ id: LIST, name: listName, leadIds: z.array(z.string().uuid()).max(5000) }), raw, restoreWarmList)
}
export async function setWarmLeadListAction(raw: unknown): Promise<WarmResult<{ previous: string | null }>> {
  return run(z.object({ leadId: PERSON, listId: LIST.nullable() }), raw, (d) => setWarmLeadList(d.leadId, d.listId))
}
/** Seznamy pro výběr u hovoru v cold callingu; `null` = sekce ještě nemá databázi. */
export async function warmListOptionsAction(): Promise<{ id: string; name: string }[] | null> {
  await requireAuth()
  return warmListOptions()
}

// ── Lidé ─────────────────────────────────────────────────────────────────────

const fields = {
  company: z.string().trim().min(1, 'Napište prosím jméno nebo firmu.').max(200, 'Název je moc dlouhý.'),
  contactName: text(120, 'Jméno je moc dlouhé.'),
  phone: z.string().trim().min(1, 'Telefon je povinný.').max(40, 'Telefon je moc dlouhý.'),
  email: text(254, 'E-mail je moc dlouhý.'),
}

const addSchema = z.object({
  ...fields,
  note: text(2000, 'Poznámka je moc dlouhá (nejvýš 2 000 znaků).'),
  listId: LIST.nullable().optional(),
  callAt: instant,
  talkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Den hovoru nejde přečíst.').refine((d) => !Number.isNaN(Date.parse(d)), 'Den hovoru nejde přečíst.').nullable().optional(),
})

export async function addWarmPersonAction(raw: unknown): Promise<WarmResult<EnrollOk>> {
  return run(addSchema, raw, async (d) => {
    const when = futureCall(d.callAt)
    if (!when.ok) return when
    if (d.talkedOn && d.talkedOn > pragueToday(new Date())) return { ok: false, error: 'Den, kdy jste spolu mluvili, je v budoucnu.' }
    return addWarmPerson({
      company: d.company,
      contactName: d.contactName ?? null,
      phone: d.phone,
      email: d.email ?? null,
      note: d.note ?? null,
      listId: d.listId ?? null,
      callAt: when.at,
      talkedOn: d.talkedOn ?? null,
    })
  })
}

export async function addWarmFromHovoryAction(raw: unknown): Promise<WarmResult<EnrollOk>> {
  return run(z.object({ clientLeadId: PERSON, listId: LIST.nullable().optional() }), raw, (d) => addWarmFromHovory(d.clientLeadId, d.listId ?? null))
}
export async function undoAddWarmAction(raw: unknown): Promise<WarmResult> {
  return run(z.object({ id: PERSON, createdClientLead: z.string().uuid().nullable() }), raw, (d) => undoAddWarm(d.id, d.createdClientLead))
}
export async function addAllFromHovoryAction(listId: unknown): Promise<WarmResult<{ ids: string[] }>> {
  return run(LIST.nullable(), listId, addAllFromHovory)
}
export async function undoAddAllAction(ids: unknown): Promise<WarmResult> {
  return run(z.array(z.string().uuid()).max(5000), ids, (d) => undoAddAll(d))
}

export async function saveWarmPersonAction(raw: unknown): Promise<WarmResult> {
  const res = await run(z.object({ id: PERSON, ...fields, note: text(4000, 'Poznámka je moc dlouhá (nejvýš 4 000 znaků).') }), raw, (d) =>
    saveWarmPerson(d.id, { company: d.company, contactName: d.contactName ?? null, phone: d.phone, email: d.email ?? null, note: d.note ?? null }),
  )
  if (res.ok) revalidatePath('/dashboard/kontakty')
  return res
}

export async function removeWarmLeadAction(id: unknown): Promise<WarmResult<{ previous: WarmStatus }>> {
  return run(PERSON, id, removeWarmLead)
}
export async function undoRemoveWarmLeadAction(raw: unknown): Promise<WarmResult> {
  return run(z.object({ id: PERSON, status: z.enum(WARM_STATUSES) }), raw, (d) => undoRemoveWarmLead(d.id, d.status))
}
export async function returnWarmLeadAction(id: unknown): Promise<WarmResult> {
  return run(PERSON, id, returnWarmLead)
}

/** Je řádek Hovorů ve Warm Calls? `undefined` = sekce ještě nemá databázi. */
export async function warmLinkAction(clientLeadId: unknown): Promise<string | null | undefined> {
  await requireAuth()
  const parsed = z.string().uuid().safeParse(clientLeadId)
  return parsed.success ? warmIdForClientLead(parsed.data) : undefined
}
