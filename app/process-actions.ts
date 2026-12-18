'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { pgErrorCode } from '@/lib/ws/db'
import { projectPath } from '@/lib/lead-origins'
import { workItemError, type WorkItemStatus } from '@/lib/process/model'

// Proces v adminu (KP19, R-162). Každá akce začíná requireAuth(); co smí,
// hlídají funkce z migrace 150 (Hotovo dává jen klient, vlastní návrh musí
// potvrdit klient). Klientovi nic neodchází — položku uvidí v prostoru.

type Result = { success: boolean; error?: string }

const idSchema = z.string().uuid()

function fail(err: unknown, where: string): Result {
  const code = pgErrorCode(err)
  if (!code || !code.startsWith('P0')) console.error(`[proces] ${where} selhalo:`, err instanceof Error ? err.name : 'unknown')
  return { success: false, error: workItemError(code, err instanceof Error ? err.message : undefined) }
}

function refresh(projectId: string) {
  revalidatePath(projectPath(projectId))
  revalidatePath(`/dashboard/zpravy/${projectId}`)
  revalidatePath('/dashboard/proces')
  revalidatePath('/dashboard')
}

const addSchema = z.object({
  projectId: z.string().uuid(),
  body: z.string().trim().min(3, 'Napište aspoň pár slov, co se má udělat.').max(2000, 'Text může mít nejvýše 2000 znaků.'),
})

/** Ručně založená položka (třeba z hovoru). Klient ji potvrdí „Ano, chci". */
export async function addWorkItem(raw: { projectId: string; body: string }): Promise<Result> {
  await requireAuth()
  const parsed = addSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím text.' }
  try {
    await adminDb`SELECT portal_admin_work_item_add(${parsed.data.projectId}, NULL, ${parsed.data.body})`
  } catch (err) {
    return fail(err, 'ruční položka')
  }
  refresh(parsed.data.projectId)
  return { success: true }
}

const fromMessagesSchema = z.object({
  projectId: z.string().uuid(),
  messageIds: z.array(z.string().uuid()).min(1, 'Vyberte aspoň jednu zprávu.').max(30),
})

/** „Přidat do Procesu" z vybraných zpráv klienta — každá zpráva jedna položka. */
export async function addWorkItemsFromMessages(projectId: string, messageIds: string[]): Promise<Result> {
  await requireAuth()
  const parsed = fromMessagesSchema.safeParse({ projectId, messageIds })
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? 'Vyberte zprávu.' }
  try {
    // Jedna transakce: buď všechny, nebo žádná.
    await adminDb.batch(
      parsed.data.messageIds.map((m) => ({
        text: 'SELECT portal_admin_work_item_add($1::uuid, $2::uuid, NULL)',
        params: [parsed.data.projectId, m],
      })),
    )
  } catch (err) {
    return fail(err, 'položky ze zpráv')
  }
  refresh(parsed.data.projectId)
  return { success: true }
}

const statusSchema = z.object({
  status: z.enum(['accepted', 'in_progress', 'review', 'postponed', 'declined']),
  reason: z.string().trim().max(500, 'Důvod může mít nejvýše 500 znaků.'),
})

/** Přijmout, Pracuji na tom, Poslat ke kontrole, Odložit, Nebude. */
export async function setWorkItemStatus(itemId: string, raw: { status: WorkItemStatus; reason: string }): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(itemId)
  const parsed = statusSchema.safeParse(raw)
  if (!id.success) return { success: false, error: 'Položku jsme nenašli.' }
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? 'Tohle u položky udělat nejde.' }
  if ((parsed.data.status === 'postponed' || parsed.data.status === 'declined') && parsed.data.reason.length < 3) {
    return { success: false, error: 'Napište prosím krátce důvod, klient ho uvidí.' }
  }
  let projectId: string | null = null
  try {
    const [, rows] = await adminDb.batch([
      { text: 'SELECT portal_admin_work_item_set($1::uuid, $2, $3)', params: [id.data, parsed.data.status, parsed.data.reason] },
      { text: 'SELECT project_id::text FROM portal.work_items WHERE id = $1::uuid', params: [id.data] },
    ])
    projectId = rows[0]?.project_id ? String(rows[0].project_id) : null
  } catch (err) {
    return fail(err, 'změna stavu')
  }
  if (projectId) refresh(projectId)
  return { success: true }
}
