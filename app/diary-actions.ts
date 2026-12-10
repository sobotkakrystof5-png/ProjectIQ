'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { daysBetween, isIsoDate, pragueToday } from '@/lib/ws/time'
import {
  addDiaryItems,
  deleteDiaryItem,
  moveDiaryItems,
  reorderDiaryItems,
  restoreDiaryItem,
  restoreDiaryItemLink,
  restoreDiaryItemStatus,
  saveDiaryDay,
  setDiaryDayPlanned,
  setDiaryItemLink,
  setDiaryItemStatus,
  undoMoveDiaryItems,
  updateDiaryItem,
  type DiaryDayPatch,
  type DiaryItemSnapshot,
  type DiaryMoveOk,
  type DiaryResult,
} from '@/lib/admin/diary/store'
import {
  DIARY_ITEMS_PER_DAY_MAX,
  DIARY_LINK_KINDS,
  DIARY_NOTES_MAX,
  DIARY_RATING_TEXT_MAX,
  DIARY_SOURCES,
  DIARY_STATUSES,
  DIARY_TEXT_MAX,
  cleanDiaryText,
  splitDiaryLines,
  type DiaryDay,
  type DiaryItem,
  type DiaryLink,
} from '@/lib/admin/diary/model'

// Efektivita — deník a úkolníček (R-189). Logika a SQL jsou v lib/admin/diary/store.ts,
// tady je jen přihlášení, Zod a obnovení stránky. Každá změna vrací, co Zpět potřebuje.

const PATHS = ['/dashboard/efektivita', '/dashboard']
const refresh = () => PATHS.forEach((p) => revalidatePath(p))

/** Den deníku: platné datum nejvýš rok zpátky a měsíc dopředu. */
const daySchema = z.string().refine((d) => {
  if (!isIsoDate(d)) return false
  const diff = daysBetween(pragueToday(), d)
  return diff >= -366 && diff <= 31
}, 'Neplatný den.')

const idSchema = z.string().uuid()
const fail = (error: string) => ({ ok: false as const, error })
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? 'Neplatné údaje.'

const addSchema = z.object({
  day: daySchema,
  /** Jeden úkol, nebo víc řádků najednou (vložený seznam, diktát). */
  text: z.string().max(DIARY_TEXT_MAX * 40, 'Textu je moc najednou.'),
  isPriority: z.boolean().default(false),
  source: z.enum(['typed', 'voice']).default('typed'),
})

export async function addDiaryItemsAction(raw: unknown): Promise<DiaryResult<{ items: DiaryItem[]; demoted: number }>> {
  await requireAuth()
  const parsed = addSchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  const lines = splitDiaryLines(parsed.data.text)
  if (lines.length === 0) return fail('Napište, co chcete udělat.')
  if (lines.length > DIARY_ITEMS_PER_DAY_MAX) return fail(`Najednou nejvýš ${DIARY_ITEMS_PER_DAY_MAX} úkolů.`)
  const res = await addDiaryItems(
    parsed.data.day,
    lines.map((text) => ({ text, isPriority: parsed.data.isPriority })),
    parsed.data.source,
  )
  if (res.ok) refresh()
  return res
}

export async function setDiaryItemStatusAction(
  id: unknown,
  status: unknown,
): Promise<DiaryResult<{ item: DiaryItem; before: DiaryItemSnapshot }>> {
  await requireAuth()
  const parsedId = idSchema.safeParse(id)
  const parsedStatus = z.enum(['open', 'done', 'dropped']).safeParse(status)
  if (!parsedId.success || !parsedStatus.success) return fail('Úkol nenalezen.')
  const res = await setDiaryItemStatus(parsedId.data, parsedStatus.data)
  if (res.ok) refresh()
  return res
}

const snapshotSchema = z.object({
  id: idSchema,
  status: z.enum(DIARY_STATUSES),
  doneAt: z.string().datetime({ offset: true }).nullable(),
})

export async function restoreDiaryItemStatusAction(raw: unknown): Promise<DiaryResult> {
  await requireAuth()
  const parsed = snapshotSchema.safeParse(raw)
  if (!parsed.success) return fail('Neplatné údaje.')
  const res = await restoreDiaryItemStatus(parsed.data)
  if (res.ok) refresh()
  return res
}

const patchSchema = z
  .object({
    text: z.string().transform(cleanDiaryText).refine((t) => t.length > 0, 'Úkol nesmí být prázdný.').optional(),
    isPriority: z.boolean().optional(),
  })
  .refine((p) => p.text !== undefined || p.isPriority !== undefined, 'Není co změnit.')

export async function updateDiaryItemAction(
  id: unknown,
  raw: unknown,
): Promise<DiaryResult<{ item: DiaryItem; before: { text: string; isPriority: boolean } }>> {
  await requireAuth()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('Úkol nenalezen.')
  const parsed = patchSchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  const res = await updateDiaryItem(parsedId.data, parsed.data)
  if (res.ok) refresh()
  return res
}

export async function deleteDiaryItemAction(id: unknown): Promise<DiaryResult<{ item: DiaryItem }>> {
  await requireAuth()
  const parsed = idSchema.safeParse(id)
  if (!parsed.success) return fail('Úkol nenalezen.')
  const res = await deleteDiaryItem(parsed.data)
  if (res.ok) refresh()
  return res
}

