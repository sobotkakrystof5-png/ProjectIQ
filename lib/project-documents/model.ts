/**
 * Dokumenty projektu a podklady od klienta (KP24, R-162, N2, N8): společné
 * typy a čisté funkce pro admina i klienta. Bez databáze a bez `server-only`.
 */

export const DOCUMENT_KINDS = ['smlouva', 'dokument', 'podklad'] as const
export type DocumentKind = (typeof DOCUMENT_KINDS)[number]

/** Druhy, které nahrává Kryštof. Podklad nahrává jen klient. */
export const ADMIN_DOCUMENT_KINDS = ['smlouva', 'dokument'] as const
export type AdminDocumentKind = (typeof ADMIN_DOCUMENT_KINDS)[number]

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  smlouva: 'Smlouva',
  dokument: 'Dokument',
  podklad: 'Podklad',
}

/** Největší soubor (limit těla funkce na Vercelu je 4,5 MB). */
export const DOCUMENT_MAX_BYTES = 4 * 1024 * 1024
/** Kolik souborů jde nahrát najednou. */
export const UPLOAD_MAX_FILES = 5

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' as const

/** Co jde nahrát: obrázky, PDF, Word (DOCX) a prostý text. Typ se pozná podle obsahu. */
export const DOCUMENT_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', DOCX_MIME, 'text/plain'] as const
export type DocumentMime = (typeof DOCUMENT_MIMES)[number]

export const DOCUMENT_EXT: Record<DocumentMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  [DOCX_MIME]: 'docx',
  'text/plain': 'txt',
}

/** Hodnota `accept` pro výběr souboru (s příponami, ať telefon nabídne i Word). */
export const DOCUMENT_ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf,.docx,' + DOCX_MIME + ',.txt,text/plain'

/** Je to obrázek (ikona v seznamu)? */
export const isImageMime = (mime: string): boolean => mime.startsWith('image/')

export const clientDocumentUrl = (id: string): string => `/api/klient/dokumenty/${id}`
export const adminDocumentUrl = (projectId: string, id: string): string => `/api/projects/${projectId}/documents/${id}`
export const clientHandoverUrl = (projectId: string): string => `/api/klient/predani/${projectId}`

export interface DocumentItem {
  id: string
  projectId: string
  kind: DocumentKind
  title: string
  mime: string
  sizeBytes: number
  note: string | null
  uploadedBy: 'admin' | 'client'
  /** Kdo z klienta podklad nahrál (jméno nebo začátek e-mailu). */
  memberName: string | null
  memberId: string | null
  createdAt: string
}

/** Velikost souboru česky: „820 kB", „1,4 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} kB`
  return `${(bytes / (1024 * 1024)).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} MB`
}

/**
 * Název souboru do seznamu: bez cesty, řídicích znaků a přípony, nejvýš 120
 * znaků. Přípona se při stažení doplní podle skutečného typu.
 */
export function cleanTitle(name: string): string {
  const base = name
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f"<>]/g, '')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return base || 'soubor'
}

/** Název pro stažení s příponou podle typu. */
export function downloadName(title: string, mime: string): string {
  const ext = DOCUMENT_EXT[mime as DocumentMime] ?? 'bin'
  return `${cleanTitle(title)}.${ext}`
}

/** Rozdělí soubory na dokumenty od Kryštofa (smlouvy první) a podklady od klienta. */
export function splitDocuments<T extends DocumentItem>(items: T[]): { documents: T[]; uploads: T[] } {
  const byDate = (a: T, b: T) => b.createdAt.localeCompare(a.createdAt)
  const documents = items
    .filter((d) => d.kind !== 'podklad')
    .sort((a, b) => (a.kind === b.kind ? byDate(a, b) : a.kind === 'smlouva' ? -1 : 1))
  const uploads = items.filter((d) => d.kind === 'podklad').sort(byDate)
  return { documents, uploads }
}

// ─── Komentář do obrázku ─────────────────────────────────────────────────────

export interface ImagePin {
  workItemId: string
  mediaId: string
  /** 0–1 od levého okraje. */
  x: number
  /** 0–1 od horního okraje. */
  y: number
}

/** Bod kliknutí v obrázku jako podíl šířky a výšky, zaokrouhlený a sevřený do 0–1. */
export function pinFromClick(clickX: number, clickY: number, rect: { left: number; top: number; width: number; height: number }): { x: number; y: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null
  const clamp = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000))
  return { x: clamp((clickX - rect.left) / rect.width), y: clamp((clickY - rect.top) / rect.height) }
}

/**
 * Výřez kolem špendlíku pro náhled v Procesu: obrázek zvětšený `zoom`krát
 * a posunutý tak, aby byl bod uprostřed (u okraje se nevyjede mimo obrázek).
 * Vrací hodnoty pro `background-size` a `background-position` v procentech
 * a polohu tečky ve výřezu.
 */
export function pinCrop(x: number, y: number, zoom = 2.5): { size: string; position: string; dotLeft: number; dotTop: number } {
  const z = Math.max(1, zoom)
  const visible = 1 / z
  const start = (p: number) => Math.min(1 - visible, Math.max(0, p - visible / 2))
  const sx = start(x)
  const sy = start(y)
  const pos = (s: number) => (z === 1 ? 0 : (s / (1 - visible)) * 100)
  return {
    size: `${z * 100}% ${z * 100}%`,
    position: `${pos(sx).toFixed(2)}% ${pos(sy).toFixed(2)}%`,
    dotLeft: ((x - sx) / visible) * 100,
    dotTop: ((y - sy) / visible) * 100,
  }
}

/**
 * Náhledy špendlíků pro Proces podle id položky. Obrázek, který už klient
 * nevidí (skrytý nebo smazaný), náhled nedostane — komentář zůstane jako text.
 */
export function pinPreviews(
  pins: ImagePin[],
  media: { id: string; width: number | null; height: number | null }[],
  urlFor: (mediaId: string) => string,
): Record<string, { src: string; x: number; y: number; ratio: string; href?: string }> {
  const byId = new Map(media.map((m) => [m.id, m]))
  const out: Record<string, { src: string; x: number; y: number; ratio: string; href?: string }> = {}
  for (const p of pins) {
    const m = byId.get(p.mediaId)
    if (!m) continue
    const src = urlFor(p.mediaId)
    out[p.workItemId] = { src, x: p.x, y: p.y, ratio: m.width && m.height ? `${m.width} / ${m.height}` : '4 / 3' }
  }
  return out
}
