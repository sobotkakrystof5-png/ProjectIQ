import { z } from 'zod'

/**
 * Správa webů (R-208, SW01): stavy, tarif, deník prací a ověření vstupů.
 * Bez databáze, aby to šlo použít v prohlížeči i v testech.
 */

export const SITE_STATUSES = ['pending', 'active', 'paused', 'ended'] as const
export type SiteStatus = (typeof SITE_STATUSES)[number]

export const SITE_STATUS_LABEL: Record<SiteStatus, string> = {
  pending: 'Čeká na spuštění',
  active: 'Ve správě',
  paused: 'Pozastavená',
  ended: 'Ukončená',
}

export function isSiteStatus(v: unknown): v is SiteStatus {
  return typeof v === 'string' && (SITE_STATUSES as readonly string[]).includes(v)
}

/** Pohledy výpisu: „Ve správě" = vše kromě ukončených. */
export const SITE_VIEWS = ['vse', 'ceka', 'pozastavene', 'ukoncene'] as const
export type SiteView = (typeof SITE_VIEWS)[number]
export const SITE_VIEW_LABEL: Record<SiteView, string> = {
  vse: 'Ve správě',
  ceka: 'Čeká na spuštění',
  pozastavene: 'Pozastavené',
  ukoncene: 'Ukončené',
}
export const SITE_VIEW_STATUSES: Record<SiteView, SiteStatus[]> = {
  vse: ['active', 'pending', 'paused'],
  ceka: ['pending'],
  pozastavene: ['paused'],
  ukoncene: ['ended'],
}
export function parseSiteView(v: unknown): SiteView {
  return typeof v === 'string' && (SITE_VIEWS as readonly string[]).includes(v) ? (v as SiteView) : 'vse'
}

export const BILLINGS = ['monthly', 'yearly'] as const
export type SiteBilling = (typeof BILLINGS)[number]
export const BILLING_LABEL: Record<SiteBilling, string> = {
  monthly: 'Měsíčně',
  yearly: 'Ročně předem',
}

/** Tarif správy podle Pravidel smluv (R-207): 999 Kč, hodina úprav a až 4 články měsíčně. */
export const DEFAULT_PLAN = { monthlyPrice: 999, includedMinutes: 60, includedArticles: 4 } as const

export const WORK_KINDS = ['edit', 'article', 'update', 'backup', 'other'] as const
export type WorkKind = (typeof WORK_KINDS)[number]
export const WORK_KIND_LABEL: Record<WorkKind, string> = {
  edit: 'Úprava',
  article: 'Článek',
  update: 'Aktualizace',
  backup: 'Záloha',
  other: 'Jiné',
}

// ─── Adresa webu ──────────────────────────────────────────────────────────────

export type SiteAddress = { url: string; domain: string }

/**
 * „kavarna.cz", „www.kavarna.cz/", „http://kavarna.cz/menu" → https adresa a doména
 * bez „www.". Ve správě jsou jen veřejné weby: IP adresa, `localhost` nebo jméno
 * bez tečky se odmítne. Dotaz a kotva se zahodí.
 */
export function normalizeSiteUrl(input: string): SiteAddress | null {
  const raw = input.trim()
  if (raw === '' || raw.length > 300 || /\s/.test(raw)) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (parsed.username || parsed.password || parsed.port) return null
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (!host.includes('.') || host.startsWith('.') || host.endsWith('.')) return null
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return null
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return null
  if (!/^[a-z0-9.-]+$/.test(host) || host.split('.').some((part) => part === '' || part.length > 63)) return null
  const domain = host.startsWith('www.') ? host.slice(4) : host
  if (!domain.includes('.')) return null
  const path = parsed.pathname.replace(/\/+$/, '')
  return { url: `https://${host}${path}`, domain }
}

// ─── Deník a tarif ───────────────────────────────────────────────────────────

export type WorkEntryLike = { doneOn: string; kind: WorkKind; minutes: number }

