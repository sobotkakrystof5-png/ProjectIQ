import 'server-only'
import { portalDb } from '@/lib/portal/db'
import type { DocumentItem, DocumentKind, ImagePin } from '@/lib/project-documents/model'

/**
 * Dokumenty, podklady a komentáře do obrázku v klientském prostoru (KP24,
 * migrace 155). Projekce `portal.documents` nemá cestu v úložišti — soubor vydá
 * jen routa `/api/klient/dokumenty/[id]` přes `portal.document_file`.
 * Bez migrace vrací prázdné seznamy, prostor se nerozbije.
 */

const TOLERATED = new Set(['42P01', '42883', '42501', '42703'])
const pgCode = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined

export async function loadClientDocuments(clientId: string, projectId: string): Promise<DocumentItem[]> {
  try {
    const rows = await portalDb({ clientId })<Record<string, unknown>>`
      SELECT d.id::text, d.project_id::text, d.kind, d.title, d.mime, d.size_bytes, d.note, d.uploaded_by,
             d.member_id::text, COALESCE(NULLIF(btrim(m.name), ''), split_part(m.email, '@', 1)) AS member_name, d.created_at
      FROM portal.documents d
      LEFT JOIN portal.members m ON m.client_id = d.client_id AND m.id = d.member_id
      WHERE d.client_id = ${clientId} AND d.project_id = ${projectId}
      ORDER BY d.created_at DESC
      LIMIT 300
    `
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      kind: r.kind as DocumentKind,
      title: String(r.title),
      mime: String(r.mime),
      sizeBytes: Number(r.size_bytes),
      note: (r.note as string | null) ?? null,
      uploadedBy: r.uploaded_by as 'admin' | 'client',
      memberId: (r.member_id as string | null) ?? null,
      memberName: (r.member_name as string | null) ?? null,
      createdAt: new Date(r.created_at as string).toISOString(),
    }))
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return []
    throw err
  }
}

export interface ProjectExtras {
  offerToken: string | null
  offerSentAt: string | null
  handoverIssuedAt: string | null
}

/** Odkaz na nabídku a vystavený předávací dokument. `null` = databáze bez migrace 155. */
export async function loadProjectExtras(clientId: string, memberId: string, projectId: string): Promise<ProjectExtras | null> {
  try {
    const rows = await portalDb({ clientId })<Record<string, unknown>>`
      SELECT offer_token::text, offer_sent_at, handover_issued_at FROM portal.project_extras(${projectId}, ${memberId})
    `
    const r = rows[0]
    if (!r) return { offerToken: null, offerSentAt: null, handoverIssuedAt: null }
    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
    return {
      offerToken: (r.offer_token as string | null) ?? null,
      offerSentAt: iso(r.offer_sent_at),
      handoverIssuedAt: iso(r.handover_issued_at),
    }
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '') || pgCode(err) === 'P0002') return null
    throw err
  }
}

/** Špendlíky z komentářů do obrázků (všechny zakázky klienta, nebo jedna). */
export async function loadClientPins(clientId: string, projectId?: string): Promise<ImagePin[]> {
  try {
    const rows = await portalDb({ clientId })<Record<string, unknown>>`
      SELECT p.work_item_id::text, p.media_id::text, p.x, p.y
      FROM portal.work_item_pins p
      JOIN portal.work_items w ON w.client_id = p.client_id AND w.id = p.work_item_id
      WHERE p.client_id = ${clientId} AND (${projectId ?? null}::uuid IS NULL OR w.project_id = ${projectId ?? null}::uuid)
      ORDER BY w.created_at
      LIMIT 500
    `
    return rows.map((r) => ({ workItemId: String(r.work_item_id), mediaId: String(r.media_id), x: Number(r.x), y: Number(r.y) }))
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return []
    throw err
  }
}
