import { z } from 'zod'
import { stripHidden } from '@/lib/ai/untrusted'
import type { CostCategory } from '@/lib/types'

/**
 * Doklady k nákladům (R-202, NA01): čistý model bez databáze a bez sítě.
 * Testuje se samostatně a část čte i prohlížeč (limity, popisky).
 */

/** Jeden požadavek nese jeden soubor. Vercel pustí tělo do 4,5 MB, proto 4 MB (D-NA5 počítal s 10 MB). */
export const COST_DOC_MAX_BYTES = 4 * 1024 * 1024
/** Kolik souborů jde vybrat najednou (nahrávají se po jednom). */
export const COST_DOC_MAX_FILES = 20
/** Fotky se v prohlížeči zmenší na tuhle delší stranu, ať se vejdou do limitu a model je přečte. */
export const COST_DOC_IMAGE_MAX_SIDE = 2000
/** Obrázek pro model smí mít nejvýš 5 MB (limit API). */
export const COST_DOC_AI_IMAGE_MAX_BYTES = 5 * 1024 * 1024
/** Výchozí denní strop čtení AI (D-NA2), přebíjí `COSTS_AI_DAILY_LIMIT`. */
export const COST_DOC_AI_DAILY_DEFAULT = 40
/** Jak dlouho jde uložení nebo zahození vrátit (toast ukazuje 10 s, server snese i zpoždění). */
export const COST_DOC_UNDO_SECONDS = 60
/** Doklad se drží 10 let od konce roku vystavení (D-NA6). */
export const COST_DOC_RETAIN_YEARS = 10
/**
 * Doklad z e-mailu (n8n) chodí v base64 (+4/3) uvnitř JSONu a tělo musí
 * projít strop Vercelu 4,5 MB, proto nejvýš 3 MB. Větší se nahraje ručně.
 */
export const COST_DOC_EMAIL_MAX_BYTES = 3 * 1024 * 1024
/** Zahozený doklad se smaže i se souborem po 30 dnech (NA02). */
export const COST_DOC_REJECTED_KEEP_DAYS = 30

export type CostDocMime = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic'

export const COST_DOC_EXT: Record<CostDocMime, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
}

/** Typ podle prvních bajtů, ne podle přípony. HEIC = kontejner ISO BMFF se značkou heic/heix/mif1. */
export function sniffCostDocMime(bytes: Uint8Array): CostDocMime | null {
  const at = (i: number) => bytes[i]
  const ascii = (from: number, text: string) => [...text].every((c, i) => at(from + i) === c.charCodeAt(0))
  if (bytes.length >= 5 && ascii(0, '%PDF-')) return 'application/pdf'
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && at(0) === 0x89 && ascii(1, 'PNG') && at(4) === 0x0d && at(5) === 0x0a) return 'image/png'
  if (bytes.length >= 12 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  if (bytes.length >= 12 && ascii(4, 'ftyp')) {
    const brand = String.fromCharCode(at(8), at(9), at(10), at(11))
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'image/heic'
  }
  return null
}

/** Model čte PDF a JPG/PNG/WebP. HEIC uložíme, ale vyplní se ručně. */
export function aiCanRead(mime: CostDocMime, size: number): boolean {
  if (mime === 'application/pdf') return true
  if (mime === 'image/heic') return false
  return size <= COST_DOC_AI_IMAGE_MAX_BYTES
}

export const COST_DOC_FILE_ERROR = 'Nahrát jde PDF nebo fotka (JPG, PNG, WebP, HEIC).'
export const COST_DOC_SIZE_ERROR = 'Soubor je moc velký. Největší může mít 4 MB.'

/** Kategorie, které smí navrhnout model. Zbytek (zakázky, osobní) zná jen člověk. */
export const AI_COST_CATEGORIES = ['software', 'hosting', 'domény', 'nástroje', 'ostatní'] as const
export type AiCostCategory = (typeof AI_COST_CATEGORIES)[number]

/** Kategorie ve formuláři kontroly, v tomhle pořadí. */
export const COST_DOC_CATEGORIES: CostCategory[] = ['all', 'client', 'personal', 'software', 'hosting', 'domény', 'nástroje', 'ostatní']

/**
 * Co má model z dokladu vyčíst. Všechna pole povinná, ale nullable: model
 * musí ke každému říct hodnotu, nebo „nenašel jsem", nesmí klíč vynechat.
 */
export const costDocExtractSchema = z.object({
  supplier_name: z.string().nullable().describe('Dodavatel — kdo doklad vystavil a komu se platí'),
  supplier_ico: z.string().nullable().describe('IČO dodavatele (8 číslic), jen české'),
  supplier_dic: z.string().nullable().describe('DIČ dodavatele'),
  document_number: z.string().nullable().describe('Číslo faktury nebo účtenky'),
  issued_on: z.string().nullable().describe('Datum vystavení ve formátu YYYY-MM-DD'),
  due_on: z.string().nullable().describe('Datum splatnosti ve formátu YYYY-MM-DD'),
  amount: z.number().nullable().describe('Celková částka k úhradě včetně DPH, jen číslo'),
  currency: z.string().nullable().describe('Měna jako třípísmenný kód ISO 4217, např. CZK, EUR, USD'),
  variable_symbol: z.string().nullable().describe('Variabilní symbol pro platbu'),
  category: z.enum(AI_COST_CATEGORIES).nullable().describe('Druh nákladu podle toho, co se kupuje'),
})

