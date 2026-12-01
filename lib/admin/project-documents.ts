import 'server-only'
import { runPart, type BatchPart } from '@/lib/admin/batch-parts'
import { randomUUID } from 'node:crypto'
import { adminDb } from '@/lib/admin/db'
import { chatStorageConfigured, deleteStoredFiles, putObject } from '@/lib/chat/storage'
import { sniffDocumentMime } from '@/lib/project-documents/sniff'
import {
  ADMIN_DOCUMENT_KINDS,
  cleanTitle,
  DOCUMENT_EXT,
  DOCUMENT_MAX_BYTES,
  type AdminDocumentKind,
  type DocumentItem,
  type DocumentKind,
} from '@/lib/project-documents/model'

/**
 * Dokumenty zakázky pro admina (KP24, R-162, N8): smlouvy a dokumenty od
 * Kryštofa, podklady od klienta a špendlíky z komentářů do obrázku. Soubory
 * jsou v soukromém úložišti pod `projekty/<zakázka>/…`.
 *
 * Bez migrace 155 se karta neukáže (`loadAdminDocuments` vrátí `null`).
 */

const TOLERATED = new Set(['42P01', '42703', '42883'])
const pgCode = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined

export interface AdminDocument extends DocumentItem {
  visible: boolean
}

export interface AdminDocumentsState {
  items: AdminDocument[]
  inPortal: boolean
  storageConfigured: boolean
}

export type DocResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

export function loadAdminDocumentsPart(projectId: string): BatchPart<AdminDocumentsState | null> {
  return {
    queries: [
      {
        text: `SELECT d.id::text, d.project_id::text, d.kind, d.title, d.mime, d.size_bytes, d.note, d.visible,
                      d.uploaded_by, d.member_id::text, COALESCE(NULLIF(btrim(m.name), ''), split_part(m.email, '@', 1)) AS member_name, d.created_at
               FROM project_documents d LEFT JOIN portal.members m ON m.id = d.member_id
               WHERE d.project_id = $1 ORDER BY d.created_at DESC`,
        params: [projectId],
      },
      { text: 'SELECT 1 AS ok FROM portal.projects WHERE id = $1', params: [projectId] },
    ],
    map: ([docs, portal]) => {
      return {
        items: docs.map((r) => ({
          id: String(r.id),
          projectId: String(r.project_id),
          kind: r.kind as DocumentKind,
          title: String(r.title),
          mime: String(r.mime),
          sizeBytes: Number(r.size_bytes),
          note: (r.note as string | null) ?? null,
          visible: Boolean(r.visible),
          uploadedBy: r.uploaded_by as 'admin' | 'client',
          memberId: (r.member_id as string | null) ?? null,
          memberName: (r.member_name as string | null) ?? null,
          createdAt: new Date(r.created_at as string).toISOString(),
        })),
        inPortal: portal.length > 0,
        storageConfigured: chatStorageConfigured(),
      }
    },
    onError: (err) => {
      if (TOLERATED.has(pgCode(err) ?? '')) return null
      throw err
    },
  }
}

export async function loadAdminDocuments(projectId: string): Promise<AdminDocumentsState | null> {
  return runPart(loadAdminDocumentsPart(projectId))
}

export interface AdminDocumentUpload {
  projectId: string
  kind: AdminDocumentKind
  title: string
  filename: string
  bytes: Uint8Array
}

export interface DocDeps {
  upload?: (path: string, mime: string, bytes: Uint8Array) => Promise<void>
  remove?: (paths: string[]) => Promise<void>
  storageReady?: boolean
}

