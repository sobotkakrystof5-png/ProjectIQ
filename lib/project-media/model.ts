/**
 * Obrázky projektu (KP23, R-162, D-K24): společné typy a čisté funkce pro
 * admina i klienta. Bez databáze a bez `server-only`, aby je šlo testovat
 * i použít v klientských komponentách.
 */

export const MEDIA_KINDS = ['snimek_pc', 'snimek_tel', 'navrh', 'hotove', 'pred'] as const
export type MediaKind = (typeof MEDIA_KINDS)[number]

/** Druhy, které Kryštof nahrává ručně do galerie. */
export const GALLERY_KINDS = ['navrh', 'hotove', 'pred'] as const
export type GalleryKind = (typeof GALLERY_KINDS)[number]

export const KIND_LABELS: Record<MediaKind, string> = {
  snimek_pc: 'Živá verze · počítač',
  snimek_tel: 'Živá verze · telefon',
  navrh: 'Návrh',
  hotove: 'Hotové',
  pred: 'Před',
}

export const isGalleryKind = (k: string): k is GalleryKind => (GALLERY_KINDS as readonly string[]).includes(k)

/** Nejvýš jeden snímek živé verze za tohle období na zakázku (hlídá databáze). */
export const SNAPSHOT_MIN_INTERVAL_SECONDS = 60

/** Největší nahraný obrázek (limit funkce na Vercelu je 4,5 MB na tělo). */
export const MEDIA_MAX_BYTES = 4 * 1024 * 1024
/** Obrázek v galerii jedné zakázky (proti zaplnění úložiště). */
export const MEDIA_MAX_PER_PROJECT = 60

/** Adresa obrázku pro klienta; soubor vydá jen naše routa po kontrole členství. */
export const clientMediaUrl = (id: string): string => `/api/klient/media/${id}`
/** Adresa obrázku pro admina. */
export const adminMediaUrl = (projectId: string, id: string): string => `/api/projects/${projectId}/media/${id}`

export interface MediaItem {
  id: string
  projectId: string
  kind: MediaKind
  width: number | null
  height: number | null
  caption: string | null
  sortOrder: number
  /** ISO čas pořízení / nahrání. */
  takenAt: string
}

/** Poslední snímek živé verze pro každé zařízení. */
export function latestSnapshots(items: MediaItem[]): { pc: MediaItem | null; tel: MediaItem | null } {
  const newest = (kind: MediaKind) =>
    items.filter((i) => i.kind === kind).sort((a, b) => b.takenAt.localeCompare(a.takenAt))[0] ?? null
  return { pc: newest('snimek_pc'), tel: newest('snimek_tel') }
}

const bySort = (a: MediaItem, b: MediaItem) => a.sortOrder - b.sortOrder || a.takenAt.localeCompare(b.takenAt)

export interface GallerySplit {
  /** Dvojice Před / Po (první „Před" s prvním „Hotové" podle pořadí atd.). */
  pairs: { before: MediaItem; after: MediaItem }[]
  /** Ostatní obrázky galerie podle pořadí; do dvojice se nedostal nikdo z druhů pred a hotove. */
  rest: MediaItem[]
}

/**
 * Rozdělí galerii na posuvníky Před / Po a zbytek. Dvojice vznikají podle
 * pořadí: první „Před" s prvním „Hotové" a tak dál; co zbude bez protějšku,
 * jde mezi obyčejné obrázky.
 */
export function splitGallery(items: MediaItem[]): GallerySplit {
  const gallery = items.filter((i) => isGalleryKind(i.kind)).sort(bySort)
  const before = gallery.filter((i) => i.kind === 'pred')
  const after = gallery.filter((i) => i.kind === 'hotove')
  const count = Math.min(before.length, after.length)
  const paired = new Set<string>()
  const pairs: GallerySplit['pairs'] = []
  for (let i = 0; i < count; i++) {
    pairs.push({ before: before[i], after: after[i] })
    paired.add(before[i].id)
    paired.add(after[i].id)
  }
  return { pairs, rest: gallery.filter((i) => !paired.has(i.id)) }
}

/** Datum pořízení snímku v pražské zóně: „30. 11." */
export function takenLabel(iso: string): string {
  return new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', timeZone: 'Europe/Prague' }).format(new Date(iso))
}
