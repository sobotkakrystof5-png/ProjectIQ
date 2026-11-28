import 'server-only'
import { cache } from 'react'
import { isMissingProcess, toWorkItems, WORK_ITEM_EVENTS_SQL, WORK_ITEMS_SQL, WORK_NOTES_SQL } from '@/lib/process/map'
import type { WorkItem } from '@/lib/process/model'
import { portalDb } from './db'

/**
 * Proces v klientském prostoru (KP19, migrace 150). Čte přes portalDb —
 * RLS a výslovný client_id. Zapisuje se jen funkcemi portal.request_work_item,
 * portal.confirm_work_item a portal.review_work_item (app/klient/proces/actions.ts).
 * Databáze bez migrace 150 vrátí prázdný seznam a sekce se neukáže.
 */

async function load(clientId: string, projectId: string | null): Promise<WorkItem[]> {
  const params = [clientId, projectId]
  try {
    const [items, events, notes] = await portalDb({ clientId }).batch([
      { text: WORK_ITEMS_SQL, params },
      { text: WORK_ITEM_EVENTS_SQL, params },
      // Věty ze záznamů práce (KP20, migrace 151): jen věta a den.
      { text: WORK_NOTES_SQL, params },
    ])
    return toWorkItems(items, events, notes)
  } catch (err) {
    if (!isMissingProcess(err)) throw err
  }
  // Databáze bez migrace 151 (nebo 150): Proces bez vět, případně prázdný.
  try {
    const [items, events] = await portalDb({ clientId }).batch([
      { text: WORK_ITEMS_SQL, params },
      { text: WORK_ITEM_EVENTS_SQL, params },
    ])
    return toWorkItems(items, events)
  } catch (err) {
    if (isMissingProcess(err)) return []
    throw err
  }
}

/** Všechny položky klienta (stránka Proces, Přehled). Jednou za požadavek. */
export const loadClientWorkItems = cache((clientId: string): Promise<WorkItem[]> => load(clientId, null))

/** Položky jedné zakázky. */
export function loadProjectWorkItems(clientId: string, projectId: string): Promise<WorkItem[]> {
  return load(clientId, projectId)
}

/** Které zprávy vlákna už mají položku v Procesu (štítek u zprávy v chatu). */
export async function loadMessageWorkItems(clientId: string, projectId: string): Promise<Record<string, string>> {
  try {
    const rows = await portalDb({ clientId })`
      SELECT source_message_id::text AS message_id, status FROM portal.work_items
      WHERE client_id = ${clientId} AND project_id = ${projectId} AND source_message_id IS NOT NULL
    `
    return Object.fromEntries(rows.map((r) => [String(r.message_id), String(r.status)]))
  } catch (err) {
    if (isMissingProcess(err)) return {}
    throw err
  }
}
