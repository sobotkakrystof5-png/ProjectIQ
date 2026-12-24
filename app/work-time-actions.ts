'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { pgErrorCode } from '@/lib/ws/db'
import { projectPath } from '@/lib/lead-origins'
import { parseDuration, pragueDay, workTimeError } from '@/lib/process/time'

// Záznam práce (KP20, R-162, D-K23). Každá akce začíná requireAuth(). Délky
// zůstávají v public.work_time_entries; klient z hotového záznamu u položky
// uvidí jen větu a den (trigger do portal.work_notes). Dvoje stopky naráz
// nepustí unikátní index v databázi.

type Result = { success: boolean; error?: string }

const idSchema = z.string().uuid()
const noteSchema = z
  .string()
  .trim()
  .min(3, 'Napište jednou větou, co se udělalo. Klient ji uvidí u položky.')
  .max(500, 'Věta může mít nejvýše 500 znaků.')

function fail(err: unknown, where: string): Result {
  const code = pgErrorCode(err)
  if (!code || !(code.startsWith('P0') || code === '23505' || code === '23514')) {
    console.error(`[cas-prace] ${where} selhalo:`, err instanceof Error ? err.name : 'unknown')
  }
  return { success: false, error: workTimeError(code, err instanceof Error ? err.message : undefined) }
}

function refresh(projectId: string | null) {
  if (projectId) revalidatePath(projectPath(projectId))
  revalidatePath('/dashboard/proces')
  revalidatePath('/dashboard')
}

/** Druhé stopky nepustí unikátní index; řekne, u které zakázky ty první běží. */
async function alreadyRunning(): Promise<Result> {
  const running = await adminDb`
    SELECT p.client_name FROM public.work_time_entries t JOIN public.projects p ON p.id = t.project_id
    WHERE t.source = 'timer' AND t.ended_at IS NULL AND t.deleted_at IS NULL AND t.team_member_id IS NULL LIMIT 1
  `.catch(() => [])
  const name = running[0]?.client_name ? String(running[0].client_name) : null
  return { success: false, error: name ? `Už běží stopky u zakázky ${name}. Nejdřív je zastavte.` : 'Už běží jiné stopky. Nejdřív je zastavte.' }
}

/** Začít: stopky u položky. Přijatou položku posune na „Pracuji na tom". */
export async function startTimer(itemId: string): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(itemId)
  if (!id.success) return { success: false, error: 'Položku jsme nenašli.' }
  let projectId: string | null = null
  try {
    const [inserted] = await adminDb.batch([
      {
        text: `INSERT INTO public.work_time_entries (project_id, work_item_id, source, started_at, day)
               SELECT w.project_id, w.id, 'timer', now(), $2::date
               FROM portal.work_items w
               WHERE w.id = $1::uuid AND w.status IN ('accepted', 'in_progress', 'review')
               RETURNING project_id::text`,
        params: [id.data, pragueDay()],
      },
      {
        text: `SELECT portal_admin_work_item_set(w.id, 'in_progress', '') FROM portal.work_items w
               WHERE w.id = $1::uuid AND w.status = 'accepted'`,
        params: [id.data],
      },
    ])
    projectId = inserted[0]?.project_id ? String(inserted[0].project_id) : null
  } catch (err) {
    if (pgErrorCode(err) === '23505') return alreadyRunning()
    return fail(err, 'začátek stopek')
  }
  if (!projectId) return { success: false, error: 'Na položce jde pracovat, až je přijatá.' }
  refresh(projectId)
  return { success: true }
}

/**
 * Stopky jen u zakázky, bez položky (Práce › Proces › Zapsat práci). Délka
 * jde jen do výkazu; klient nic nevidí, protože věta nepatří k žádné položce.
 */
export async function startProjectTimer(projectId: string): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(projectId)
  if (!id.success) return { success: false, error: 'Zakázku jsme nenašli.' }
  try {
    const rows = await adminDb`
      INSERT INTO public.work_time_entries (project_id, source, started_at, day)
      SELECT p.id, 'timer', now(), ${pragueDay()}::date FROM public.projects p WHERE p.id = ${id.data}
      RETURNING project_id::text
    `
    if (!rows[0]) return { success: false, error: 'Zakázku jsme nenašli.' }
  } catch (err) {
    if (pgErrorCode(err) === '23505') return alreadyRunning()
    return fail(err, 'stopky u zakázky')
  }
  refresh(id.data)
  return { success: true }
}

const stopSchema = z.object({ note: noteSchema, duration: z.string().trim().max(20) })