/** Nahraje smlouvu nebo dokument. Typ podle obsahu: PDF, DOCX, text, PNG, JPEG, WebP. */
export async function addAdminDocument(input: AdminDocumentUpload, deps: DocDeps = {}): Promise<DocResult<{ id: string }>> {
  if (!(ADMIN_DOCUMENT_KINDS as readonly string[]).includes(input.kind)) return { ok: false, error: 'Vyberte, jestli jde o smlouvu, nebo jiný dokument.' }
  if (!(deps.storageReady ?? chatStorageConfigured())) return { ok: false, error: 'Úložiště souborů není nastavené (SUPABASE_SERVICE_ROLE_KEY).' }
  if (input.bytes.length === 0) return { ok: false, error: 'Soubor je prázdný.' }
  if (input.bytes.length > DOCUMENT_MAX_BYTES) return { ok: false, error: 'Soubor je moc velký. Největší může mít 4 MB.' }
  const mime = sniffDocumentMime(input.bytes)
  if (!mime) return { ok: false, error: 'Nahrát jde PDF, Word (DOCX), prostý text nebo obrázek (PNG, JPG, WebP).' }
  const title = cleanTitle(input.title.trim() || input.filename)

  const id = randomUUID()
  const path = `projekty/${input.projectId}/dokumenty/${id}.${DOCUMENT_EXT[mime]}`
  try {
    await (deps.upload ?? putObject)(path, mime, input.bytes)
  } catch (err) {
    console.error('[dokumenty] nahrání souboru selhalo:', err instanceof Error ? err.message : 'unknown')
    return { ok: false, error: 'Soubor se nepodařilo nahrát. Zkuste to prosím znovu.' }
  }
  try {
    await adminDb`
      INSERT INTO project_documents (id, project_id, kind, title, storage_path, mime, size_bytes, uploaded_by)
      VALUES (${id}::uuid, ${input.projectId}::uuid, ${input.kind}, ${title}, ${path}, ${mime}, ${input.bytes.length}::int, 'admin')
    `
  } catch (err) {
    await (deps.remove ?? deleteStoredFiles)([path]).catch(() => {})
    if (TOLERATED.has(pgCode(err) ?? '')) return { ok: false, error: 'Půjde po nasazení databázové změny (migrace 155).' }
    if (pgCode(err) === '23503') return { ok: false, error: 'Zakázka neexistuje.' }
    console.error('[dokumenty] uložení selhalo:', err instanceof Error ? err.name : 'unknown')
    return { ok: false, error: 'Soubor se nepodařilo uložit. Zkuste to prosím znovu.' }
  }
  return { ok: true, id }
}

/** Skrýt dokument před klientem / znovu ukázat. Podklad od klienta vidí klient vždy. */
export async function setDocumentVisible(id: string, visible: boolean): Promise<DocResult<{ projectId: string }>> {
  const rows = await adminDb<{ project_id: string }>`
    UPDATE project_documents SET visible = ${visible} WHERE id = ${id} AND kind <> 'podklad' RETURNING project_id::text
  `
  return rows[0] ? { ok: true, projectId: rows[0].project_id } : { ok: false, error: 'Dokument už neexistuje.' }
}

/** Smaže dokument i podklad; soubor odstraní denní úklid (fronta `storage_deletions`). */
export async function deleteDocument(id: string): Promise<DocResult<{ projectId: string }>> {
  const rows = await adminDb<{ project_id: string }>`DELETE FROM project_documents WHERE id = ${id} RETURNING project_id::text`
  return rows[0] ? { ok: true, projectId: rows[0].project_id } : { ok: false, error: 'Dokument už neexistuje.' }
}

export async function adminDocumentFile(projectId: string, id: string): Promise<{ storage_path: string; mime: string; title: string } | null> {
  const rows = await adminDb<{ storage_path: string; mime: string; title: string }>`
    SELECT storage_path, mime, title FROM project_documents WHERE id = ${id} AND project_id = ${projectId}
  `
  return rows[0] ?? null
}

// ─── Špendlíky z komentářů do obrázku ────────────────────────────────────────

export interface AdminPin {
  workItemId: string
  mediaId: string
  x: number
  y: number
  body: string
  status: string
}

/** Komentáře klienta do obrázků zakázky (pro špendlíky v kartě Obrázky a náhled v Procesu). */
export function loadProjectPinsPart(projectId: string): BatchPart<AdminPin[]> {
  return {
    queries: [
      {
        text: `SELECT p.work_item_id::text, p.media_id::text, p.x, p.y, w.body, w.status
               FROM portal.work_item_pins p
               JOIN portal.work_items w ON w.client_id = p.client_id AND w.id = p.work_item_id
               WHERE w.project_id = $1
               ORDER BY w.created_at`,
        params: [projectId],
      },
    ],
    map: ([rows]) =>
      rows.map((r) => ({
        workItemId: String(r.work_item_id),
        mediaId: String(r.media_id),
        x: Number(r.x),
        y: Number(r.y),
        body: String(r.body),
        status: String(r.status),
      })),
    onError: (err) => {
      if (TOLERATED.has(pgCode(err) ?? '')) return []
      throw err
    },
  }
}

export async function loadProjectPins(projectId: string): Promise<AdminPin[]> {
  return runPart(loadProjectPinsPart(projectId))
}
