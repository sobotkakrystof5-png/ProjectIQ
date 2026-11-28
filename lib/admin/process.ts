import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { isMissingProcess, toWorkItems, WORK_ITEM_EVENTS_SQL, WORK_ITEMS_SQL } from '@/lib/process/map'
import type { WorkItem } from '@/lib/process/model'

/**
 * Proces v adminu (KP19, migrace 150). Čte tytéž dotazy jako klientský
 * prostor, jen s client_id z propojené zakázky. Zapisuje se jen funkcemi
 * public.portal_admin_work_item_add a public.portal_admin_work_item_set
 * (app/process-actions.ts).
 */

export interface AdminProjectProcess {
  /** Zakázka je propojená s klientským prostorem (bez toho Proces není). */
  linked: boolean
  items: WorkItem[]
}

export async function loadAdminProjectProcess(projectId: string): Promise<AdminProjectProcess> {
  try {
    const head = await adminDb`SELECT client_id::text FROM portal.projects WHERE id = ${projectId}`
    const clientId = head[0]?.client_id ? String(head[0].client_id) : null
    if (!clientId) return { linked: false, items: [] }
    const [items, events] = await adminDb.batch([
      { text: WORK_ITEMS_SQL, params: [clientId, projectId] },
      { text: WORK_ITEM_EVENTS_SQL, params: [clientId, projectId] },
    ])
    return { linked: true, items: toWorkItems(items, events) }
  } catch (err) {
    if (isMissingProcess(err)) return { linked: false, items: [] }
    throw err
  }
}

/** Kolik položek čeká na Kryštofa (odznak u záložky). Bez migrace 0. */
export async function countAdminTurn(projectId: string): Promise<number> {
  try {
    const rows = await adminDb`
      SELECT count(*)::int AS n FROM portal.work_items
      WHERE project_id = ${projectId} AND status = 'pending' AND proposed_by = 'client'
    `
    return Number(rows[0]?.n ?? 0)
  } catch (err) {
    if (isMissingProcess(err)) return 0
    throw err
  }
}

/** Které zprávy vlákna už mají položku v Procesu (štítek v chatu). */
export async function loadAdminMessageWorkItems(projectId: string): Promise<Record<string, string>> {
  try {
    const rows = await adminDb`
      SELECT source_message_id::text AS message_id, status FROM portal.work_items
      WHERE project_id = ${projectId} AND source_message_id IS NOT NULL
    `
    return Object.fromEntries(rows.map((r) => [String(r.message_id), String(r.status)]))
  } catch (err) {
    if (isMissingProcess(err)) return {}
    throw err
  }
}
