import 'server-only'
import { runPart, type BatchPart } from '@/lib/admin/batch-parts'
import { randomUUID } from 'node:crypto'
import { adminDb } from '@/lib/admin/db'
import { chatStorageConfigured, deleteStoredFiles, putObject, sniffMime } from '@/lib/chat/storage'
import { runInChromiumSlot } from '@/lib/invoice-pdf/render'
import { SemaphoreTimeoutError } from '@/lib/security/semaphore'
import { imageSize } from '@/lib/project-media/image-size'
import {
  isGalleryKind,
  MEDIA_MAX_BYTES,
  MEDIA_MAX_PER_PROJECT,
  SNAPSHOT_MIN_INTERVAL_SECONDS,
  type GalleryKind,
  type MediaKind,
} from '@/lib/project-media/model'
import { SnapshotError, takeSnapshots, type SnapshotShot } from '@/lib/project-media/snapshot'

/**
 * Obrázky projektu pro admina (KP23, R-162, D-K24, D-K27): snímky živé verze,
 * galerie, pořadí a viditelnost pro klienta. Soubory jsou v soukromém úložišti
 * pod `projekty/<zakázka>/…`; klient je dostane jen přes `portal.media_file`.
 *
 * Bez migrace 154 se nic nezobrazí a nic neuloží (`loadAdminMedia` vrátí `null`).
 */

const TOLERATED = new Set(['42P01', '42703', '42883'])
const pgCode = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined

export interface AdminMedia {
  id: string
  kind: MediaKind
  caption: string | null
  sortOrder: number
  visible: boolean
  width: number | null
  height: number | null
  sizeBytes: number
  createdAt: string
  sourceUrl: string | null
}

export interface AdminMediaState {
  items: AdminMedia[]
  snapshotAuto: boolean
  /** Odkaz na živou verzi z formuláře zakázky. */
  projectUrl: string | null
  snapshotRequestedAt: string | null
  /** Zakázka je propojená s klientským prostorem — jen tam se obrázky ukazují. */
  inPortal: boolean
  storageConfigured: boolean
}

