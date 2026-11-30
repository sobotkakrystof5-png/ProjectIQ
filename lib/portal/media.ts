import { portalDb } from '@/lib/portal/db'
import type { MediaItem, MediaKind } from '@/lib/project-media/model'

/**
 * Obrázky zakázek pro klienta (KP23, R-162): snímky živé verze a galerie
 * z projekce `portal.media` (migrace 154). Projekce nemá cestu v úložišti —
 * soubor vydá jen routa `/api/klient/media/[id]` přes `portal.media_file`.
 * Bez migrace vrací prázdný seznam, prostor se nerozbije.
 */

const TOLERATED = new Set(['42P01', '42883', '42501', '42703'])

function pgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined
}

export async function loadClientMedia(clientId: string, projectId?: string): Promise<MediaItem[]> {
  try {
    const rows = projectId
      ? await portalDb({ clientId })<Record<string, unknown>>`
          SELECT id::text, project_id::text, kind, width, height, caption, sort_order, taken_at
          FROM portal.media WHERE project_id = ${projectId} ORDER BY kind, sort_order, taken_at
        `
      : await portalDb({ clientId })<Record<string, unknown>>`
          SELECT id::text, project_id::text, kind, width, height, caption, sort_order, taken_at
          FROM portal.media ORDER BY project_id, kind, sort_order, taken_at
        `
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      kind: r.kind as MediaKind,
      width: r.width === null ? null : Number(r.width),
      height: r.height === null ? null : Number(r.height),
      caption: (r.caption as string | null) ?? null,
      sortOrder: Number(r.sort_order),
      takenAt: new Date(r.taken_at as string).toISOString(),
    }))
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return []
    throw err
  }
}