export type MonthUsage = {
  minutes: number
  articles: number
  includedMinutes: number
  includedArticles: number
  /** Minuty a články nad rámec tarifu (0, když se vešlo). */
  overMinutes: number
  overArticles: number
}

/**
 * Práce v měsíci proti tarifu (R-207): minuty všech záznamů kromě článků
 * se počítají do hodiny úprav, články zvlášť do počtu článků.
 */
export function monthUsage(
  entries: WorkEntryLike[],
  month: string,
  plan: { includedMinutes: number; includedArticles: number },
): MonthUsage {
  let minutes = 0
  let articles = 0
  for (const e of entries) {
    if (!e.doneOn.startsWith(month)) continue
    if (e.kind === 'article') articles += 1
    else minutes += e.minutes
  }
  return {
    minutes,
    articles,
    includedMinutes: plan.includedMinutes,
    includedArticles: plan.includedArticles,
    overMinutes: Math.max(0, minutes - plan.includedMinutes),
    overArticles: Math.max(0, articles - plan.includedArticles),
  }
}

/** 45 → „45 min", 75 → „1 h 15 min", 120 → „2 h". */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.round(total))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`
}

/** „1 ze 4 článků", „0 z 5 článků" — předložka podle čísla za ní (ze dvou, ze tří, ze čtyř, ze sedmi). */
export function articlesLine(used: number, included: number): string {
  const word = included === 1 ? 'článku' : 'článků'
  const prep = /^[2347]/.test(String(included)) ? 'ze' : 'z'
  return `${used} ${prep} ${included} ${word}`
}

/** Popis položky pravidelné faktury. */
export function recurringItemLabel(domain: string, billing: SiteBilling): string {
  return billing === 'yearly' ? `Správa webu ${domain} na 12 měsíců` : `Správa webu ${domain}`
}

// ─── Vstupy ──────────────────────────────────────────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const text = (max: number) => z.string().trim().max(max, `Nejvýš ${max} znaků.`)
const optionalDate = z
  .string()
  .trim()
  .refine((v) => v === '' || ISO_DATE.test(v), 'Datum ve tvaru RRRR-MM-DD.')
  .transform((v) => (v === '' ? null : v))
const optionalUuid = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .pipe(z.string().uuid().nullable())

export const siteFieldsSchema = z.object({
  name: text(160).min(1, 'Napište název webu, třeba jméno firmy.'),
  /** Prázdná jen u webu, který čeká na spuštění (kontroluje služba). */
  url: text(300),
  monthlyPrice: z.number().min(0, 'Cena nemůže být záporná.').max(1_000_000),
  billing: z.enum(BILLINGS),
  includedMinutes: z.number().int().min(0).max(10_000),
  includedArticles: z.number().int().min(0).max(100),
  startedOn: optionalDate,
  note: text(4000),
  reportEmail: z
    .string()
    .trim()
    .max(254)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, 'E-mail pro zprávy nemá správný tvar.'),
})
export type SiteFields = z.output<typeof siteFieldsSchema>

/** Nový web: k údajům webu kontakt (vybraný, nebo nový ze jména) a zakázka. */
export const newSiteSchema = siteFieldsSchema.extend({
  contactId: optionalUuid,
  contactName: text(200),
  contactEmail: text(254),
  contactPhone: text(40),
  projectId: optionalUuid,
  /** Rovnou připravit pravidelnou fakturu (koncepty ke schválení, R-117). */
  createInvoice: z.boolean(),
})
export type NewSiteInput = z.output<typeof newSiteSchema>

export const workEntrySchema = z.object({
  doneOn: z.string().trim().regex(ISO_DATE, 'Datum ve tvaru RRRR-MM-DD.'),
  kind: z.enum(WORK_KINDS),
  text: text(1000).min(1, 'Napište, co jste udělali.'),
  minutes: z.number().int().min(0, 'Čas nemůže být záporný.').max(1440, 'Nejvýš 24 hodin v jednom záznamu.'),
  visibleToClient: z.boolean(),
})
export type WorkEntryInput = z.output<typeof workEntrySchema>

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Něco není vyplněné správně.'
}