export function loadAdminMediaPart(projectId: string): BatchPart<AdminMediaState | null> {
  return {
    queries: [
      { text: 'SELECT project_url, snapshot_auto, snapshot_requested_at FROM projects WHERE id = $1', params: [projectId] },
      {
        text: `SELECT id::text, kind, caption, sort_order, visible, width, height, size_bytes, created_at, source_url
               FROM project_media WHERE project_id = $1 ORDER BY kind, sort_order, created_at`,
        params: [projectId],
      },
      { text: 'SELECT 1 AS ok FROM portal.projects WHERE id = $1', params: [projectId] },
    ],
    map: ([project, media, portal]) => {
      const p = project[0]
      if (!p) return null
      return {
        items: media.map((r) => ({
          id: String(r.id),
          kind: r.kind as MediaKind,
          caption: (r.caption as string | null) ?? null,
          sortOrder: Number(r.sort_order),
          visible: Boolean(r.visible),
          width: r.width === null ? null : Number(r.width),
          height: r.height === null ? null : Number(r.height),
          sizeBytes: Number(r.size_bytes),
          createdAt: new Date(r.created_at as string).toISOString(),
          sourceUrl: (r.source_url as string | null) ?? null,
        })),
        snapshotAuto: Boolean(p.snapshot_auto),
        projectUrl: (p.project_url as string | null) ?? null,
        snapshotRequestedAt: p.snapshot_requested_at ? new Date(p.snapshot_requested_at as string).toISOString() : null,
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

export async function loadAdminMedia(projectId: string): Promise<AdminMediaState | null> {
  return runPart(loadAdminMediaPart(projectId))
}

export type MediaResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; code?: string }

// ─── Snímek živé verze ───────────────────────────────────────────────────────

export interface CaptureDeps {
  /** Jen pro testy: nahradí Chromium. */
  take?: (url: string) => Promise<SnapshotShot[]>
  upload?: (path: string, mime: string, bytes: Uint8Array) => Promise<void>
  remove?: (paths: string[]) => Promise<void>
  /** Jen pro testy: úložiště je „nastavené". */
  storageReady?: boolean
}

const SNAPSHOT_ERRORS: Record<SnapshotError['code'], string> = {
  guard: 'Tuhle adresu nejde vyfotit.',
  http: 'Web odpověděl chybou, snímek se neuložil.',
  timeout: 'Web se nenačetl do 15 sekund, snímek se neuložil.',
  size: 'Snímek je moc velký, zkuste to znovu.',
  browser: 'Web se nepodařilo otevřít.',
  blocked: 'Web přesměroval na adresu, kterou nesmíme otevřít.',
}

/**
 * Vyfotí živou verzi zakázky v obou šířkách a nahradí předchozí snímky.
 * Nejvýš jeden snímek za minutu na zakázku — hlídá to databáze jedním
 * `UPDATE`, takže dvě souběžná kliknutí vyfotí jen jednou.
 */
export async function captureLiveVersion(projectId: string, deps: CaptureDeps = {}): Promise<MediaResult<{ takenAt: string }>> {
  if (!(deps.storageReady ?? chatStorageConfigured())) {
    return { ok: false, code: 'storage', error: 'Úložiště obrázků není nastavené (SUPABASE_SERVICE_ROLE_KEY).' }
  }

  let url: string | null
  try {
    const claimed = await adminDb<{ project_url: string | null }>`
      UPDATE projects SET snapshot_requested_at = now()
      WHERE id = ${projectId}
        AND (snapshot_requested_at IS NULL OR snapshot_requested_at < now() - make_interval(secs => ${SNAPSHOT_MIN_INTERVAL_SECONDS}))
      RETURNING project_url
    `
    if (claimed.length === 0) {
      const exists = await adminDb`SELECT 1 AS ok FROM projects WHERE id = ${projectId}`
      return exists.length === 0
        ? { ok: false, code: 'not_found', error: 'Zakázka neexistuje.' }
        : { ok: false, code: 'rate', error: 'Snímek se dělal před chvílí. Zkuste to znovu za minutu.' }
    }
    url = claimed[0].project_url
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return { ok: false, code: 'migration', error: 'Snímky půjdou po nasazení databázové změny (migrace 154).' }
    throw err
  }
  if (!url?.trim()) return { ok: false, code: 'no_url', error: 'U zakázky chybí odkaz na živou verzi. Doplňte ho ve formuláři zakázky.' }

  let shots: SnapshotShot[]
  try {
    shots = await runInChromiumSlot(() => (deps.take ?? takeSnapshots)(url))
  } catch (err) {
    if (err instanceof SnapshotError) return { ok: false, code: err.code, error: err.code === 'guard' ? err.message : SNAPSHOT_ERRORS[err.code] }
    if (err instanceof SemaphoreTimeoutError) return { ok: false, code: 'busy', error: err.message }
    console.error('[snímek] Chromium selhal:', err instanceof Error ? err.name : 'unknown')
    return { ok: false, code: 'browser', error: 'Snímek se nepodařilo udělat. Zkuste to prosím znovu.' }
  }

  const upload = deps.upload ?? putObject
  const remove = deps.remove ?? deleteStoredFiles
  const stored: { shot: SnapshotShot; id: string; path: string }[] = []
  try {
    for (const shot of shots) {
      const id = randomUUID()
      const path = `projekty/${projectId}/${id}.webp`
      await upload(path, shot.mime, shot.bytes)
      stored.push({ shot, id, path })
    }
    const pc = stored.find((s) => s.shot.kind === 'snimek_pc')
    const tel = stored.find((s) => s.shot.kind === 'snimek_tel')
    if (!pc || !tel) throw new Error('missing_shot')
    const row = (s: typeof pc) => [s.id, s.shot.kind, s.path, s.shot.bytes.length, s.shot.width, s.shot.height] as const
    const a = row(pc)
    const b = row(tel)
    // Nové snímky se vloží a staré ve stejném příkazu odstraní; viditelnost zůstane, jak ji Kryštof nastavil.
    // Snímek, do kterého klient napsal komentář (migrace 155), zůstane, ať špendlík v Procesu ukazuje
    // pořád na obrázek, do kterého klient klikl. Bez migrace 155 se smaže jako dřív.
    const swap = (keepPinned: boolean) =>
      keepPinned
        ? adminDb`
            WITH ins AS (
              INSERT INTO project_media (id, project_id, kind, storage_path, mime, size_bytes, width, height, source_url, visible, sort_order)
              VALUES
                (${a[0]}::uuid, ${projectId}::uuid, ${a[1]}, ${a[2]}, 'image/webp', ${a[3]}::int, ${a[4]}::int, ${a[5]}::int, ${url.slice(0, 500)},
                 COALESCE((SELECT visible FROM project_media WHERE project_id = ${projectId}::uuid AND kind = 'snimek_pc' ORDER BY created_at DESC LIMIT 1), true), 0),
                (${b[0]}::uuid, ${projectId}::uuid, ${b[1]}, ${b[2]}, 'image/webp', ${b[3]}::int, ${b[4]}::int, ${b[5]}::int, ${url.slice(0, 500)},
                 COALESCE((SELECT visible FROM project_media WHERE project_id = ${projectId}::uuid AND kind = 'snimek_tel' ORDER BY created_at DESC LIMIT 1), true), 0)
              RETURNING id
            )
            DELETE FROM project_media
            WHERE project_id = ${projectId}::uuid AND kind IN ('snimek_pc', 'snimek_tel') AND id NOT IN (SELECT id FROM ins)
              AND NOT public.media_has_pins(id)
          `
        : adminDb`
            WITH ins AS (
              INSERT INTO project_media (id, project_id, kind, storage_path, mime, size_bytes, width, height, source_url, visible, sort_order)
              VALUES
                (${a[0]}::uuid, ${projectId}::uuid, ${a[1]}, ${a[2]}, 'image/webp', ${a[3]}::int, ${a[4]}::int, ${a[5]}::int, ${url.slice(0, 500)},
                 COALESCE((SELECT visible FROM project_media WHERE project_id = ${projectId}::uuid AND kind = 'snimek_pc' ORDER BY created_at DESC LIMIT 1), true), 0),
                (${b[0]}::uuid, ${projectId}::uuid, ${b[1]}, ${b[2]}, 'image/webp', ${b[3]}::int, ${b[4]}::int, ${b[5]}::int, ${url.slice(0, 500)},
                 COALESCE((SELECT visible FROM project_media WHERE project_id = ${projectId}::uuid AND kind = 'snimek_tel' ORDER BY created_at DESC LIMIT 1), true), 0)
              RETURNING id
            )
            DELETE FROM project_media
            WHERE project_id = ${projectId}::uuid AND kind IN ('snimek_pc', 'snimek_tel') AND id NOT IN (SELECT id FROM ins)
          `
    try {
      await swap(true)
    } catch (err) {
      if (!TOLERATED.has(pgCode(err) ?? '')) throw err
      await swap(false)
    }
  } catch (err) {
    await remove(stored.map((s) => s.path)).catch(() => {})
    console.error('[snímek] uložení selhalo:', err instanceof Error ? err.name : 'unknown')
    return { ok: false, code: 'store', error: 'Snímek se nepodařilo uložit. Zkuste to prosím znovu.' }
  }
  return { ok: true, takenAt: new Date().toISOString() }
}

/**
 * Po schváleném hlášení z Claude Code obnoví snímek sám (D-K27), když to má
 * zakázka zapnuté, má odkaz na živou verzi a je v klientském prostoru.
 * Nikdy nehází: schválení hlášení se kvůli snímku nesmí rozbít.
 */
export async function autoSnapshotAfterReport(projectId: string, deps: CaptureDeps = {}): Promise<'taken' | 'skipped' | 'failed'> {
  try {
    const eligible = await adminDb`
      SELECT 1 AS ok FROM projects p
      WHERE p.id = ${projectId} AND p.snapshot_auto AND NULLIF(btrim(p.project_url), '') IS NOT NULL
        AND EXISTS (SELECT 1 FROM portal.projects pp WHERE pp.id = p.id)
    `
    if (eligible.length === 0) return 'skipped'
    const res = await captureLiveVersion(projectId, deps)
    if (res.ok) return 'taken'
    if (res.code === 'rate') return 'skipped'
    console.error('[snímek] automatický snímek se nepovedl:', res.code ?? 'unknown')
    return 'failed'
  } catch (err) {
    if (!TOLERATED.has(pgCode(err) ?? '')) console.error('[snímek] automatický snímek selhal:', err instanceof Error ? err.name : 'unknown')
    return 'failed'
  }
}

export async function setSnapshotAuto(projectId: string, on: boolean): Promise<MediaResult> {
  try {
    const rows = await adminDb`UPDATE projects SET snapshot_auto = ${on} WHERE id = ${projectId} RETURNING id`
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Zakázka neexistuje.' }
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return { ok: false, error: 'Půjde po nasazení databázové změny (migrace 154).' }
    throw err
  }
}

// ─── Galerie ─────────────────────────────────────────────────────────────────

export interface GalleryUpload {
  projectId: string
  kind: GalleryKind
  caption: string
  bytes: Uint8Array
}

/** Nahraje obrázek do galerie. Typ se pozná podle obsahu (PNG, JPEG, WebP), ne podle přípony. */
export async function addGalleryImage(input: GalleryUpload, deps: Pick<CaptureDeps, 'upload' | 'remove' | 'storageReady'> = {}): Promise<MediaResult<{ id: string }>> {
  if (!isGalleryKind(input.kind)) return { ok: false, error: 'Vyberte, jestli jde o návrh, hotový obrázek, nebo „Před".' }
  if (!(deps.storageReady ?? chatStorageConfigured())) return { ok: false, error: 'Úložiště obrázků není nastavené (SUPABASE_SERVICE_ROLE_KEY).' }
  if (input.bytes.length === 0) return { ok: false, error: 'Soubor je prázdný.' }
  if (input.bytes.length > MEDIA_MAX_BYTES) return { ok: false, error: 'Obrázek je moc velký. Největší může mít 4 MB.' }
  const mime = sniffMime(input.bytes)
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
    return { ok: false, error: 'Nahrát jde jen obrázek PNG, JPG nebo WebP.' }
  }
  const caption = input.caption.trim().slice(0, 200)

  const count = await adminDb<{ n: number }>`SELECT count(*)::int AS n FROM project_media WHERE project_id = ${input.projectId} AND kind IN ('navrh', 'hotove', 'pred')`
  if ((count[0]?.n ?? 0) >= MEDIA_MAX_PER_PROJECT) return { ok: false, error: `V galerii může být nejvýš ${MEDIA_MAX_PER_PROJECT} obrázků.` }

  const id = randomUUID()
  const ext = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'webp'
  const path = `projekty/${input.projectId}/${id}.${ext}`
  const size = imageSize(input.bytes, mime)
  const upload = deps.upload ?? putObject
  try {
    await upload(path, mime, input.bytes)
  } catch (err) {
    console.error('[galerie] nahrání souboru selhalo:', err instanceof Error ? err.message : 'unknown')
    return { ok: false, error: 'Obrázek se nepodařilo nahrát. Zkuste to prosím znovu.' }
  }
  try {
    await adminDb`
      INSERT INTO project_media (id, project_id, kind, storage_path, mime, size_bytes, width, height, caption, sort_order)
      VALUES (${id}::uuid, ${input.projectId}::uuid, ${input.kind}, ${path}, ${mime}, ${input.bytes.length}::int,
              ${size?.width ?? null}::int, ${size?.height ?? null}::int, ${caption || null},
              COALESCE((SELECT max(sort_order) + 1 FROM project_media WHERE project_id = ${input.projectId}::uuid AND kind = ${input.kind}), 0))
    `
  } catch (err) {
    await (deps.remove ?? deleteStoredFiles)([path]).catch(() => {})
    if (TOLERATED.has(pgCode(err) ?? '')) return { ok: false, error: 'Půjde po nasazení databázové změny (migrace 154).' }
    if (pgCode(err) === '23503') return { ok: false, error: 'Zakázka neexistuje.' }
    console.error('[galerie] uložení selhalo:', err instanceof Error ? err.name : 'unknown')
    return { ok: false, error: 'Obrázek se nepodařilo uložit. Zkuste to prosím znovu.' }
  }
  return { ok: true, id }
}

export interface MediaPatch {
  caption?: string
  kind?: GalleryKind
  visible?: boolean
}

/** Popisek, druh (jen v galerii) a viditelnost. Snímek živé verze druh změnit nejde. */
export async function updateMedia(id: string, patch: MediaPatch): Promise<MediaResult<{ projectId: string }>> {
  const caption = patch.caption === undefined ? null : patch.caption.trim().slice(0, 200)
  const rows = await adminDb<{ project_id: string }>`
    UPDATE project_media SET
      caption = CASE WHEN ${patch.caption !== undefined} THEN NULLIF(${caption}, '') ELSE caption END,
      kind = CASE WHEN ${patch.kind !== undefined} AND kind IN ('navrh', 'hotove', 'pred') THEN COALESCE(${patch.kind ?? null}, kind) ELSE kind END,
      visible = COALESCE(${patch.visible ?? null}::boolean, visible)
    WHERE id = ${id}
    RETURNING project_id::text
  `
  return rows[0] ? { ok: true, projectId: rows[0].project_id } : { ok: false, error: 'Obrázek už neexistuje.' }
}

/** Posune obrázek o jedno místo mezi obrázky stejného druhu. */
export async function moveMedia(id: string, direction: -1 | 1): Promise<MediaResult<{ projectId: string }>> {
  const row = await adminDb<{ project_id: string; kind: string }>`SELECT project_id::text, kind FROM project_media WHERE id = ${id}`
  if (!row[0]) return { ok: false, error: 'Obrázek už neexistuje.' }
  await adminDb`
    WITH ordered AS (
      SELECT id, row_number() OVER (ORDER BY sort_order, created_at, id) - 1 AS pos
      FROM project_media WHERE project_id = ${row[0].project_id}::uuid AND kind = ${row[0].kind}
    ),
    me AS (SELECT pos FROM ordered WHERE id = ${id}::uuid),
    tgt AS (SELECT o.id, o.pos FROM ordered o JOIN me ON o.pos = me.pos + ${direction}::int)
    UPDATE project_media pm SET sort_order = CASE
        WHEN pm.id = ${id}::uuid THEN (SELECT pos FROM tgt)
        WHEN pm.id = (SELECT id FROM tgt) THEN (SELECT pos FROM me)
        ELSE o.pos END
    FROM ordered o
    WHERE pm.id = o.id AND EXISTS (SELECT 1 FROM tgt)
  `
  return { ok: true, projectId: row[0].project_id }
}

/** Smaže obrázek; soubor odstraní denní úklid (fronta `storage_deletions`). */
export async function deleteMedia(id: string): Promise<MediaResult<{ projectId: string }>> {
  const rows = await adminDb<{ project_id: string }>`DELETE FROM project_media WHERE id = ${id} RETURNING project_id::text`
  return rows[0] ? { ok: true, projectId: rows[0].project_id } : { ok: false, error: 'Obrázek už neexistuje.' }
}

/** Cesta a typ souboru pro admina (náhled v kartě Obrázky). */
export async function adminMediaFile(projectId: string, id: string): Promise<{ storage_path: string; mime: string } | null> {
  const rows = await adminDb<{ storage_path: string; mime: string }>`
    SELECT storage_path, mime FROM project_media WHERE id = ${id} AND project_id = ${projectId}
  `
  return rows[0] ?? null
}