export type CostDocExtractRaw = z.infer<typeof costDocExtractSchema>

export type CostDocExtract = {
  supplier_name: string | null
  supplier_ico: string | null
  supplier_dic: string | null
  document_number: string | null
  issued_on: string | null
  due_on: string | null
  amount: number | null
  currency: string | null
  variable_symbol: string | null
  category: AiCostCategory | null
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function safeText(value: string | null | undefined, max = 200): string | null {
  // Skryté znaky z PDF by do evidence pronesly text, který na dokladu není vidět (DECISIONS #062).
  const trimmed = value ? stripHidden(value).replace(/\s+/g, ' ').trim().slice(0, max) : ''
  return trimmed ? trimmed : null
}

function safeDate(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  if (!DATE_RE.test(trimmed)) return null
  const d = new Date(`${trimmed}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== trimmed) return null
  const year = d.getUTCFullYear()
  return year >= 2000 && year <= 2100 ? trimmed : null
}

/** IČO jen jako osm číslic (mezery pryč). Kontrolní číslici ověřuje ARES krok. */
export function normalizeIco(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\s+/g, '')
  return /^\d{8}$/.test(digits) ? digits : null
}

/** Model může vrátit platný JSON s nepoužitelnou hodnotou; formulář dostane jen to, co umí ukázat. */
export function cleanExtract(raw: CostDocExtractRaw): CostDocExtract {
  const currency = raw.currency?.trim().toUpperCase() ?? ''
  const amount = typeof raw.amount === 'number' && Number.isFinite(raw.amount) && raw.amount >= 0 && raw.amount < 1e10
    ? Math.round(raw.amount * 100) / 100
    : null
  return {
    supplier_name: safeText(raw.supplier_name),
    supplier_ico: normalizeIco(raw.supplier_ico),
    supplier_dic: safeText(raw.supplier_dic, 20)?.replace(/\s+/g, '').toUpperCase() ?? null,
    document_number: safeText(raw.document_number, 60),
    issued_on: safeDate(raw.issued_on),
    due_on: safeDate(raw.due_on),
    amount,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
    variable_symbol: (raw.variable_symbol ?? '').replace(/\D/g, '').slice(0, 10) || null,
    category: raw.category && (AI_COST_CATEGORIES as readonly string[]).includes(raw.category) ? raw.category : null,
  }
}

/** Do kdy se doklad drží: konec roku vystavení (nebo nahrání) + 10 let. */
export function retainUntil(issuedOn: string | null, todayIso: string): string {
  const year = Number((issuedOn ?? todayIso).slice(0, 4))
  return `${year + COST_DOC_RETAIN_YEARS}-12-31`
}

/** Pole, která AI nepřečetla — formulář je zvýrazní. */
export function missingFields(doc: Pick<CostDocExtract, 'supplier_name' | 'amount' | 'currency' | 'issued_on'>): string[] {
  const out: string[] = []
  if (!doc.supplier_name) out.push('supplier_name')
  if (doc.amount === null) out.push('amount')
  if (!doc.currency) out.push('currency')
  if (!doc.issued_on) out.push('issued_on')
  return out
}

/** Text pro jméno nákladu: dodavatel a číslo dokladu, jinak název souboru. */
export function costNameFor(doc: { supplier_name: string | null; document_number: string | null; original_name: string | null }): string {
  const supplier = doc.supplier_name?.trim()
  if (supplier) return doc.document_number ? `${supplier} · ${doc.document_number}` : supplier
  return doc.original_name?.replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'Doklad'
}

/** Ověření formuláře kontroly. Měna nákladu jen CZK nebo EUR, jako v účetnictví (D-NA8, migrace 109). */
export const confirmSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1, 'Napište, za co náklad je.').max(200),
  supplierName: z.string().trim().max(200).nullable(),
  supplierIco: z.string().trim().regex(/^\d{8}$/, 'IČO má osm číslic.').nullable(),
  documentNumber: z.string().trim().max(60).nullable(),
  issuedOn: z.string().regex(DATE_RE, 'Datum zadejte jako den, měsíc, rok.').nullable(),
  dueOn: z.string().regex(DATE_RE).nullable(),
  amount: z.number({ error: 'Zadejte částku.' }).positive('Částka musí být větší než nula.').max(99_999_999),
  currency: z.enum(['CZK', 'EUR'], { error: 'Náklad jde uložit v korunách nebo eurech.' }),
  category: z.enum(['client', 'personal', 'all', 'domény', 'hosting', 'software', 'nástroje', 'ostatní']),
  note: z.string().trim().max(500).nullable(),
  /** Vědomé uložení i přes „Tohle už máte" (D-NA4). */
  allowDuplicate: z.boolean().default(false),
})

export type ConfirmInput = z.infer<typeof confirmSchema>

export const attachSchema = z.object({ id: z.string().uuid(), costId: z.string().uuid() })