/** Hotovo: zastaví stopky. Délku jde opravit (zapomenuté stopky). */
export async function stopTimer(entryId: string, raw: { note: string; duration: string }): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(entryId)
  const parsed = stopSchema.safeParse(raw)
  if (!id.success) return { success: false, error: 'Stopky jsme nenašli.' }
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím větu.' }
  const minutes = parsed.data.duration ? parseDuration(parsed.data.duration) : null
  if (parsed.data.duration && minutes === null) return { success: false, error: 'Délku napište třeba jako 1:30, 90 nebo 1,5 h.' }
  let projectId: string | null = null
  try {
    const rows = await adminDb`
      UPDATE public.work_time_entries
      SET ended_at = now(), note = ${parsed.data.note},
          minutes = COALESCE(${minutes}::int, LEAST(1440, floor(extract(epoch FROM (now() - started_at)) / 60)::int))
      WHERE id = ${id.data} AND source = 'timer' AND ended_at IS NULL AND deleted_at IS NULL AND team_member_id IS NULL
      RETURNING project_id::text
    `
    projectId = rows[0]?.project_id ? String(rows[0].project_id) : null
  } catch (err) {
    return fail(err, 'zastavení stopek')
  }
  if (!projectId) return { success: false, error: 'Stopky už neběží. Obnovte prosím stránku.' }
  refresh(projectId)
  return { success: true }
}

/** Zahodit omylem spuštěné stopky (jde vrátit přes undoDeleteTimeEntry). */
export async function discardTimer(entryId: string): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(entryId)
  if (!id.success) return { success: false, error: 'Stopky jsme nenašli.' }
  try {
    const rows = await adminDb`
      UPDATE public.work_time_entries SET deleted_at = now()
      WHERE id = ${id.data} AND source = 'timer' AND ended_at IS NULL AND deleted_at IS NULL AND team_member_id IS NULL
      RETURNING project_id::text
    `
    if (!rows[0]) return { success: false, error: 'Stopky už neběží. Obnovte prosím stránku.' }
    refresh(String(rows[0].project_id))
  } catch (err) {
    return fail(err, 'zahození stopek')
  }
  return { success: true }
}

const manualSchema = z.object({
  projectId: z.string().uuid(),
  workItemId: z.string().uuid().nullable(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Vyberte den.'),
  duration: z.string().trim().min(1, 'Napište, jak dlouho to trvalo.').max(20),
  note: noteSchema,
})

/** Ruční zápis: den, délka, věta. Položka je nepovinná. */
export async function addTimeEntry(raw: {
  projectId: string
  workItemId: string | null
  day: string
  duration: string
  note: string
}): Promise<Result> {
  await requireAuth()
  const parsed = manualSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím zápis.' }
  const minutes = parseDuration(parsed.data.duration)
  if (minutes === null) return { success: false, error: 'Délku napište třeba jako 1:30, 90 nebo 1,5 h (nejvýš 24 h).' }
  const today = pragueDay()
  if (parsed.data.day > today) return { success: false, error: 'Práci do budoucna zapsat nejde.' }
  const yearAgo = pragueDay(new Date(Date.now() - 366 * 86_400_000))
  if (parsed.data.day < yearAgo) return { success: false, error: 'Zapsat jde práce nejvýš rok zpátky.' }
  try {
    await adminDb`
      INSERT INTO public.work_time_entries (project_id, work_item_id, source, minutes, day, note)
      VALUES (${parsed.data.projectId}, ${parsed.data.workItemId}, 'manual', ${minutes}, ${parsed.data.day}::date, ${parsed.data.note})
    `
  } catch (err) {
    if (pgErrorCode(err) === '23503') return { success: false, error: 'Zakázku nebo položku jsme nenašli.' }
    return fail(err, 'ruční zápis')
  }
  refresh(parsed.data.projectId)
  return { success: true }
}

/** Smazat záznam. Jde vrátit (Zpět) přes undoDeleteTimeEntry. */
export async function deleteTimeEntry(entryId: string): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(entryId)
  if (!id.success) return { success: false, error: 'Záznam jsme nenašli.' }
  try {
    const rows = await adminDb`
      UPDATE public.work_time_entries SET deleted_at = now()
      WHERE id = ${id.data} AND deleted_at IS NULL AND team_member_id IS NULL RETURNING project_id::text
    `
    if (!rows[0]) return { success: false, error: 'Záznam jsme nenašli.' }
    refresh(String(rows[0].project_id))
  } catch (err) {
    return fail(err, 'smazání záznamu')
  }
  return { success: true }
}

/** Zpět po smazání (do 10 minut). */
export async function undoDeleteTimeEntry(entryId: string): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(entryId)
  if (!id.success) return { success: false, error: 'Záznam jsme nenašli.' }
  try {
    const rows = await adminDb`
      UPDATE public.work_time_entries SET deleted_at = NULL
      WHERE id = ${id.data} AND deleted_at > now() - interval '10 minutes' AND team_member_id IS NULL RETURNING project_id::text
    `
    if (!rows[0]) return { success: false, error: 'Vrátit už to nejde.' }
    refresh(String(rows[0].project_id))
  } catch (err) {
    return fail(err, 'vrácení záznamu')
  }
  return { success: true }
}
