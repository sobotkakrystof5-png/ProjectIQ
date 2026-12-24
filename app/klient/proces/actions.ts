'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { getPortalContext } from '@/lib/portal/context'
import { portalDb } from '@/lib/portal/db'
import { pgErrorCode } from '@/lib/ws/db'
import { createNotification } from '@/lib/notifications'
import { projectPath } from '@/lib/lead-origins'
import { workItemError } from '@/lib/process/model'
import { notifyTeamOfClientReview } from '@/lib/admin/team/work'

// Akce Procesu v klientském prostoru (KP19, R-162). Člen ze session; co smí,
// ověřují databázové funkce z migrace 150 (vlastní zpráva, vlastní klient,
// správný stav). Kryštofovi jde zvonek, nikdy nic klientovi.

type ActionResult = { success: boolean; error?: string }

const idSchema = z.string().uuid()

function fail(err: unknown, where: string): ActionResult {
  const code = pgErrorCode(err)
  if (!code || !code.startsWith('P0')) console.error(`[proces] ${where} selhalo:`, err instanceof Error ? err.name : 'unknown')
  return { success: false, error: workItemError(code, err instanceof Error ? err.message : undefined) }
}

function refresh(projectId: string) {
  revalidatePath('/klient/proces')
  revalidatePath(`/klient/zpravy/${projectId}`)
  revalidatePath('/klient')
}

async function itemHead(clientId: string, itemId: string) {
  const rows = await portalDb({ clientId })<{ project_id: string; project_name: string; body: string }>`
    SELECT w.project_id::text, pp.name AS project_name, w.body
    FROM portal.work_items w JOIN portal.projects pp ON pp.client_id = w.client_id AND pp.id = w.project_id
    WHERE w.client_id = ${clientId} AND w.id = ${itemId}
  `
  return rows[0] ?? null
}

const shortText = (s: string) => (s.length > 160 ? `${s.slice(0, 157)}…` : s)

/** „Chci tohle udělat" u vlastní zprávy v chatu. */
export async function requestWorkItem(messageId: string): Promise<ActionResult> {
  const ctx = await getPortalContext()
  if (!ctx) return { success: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(messageId)
  if (!id.success) return { success: false, error: 'Tahle zpráva nebyla nalezena.' }

  let head: Awaited<ReturnType<typeof itemHead>>
  try {
    const [row] = await portalDb({ clientId: ctx.clientId })<{ id: string }>`
      SELECT portal.request_work_item(${id.data}, ${ctx.memberId})::text AS id
    `
    head = await itemHead(ctx.clientId, row.id)
  } catch (err) {
    return fail(err, 'založení položky')
  }
  if (!head) return { success: false, error: 'Položku jsme nenašli.' }

  after(() =>
    createNotification({
      type: 'work_item',
      title: `Nový požadavek do Procesu — ${ctx.clientName} · ${head.project_name}`,
      body: shortText(head.body),
      link: `${projectPath(head.project_id)}?zalozka=proces`,
    }),
  )
  refresh(head.project_id)
  return { success: true }
}

/** „Ano, chci" u položky, kterou navrhl Kryštof. */
export async function confirmWorkItem(itemId: string): Promise<ActionResult> {
  const ctx = await getPortalContext()
  if (!ctx) return { success: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(itemId)
  if (!id.success) return { success: false, error: 'Položku jsme nenašli.' }
  try {
    await portalDb({ clientId: ctx.clientId })`SELECT portal.confirm_work_item(${id.data}, ${ctx.memberId})`
    const head = await itemHead(ctx.clientId, id.data)
    if (head) refresh(head.project_id)
    return { success: true }
  } catch (err) {
    return fail(err, 'potvrzení položky')
  }
}

const reviewSchema = z.object({
  decision: z.enum(['ok', 'changes']),
  note: z.string().trim().max(500, 'Poznámka může mít nejvýše 500 znaků.'),
})

/** „Sedí" (hotovo), nebo „Ještě upravit" s tím, co upravit. */
export async function reviewWorkItem(itemId: string, raw: { decision: 'ok' | 'changes'; note: string }): Promise<ActionResult> {
  const ctx = await getPortalContext()
  if (!ctx) return { success: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(itemId)
  const parsed = reviewSchema.safeParse(raw)
  if (!id.success) return { success: false, error: 'Položku jsme nenašli.' }
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím text.' }
  if (parsed.data.decision === 'changes' && parsed.data.note.length < 3) {
    return { success: false, error: 'Napište prosím, co ještě upravit.' }
  }

  let head: Awaited<ReturnType<typeof itemHead>>
  try {
    await portalDb({ clientId: ctx.clientId })`
      SELECT portal.review_work_item(${id.data}, ${ctx.memberId}, ${parsed.data.decision}, ${parsed.data.note})
    `
    head = await itemHead(ctx.clientId, id.data)
  } catch (err) {
    return fail(err, 'kontrola položky')
  }
  if (head) {
    const h = head
    after(() =>
      createNotification({
        type: 'work_item',
        title:
          parsed.data.decision === 'ok'
            ? `Klient potvrdil hotovou práci — ${ctx.clientName} · ${h.project_name}`
            : `Klient chce ještě upravit — ${ctx.clientName} · ${h.project_name}`,
        body: parsed.data.decision === 'ok' ? shortText(h.body) : shortText(parsed.data.note),
        link: `${projectPath(h.project_id)}?zalozka=proces`,
      }),
    )
    // Tým (R-214, TM06): zvonek i člověku z týmu, který zakázku dělá.
    after(() =>
      notifyTeamOfClientReview(id.data, parsed.data.decision, parsed.data.note).catch((err: unknown) =>
        console.error('[klient/proces] upozornění týmu selhalo:', err instanceof Error ? err.name : 'unknown'),
      ),
    )
    refresh(h.project_id)
  }
  return { success: true }
}

const pinSchema = z.object({
  mediaId: z.string().uuid(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  body: z.string().trim().min(3, 'Napište prosím, co změnit (aspoň pár slov).').max(2000, 'Komentář může mít nejvýše 2000 znaků.'),
})

/**
 * Komentář do obrázku (KP24, N5): klient klikne do návrhu a napíše, co změnit.
 * Vznikne položka Procesu se špendlíkem; čeká, až ji Kryštof přijme.
 */
export async function commentOnImage(raw: { mediaId: string; x: number; y: number; body: string }): Promise<ActionResult> {
  const ctx = await getPortalContext()
  if (!ctx) return { success: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = pinSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím komentář.' }

  let head: Awaited<ReturnType<typeof itemHead>>
  try {
    const [row] = await portalDb({ clientId: ctx.clientId })<{ id: string }>`
      SELECT portal.request_pin_work_item(${parsed.data.mediaId}, ${ctx.memberId}, ${parsed.data.x}::real, ${parsed.data.y}::real, ${parsed.data.body})::text AS id
    `
    head = await itemHead(ctx.clientId, row.id)
  } catch (err) {
    const code = pgErrorCode(err)
    if (code === 'P0002') return { success: false, error: 'Tenhle obrázek už není k dispozici. Obnovte prosím stránku.' }
    return fail(err, 'komentář do obrázku')
  }
  if (!head) return { success: false, error: 'Položku jsme nenašli.' }

  const h = head
  after(() =>
    createNotification({
      type: 'work_item',
      title: `Komentář do obrázku — ${ctx.clientName} · ${h.project_name}`,
      body: shortText(h.body),
      link: `${projectPath(h.project_id)}?zalozka=proces`,
    }),
  )
  refresh(h.project_id)
  revalidatePath(`/klient/projekt/${h.project_id}`)
  return { success: true }
}