const linkSchema = z.object({
  kind: z.enum(DIARY_LINK_KINDS),
  id: idSchema,
  label: z.string().max(200),
  state: z.enum(['suggested', 'confirmed']),
})

const itemSchema = z.object({
  id: idSchema,
  day: daySchema,
  text: z.string().min(1).max(DIARY_TEXT_MAX),
  isPriority: z.boolean(),
  position: z.number().int().min(0).max(10_000),
  status: z.enum(DIARY_STATUSES),
  doneAt: z.string().datetime({ offset: true }).nullable(),
  movedCount: z.number().int().min(0).max(1000),
  movedFrom: idSchema.nullable(),
  source: z.enum(DIARY_SOURCES),
  scanId: idSchema.nullable(),
  uncertain: z.boolean(),
  link: linkSchema.nullable(),
})

export async function restoreDiaryItemAction(raw: unknown): Promise<DiaryResult> {
  await requireAuth()
  const parsed = itemSchema.safeParse(raw)
  if (!parsed.success) return fail('Neplatné údaje.')
  const res = await restoreDiaryItem(parsed.data)
  if (res.ok) refresh()
  return res
}

export async function reorderDiaryItemsAction(day: unknown, ids: unknown): Promise<DiaryResult> {
  await requireAuth()
  const parsedDay = daySchema.safeParse(day)
  const parsedIds = z.array(idSchema).max(DIARY_ITEMS_PER_DAY_MAX).safeParse(ids)
  if (!parsedDay.success || !parsedIds.success) return fail('Neplatné pořadí.')
  const res = await reorderDiaryItems(parsedDay.data, parsedIds.data)
  if (res.ok) refresh()
  return res
}

export async function moveDiaryItemsAction(ids: unknown, toDay: unknown): Promise<DiaryResult<DiaryMoveOk>> {
  await requireAuth()
  const parsedIds = z.array(idSchema).min(1).max(DIARY_ITEMS_PER_DAY_MAX).safeParse(ids)
  const parsedDay = daySchema.safeParse(toDay)
  if (!parsedIds.success || !parsedDay.success) return fail('Není co přesunout.')
  const res = await moveDiaryItems(parsedIds.data, parsedDay.data)
  if (res.ok) refresh()
  return res
}

export async function undoMoveDiaryItemsAction(movedIds: unknown, originalIds: unknown): Promise<DiaryResult> {
  await requireAuth()
  const list = z.array(idSchema).max(DIARY_ITEMS_PER_DAY_MAX)
  const moved = list.safeParse(movedIds)
  const originals = list.safeParse(originalIds)
  if (!moved.success || !originals.success) return fail('Neplatné údaje.')
  const res = await undoMoveDiaryItems(moved.data, originals.data)
  if (res.ok) refresh()
  return res
}

export async function setDiaryLinkAction(id: unknown, action: unknown): Promise<DiaryResult<{ before: DiaryLink | null }>> {
  await requireAuth()
  const parsedId = idSchema.safeParse(id)
  const parsedAction = z.enum(['confirm', 'remove']).safeParse(action)
  if (!parsedId.success || !parsedAction.success) return fail('Úkol nenalezen.')
  const res = await setDiaryItemLink(parsedId.data, parsedAction.data)
  if (res.ok) refresh()
  return res
}

export async function restoreDiaryLinkAction(id: unknown, link: unknown): Promise<DiaryResult> {
  await requireAuth()
  const parsedId = idSchema.safeParse(id)
  const parsedLink = linkSchema.nullable().safeParse(link)
  if (!parsedId.success || !parsedLink.success) return fail('Neplatné údaje.')
  const res = await restoreDiaryItemLink(parsedId.data, parsedLink.data)
  if (res.ok) refresh()
  return res
}

const optionalText = (max: number, label: string) =>
  z
    .string()
    .max(max, `${label} je moc dlouhé (nejvýš ${max} znaků).`)
    .transform((t) => t.trim() || null)
    .nullable()
    .optional()

const dayPatchSchema = z.object({
  notes: optionalText(DIARY_NOTES_MAX, 'Poznámky'),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  ratingGood: optionalText(DIARY_RATING_TEXT_MAX, '„Co se povedlo"'),
  ratingBad: optionalText(DIARY_RATING_TEXT_MAX, '„Co ne"'),
})

export async function saveDiaryDayAction(day: unknown, raw: unknown): Promise<DiaryResult<{ day: DiaryDay; before: DiaryDay }>> {
  await requireAuth()
  const parsedDay = daySchema.safeParse(day)
  if (!parsedDay.success) return fail('Neplatný den.')
  const parsed = dayPatchSchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  // Jen pole, která přišla (undefined = neměnit).
  const patch: DiaryDayPatch = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined))
  const res = await saveDiaryDay(parsedDay.data, patch)
  if (res.ok) refresh()
  return res
}

export async function setDiaryPlannedAction(day: unknown, planned: unknown): Promise<DiaryResult<{ plannedAt: string | null }>> {
  await requireAuth()
  const parsedDay = daySchema.safeParse(day)
  const parsedPlanned = z.boolean().safeParse(planned)
  if (!parsedDay.success || !parsedPlanned.success) return fail('Neplatný den.')
  const res = await setDiaryDayPlanned(parsedDay.data, parsedPlanned.data)
  if (res.ok) refresh()
  return res
}
