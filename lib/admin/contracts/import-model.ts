import { z } from 'zod'
import { ARTICLES_MAX, ARTICLE_BODY_MAX, ARTICLE_TITLE_MAX, articleKeyFrom, cleanBody, cleanLine, isContractKind, type ContractArticle, type ContractKind } from './model'

/**
 * Import hotové smlouvy (R-205, SM05) — čistá část: jaký je to soubor,
 * jak z textu udělat články a jak uklidit údaje, které přečetla AI.
 * Originál zůstává ve smlouvě vždy; text slouží k hledání, povinnostem
 * a k „Převést na upravitelnou“.
 */

export const IMPORT_MAX_BYTES = 4 * 1024 * 1024 // strop těla požadavku na Vercelu je 4,5 MB
export const IMPORT_TEXT_MAX = 150_000

export type ImportMime =
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'text/plain'
  | 'text/markdown'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** Typ podle obsahu (ne podle přípony, kromě textu, který podpis nemá). */
export function sniffImport(bytes: Uint8Array, filename: string): ImportMime | null {
  const at = (i: number) => bytes[i]
  const ascii = (from: number, text: string) => [...text].every((c, i) => at(from + i) === c.charCodeAt(0))
  if (bytes.length >= 5 && ascii(0, '%PDF-')) return 'application/pdf'
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && at(0) === 0x89 && ascii(1, 'PNG')) return 'image/png'
  if (bytes.length >= 12 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  if (bytes.length >= 4 && ascii(0, 'PK\u0003\u0004')) {
    // DOCX je ZIP se složkou word/; jiný ZIP nepřijmu.
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 200_000)))
    return head.includes('word/') ? DOCX : null
  }
  const lower = filename.toLowerCase()
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) {
    if (bytes.subarray(0, 4096).includes(0)) return null
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      return null
    }
    return lower.endsWith('.txt') ? 'text/plain' : 'text/markdown'
  }
  return null
}

export const IMPORT_EXT: Record<ImportMime, string> = {
  'application/pdf': 'pdf',
  [DOCX]: 'docx',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as Record<ImportMime, string>

const HEADING_RE = /^(?:#{1,3}\s+(.+)|(?:čl(?:ánek|\.)?\s*)?([IVXLC]+|\d{1,2})\.?\s*[-–.:)]?\s+([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][^\n]{1,120}))$/i

/** Text smlouvy → články podle nadpisů („Čl. 3 Cena“, „3. Cena“, „## Cena“). Bez nadpisů jeden článek. */
export function textToArticles(text: string): ContractArticle[] {
  const lines = cleanBody(text, IMPORT_TEXT_MAX).split('\n')
  const out: { title: string; body: string[] }[] = []
  let current: { title: string; body: string[] } | null = null
  for (const raw of lines) {
    const line = raw.trim()
    const m = line.length <= 140 ? HEADING_RE.exec(line) : null
    const title = m ? (m[1] ?? m[3] ?? '').trim() : ''
    if (m && title && !/[.;,]$/.test(title)) {
      current = { title, body: [] }
      out.push(current)
      continue
    }
    if (!current) {
      current = { title: 'Úvod', body: [] }
      out.push(current)
    }
    current.body.push(raw)
  }
  const taken: string[] = []
  const articles = out
    .map((a) => ({ title: cleanLine(a.title, ARTICLE_TITLE_MAX), body: cleanBody(a.body.join('\n'), ARTICLE_BODY_MAX) }))
    .filter((a) => a.body.length > 0 || a.title !== 'Úvod')
    .slice(0, ARTICLES_MAX)
    .map((a) => {
      const key = articleKeyFrom(a.title, taken)
      taken.push(key)
      return { key, title: a.title || 'Článek', body: a.body || '—' }
    })
  return articles.length > 0 ? articles : [{ key: 'text', title: 'Text smlouvy', body: '—' }]
}

// ---------------------------------------------------------------- Údaje, které přečte AI

export const importExtractSchema = z.object({
  title: z.string().describe('Název smlouvy, jak stojí v dokumentu.'),
  kind: z.enum(['dilo', 'sprava', 'nda', 'vlastni', 'ostatni']).describe('dilo = smlouva o dílo, sprava = správa webu/servis, nda = mlčenlivost, jinak ostatni.'),
  counterparty: z.object({
    name: z.string(),
    ico: z.string(),
    dic: z.string(),
    address: z.string(),
    representative: z.string(),
    email: z.string(),
  }).describe('Druhá smluvní strana (ne VIZEON / Kryštof Sobotka). Neznámé = prázdný řetězec.'),
  signedOn: z.string().describe('Datum podpisu YYYY-MM-DD, neznámé = prázdné.'),
  validFrom: z.string().describe('Začátek platnosti YYYY-MM-DD, neznámé = prázdné.'),
  validTo: z.string().describe('Konec platnosti YYYY-MM-DD, na dobu neurčitou nebo neznámé = prázdné.'),
  noticeDays: z.number().nullable().describe('Výpovědní lhůta ve dnech (měsíc = 30), neznámé = null.'),
  autoRenew: z.boolean().describe('Prodlužuje se smlouva sama?'),
  text: z.string().describe('Celý text smlouvy přepsaný věrně, nadpisy článků na samostatných řádcích. U textového vstupu prázdné.'),
})
export type ImportExtract = z.infer<typeof importExtractSchema>

export type CleanImport = {
  title: string
  kind: ContractKind
  counterparty: { name: string; ico: string; dic: string; address: string; representative: string; email: string }
  signedOn: string | null
  validFrom: string | null
  validTo: string | null
  noticeDays: number | null
  autoRenew: boolean
  text: string
}

const isoDay = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(`${v.trim()}T00:00:00Z`)) ? v.trim() : null)

export function cleanImport(raw: Partial<ImportExtract> | null, fallbackTitle: string): CleanImport {
  const cp = raw?.counterparty
  const validFrom = isoDay(raw?.validFrom ?? '')
  let validTo = isoDay(raw?.validTo ?? '')
  if (validFrom && validTo && validTo < validFrom) validTo = null
  const notice = raw?.noticeDays
  return {
    title: cleanLine(raw?.title ?? '', 300) || cleanLine(fallbackTitle, 300) || 'Nahraná smlouva',
    kind: isContractKind(raw?.kind) ? raw!.kind! : 'ostatni',
    counterparty: {
      name: cleanLine(cp?.name ?? '', 200),
      ico: (cp?.ico ?? '').replace(/\s/g, '').slice(0, 12),
      dic: cleanLine(cp?.dic ?? '', 20),
      address: cleanLine(cp?.address ?? '', 300),
      representative: cleanLine(cp?.representative ?? '', 200),
      email: cleanLine(cp?.email ?? '', 254),
    },
    signedOn: isoDay(raw?.signedOn ?? ''),
    validFrom,
    validTo,
    noticeDays: typeof notice === 'number' && Number.isInteger(notice) && notice >= 0 && notice <= 3650 ? notice : null,
    autoRenew: raw?.autoRenew === true,
    text: cleanBody(raw?.text ?? '', IMPORT_TEXT_MAX),
  }
}

/** Název souboru bez přípony jako záložní název smlouvy. */
export function titleFromFilename(name: string): string {
  return cleanLine(name.replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[_-]+/g, ' '), 200)
}
