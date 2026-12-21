/**
 * Reklamy (R-206, plán docs/admin/REKLAMY-PLAN.md): typy, popisky a období.
 * Čisté funkce bez databáze, aby šly testovat a použít v prohlížeči.
 */

import { addDays, pragueToday } from '@/lib/ws/time'

export type AdsLevel = 'campaign' | 'adset' | 'ad'
export const ADS_LEVELS: readonly AdsLevel[] = ['campaign', 'adset', 'ad']
export const isAdsLevel = (v: unknown): v is AdsLevel => typeof v === 'string' && (ADS_LEVELS as readonly string[]).includes(v)

export const ADS_LEVEL_LABELS: Record<AdsLevel, string> = { campaign: 'Kampaň', adset: 'Sada reklam', ad: 'Reklama' }

// ─── Období ─────────────────────────────────────────────────────────────────

export type AdsPeriod = '7' | '30' | '90' | 'mesic'
export const ADS_PERIODS: readonly AdsPeriod[] = ['7', '30', '90', 'mesic']
export const ADS_DEFAULT_PERIOD: AdsPeriod = '30'
export const ADS_PERIOD_LABELS: Record<AdsPeriod, string> = {
  '7': '7 dní',
  '30': '30 dní',
  '90': '90 dní',
  mesic: 'Tento měsíc',
}

export const parseAdsPeriod = (v: unknown): AdsPeriod =>
  typeof v === 'string' && (ADS_PERIODS as readonly string[]).includes(v) ? (v as AdsPeriod) : ADS_DEFAULT_PERIOD

export interface AdsRange {
  from: string
  to: string
  days: number
}

/** Období včetně dneška a stejně dlouhé období těsně před ním (ke srovnání). */
export function adsRanges(period: AdsPeriod, now: Date = new Date()): { current: AdsRange; previous: AdsRange; today: string } {
  const today = pragueToday(now)
  const from = period === 'mesic' ? `${today.slice(0, 8)}01` : addDays(today, -(Number(period) - 1))
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  const prevTo = addDays(from, -1)
  return {
    today,
    current: { from, to: today, days },
    previous: { from: addDays(prevTo, -(days - 1)), to: prevTo, days },
  }
}

/** Dny od `from` do `to` včetně. */
export function daysInRange(range: { from: string; to: string }): string[] {
  const out: string[] = []
  for (let d = range.from; d <= range.to && out.length < 400; d = addDays(d, 1)) out.push(d)
  return out
}

// ─── Stavy, cíle a výsledky v lidské řeči ──────────────────────────────────

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Běží',
  PAUSED: 'Pozastaveno',
  CAMPAIGN_PAUSED: 'Kampaň pozastavená',
  ADSET_PAUSED: 'Sada pozastavená',
  ARCHIVED: 'Archivováno',
  DELETED: 'Smazáno',
  IN_PROCESS: 'Zpracovává se',
  WITH_ISSUES: 'S problémem',
  DISAPPROVED: 'Zamítnuto',
  PENDING_REVIEW: 'Ve schválení',
  PREAPPROVED: 'Předschváleno',
  PENDING_BILLING_INFO: 'Chybí platba',
  COMPLETED: 'Skončilo',
}

export type AdsStatusTone = 'running' | 'paused' | 'problem' | 'ended'

export function adsStatusLabel(status: string | null): string {
  if (!status) return 'Neznámý stav'
  return STATUS_LABELS[status] ?? status.toLowerCase().replace(/_/g, ' ')
}

export function adsStatusTone(status: string | null): AdsStatusTone {
  switch (status) {
    case 'ACTIVE':
    case 'IN_PROCESS':
    case 'PENDING_REVIEW':
    case 'PREAPPROVED':
      return 'running'
    case 'WITH_ISSUES':
    case 'DISAPPROVED':
    case 'PENDING_BILLING_INFO':
      return 'problem'
    case 'ARCHIVED':
    case 'DELETED':
    case 'COMPLETED':
      return 'ended'
    default:
      return 'paused'
  }
}

const OBJECTIVE_LABELS: Record<string, string> = {
  OUTCOME_LEADS: 'Potenciální zákazníci',
  LEAD_GENERATION: 'Potenciální zákazníci',
  OUTCOME_TRAFFIC: 'Návštěvnost',
  LINK_CLICKS: 'Prokliky',
  OUTCOME_ENGAGEMENT: 'Interakce',
  POST_ENGAGEMENT: 'Interakce s příspěvkem',
  OUTCOME_AWARENESS: 'Povědomí',
  REACH: 'Dosah',
  OUTCOME_SALES: 'Prodej',
  CONVERSIONS: 'Konverze',
  MESSAGES: 'Zprávy',
  OUTCOME_APP_PROMOTION: 'Propagace aplikace',
  VIDEO_VIEWS: 'Zhlédnutí videa',
}

export const adsObjectiveLabel = (v: string | null): string => (v ? (OBJECTIVE_LABELS[v] ?? v.toLowerCase().replace(/_/g, ' ')) : '—')

const OPTIMIZATION_LABELS: Record<string, string> = {
  LINK_CLICKS: 'prokliky na odkaz',
  LANDING_PAGE_VIEWS: 'zobrazení cílové stránky',
  LEAD_GENERATION: 'vyplněné formuláře',
  QUALITY_LEAD: 'kvalitní leady',
  OFFSITE_CONVERSIONS: 'konverze na webu',
  REACH: 'dosah',
  IMPRESSIONS: 'zobrazení',
  CONVERSATIONS: 'konverzace',
  POST_ENGAGEMENT: 'interakce',
  THRUPLAY: 'zhlédnutí videa',
}

export const adsOptimizationLabel = (v: string | null): string => (v ? (OPTIMIZATION_LABELS[v] ?? v.toLowerCase().replace(/_/g, ' ')) : '—')

const BID_LABELS: Record<string, string> = {
  LOWEST_COST_WITHOUT_CAP: 'Nejvyšší objem',
  'Highest volume': 'Nejvyšší objem',
  LOWEST_COST_WITH_BID_CAP: 'Strop nabídky',
  COST_CAP: 'Strop ceny za výsledek',
  LOWEST_COST_WITH_MIN_ROAS: 'Minimální návratnost',
}

export const adsBidLabel = (v: string | null): string => (v ? (BID_LABELS[v] ?? v) : '—')

const RESULT_LABELS: Record<string, { one: string; many: string }> = {
  link_click: { one: 'proklik', many: 'prokliky' },
  lead: { one: 'lead', many: 'leady' },
  landing_page_view: { one: 'zobrazení stránky', many: 'zobrazení stránky' },
  reach: { one: 'oslovený člověk', many: 'oslovení lidé' },
  post_engagement: { one: 'interakce', many: 'interakce' },
  messaging_conversation_started_7d: { one: 'konverzace', many: 'konverzace' },
  thruplay: { one: 'zhlédnutí', many: 'zhlédnutí' },
}

export const adsResultLabel = (type: string | null, many = true): string => {
  const l = type ? RESULT_LABELS[type] : null
  return l ? (many ? l.many : l.one) : 'výsledky'
}

// ─── Publikum v lidské řeči ─────────────────────────────────────────────────

type Geo = { countries?: string[]; cities?: { name?: string; radius?: number; distance_unit?: string }[]; regions?: { name?: string }[] }
type Targeting = {
  age_min?: number
  age_max?: number
  genders?: number[]
  geo_locations?: Geo
  flexible_spec?: { interests?: { name?: string }[] }[]
  interests?: { name?: string }[]
  custom_audiences?: { name?: string }[]
  publisher_platforms?: string[]
}

const COUNTRY: Record<string, string> = { CZ: 'Česko', SK: 'Slovensko', DE: 'Německo', AT: 'Rakousko', PL: 'Polsko' }
const PLATFORM: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', messenger: 'Messenger', audience_network: 'Audience Network' }

/**
 * Cílení z Mety jako krátká věta: „25–55 let, Praha + 40 km, zájmy: stavebnictví, Facebook a Instagram".
 * Neznámé části vynechá; prázdné cílení = „Široké publikum".
 */
export function summarizeTargeting(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return 'Široké publikum'
  const t = raw as Targeting
  const parts: string[] = []
  if (t.age_min || t.age_max) parts.push(`${t.age_min ?? 18}–${t.age_max && t.age_max < 65 ? t.age_max : '65+'} let`)
  if (t.genders?.length === 1) parts.push(t.genders[0] === 1 ? 'muži' : 'ženy')
  const geo = t.geo_locations
  if (geo) {
    const places = [
      ...(geo.cities ?? []).map((c) => (c.name ? (c.radius ? `${c.name} + ${c.radius} ${c.distance_unit === 'mile' ? 'mil' : 'km'}` : c.name) : null)),
      ...(geo.regions ?? []).map((r) => r.name ?? null),
      ...(geo.countries ?? []).map((c) => COUNTRY[c] ?? c),
    ].filter((p): p is string => Boolean(p))
    if (places.length) parts.push(places.slice(0, 3).join(', ') + (places.length > 3 ? ` a ${places.length - 3} další` : ''))
  }
  const interests = [...(t.flexible_spec ?? []).flatMap((f) => f.interests ?? []), ...(t.interests ?? [])]
    .map((i) => i.name)
    .filter((n): n is string => Boolean(n))
  if (interests.length) parts.push(`zájmy: ${interests.slice(0, 3).join(', ')}${interests.length > 3 ? ' a další' : ''}`)
  const audiences = (t.custom_audiences ?? []).map((a) => a.name).filter((n): n is string => Boolean(n))
  if (audiences.length) parts.push(`publikum: ${audiences.slice(0, 2).join(', ')}`)
  const platforms = (t.publisher_platforms ?? []).map((p) => PLATFORM[p] ?? p)
  if (platforms.length) parts.push(platforms.length === 1 ? platforms[0] : `${platforms.slice(0, -1).join(', ')} a ${platforms.at(-1)}`)
  return parts.length ? parts.join(', ') : 'Široké publikum'
}

// ─── Kreativa ───────────────────────────────────────────────────────────────

export interface AdsCreative {
  title?: string | null
  body?: string | null
  imageUrl?: string | null
  videoUrl?: string | null
  callToAction?: string | null
  linkUrl?: string | null
  format?: 'image' | 'video' | 'carousel' | null
  /** Parametry, které Meta přidá k odkazu reklamy (UTM, RK06). */
  urlTags?: string | null
}

const CTA_LABELS: Record<string, string> = {
  LEARN_MORE: 'Zjistit víc',
  SIGN_UP: 'Zaregistrovat se',
  CONTACT_US: 'Kontaktujte nás',
  GET_QUOTE: 'Získat nabídku',
  BOOK_TRAVEL: 'Rezervovat',
  BOOK_NOW: 'Rezervovat',
  SEND_MESSAGE: 'Poslat zprávu',
  CALL_NOW: 'Zavolat',
  APPLY_NOW: 'Požádat',
}

export const adsCtaLabel = (v: string | null | undefined): string | null => (v ? (CTA_LABELS[v] ?? v.toLowerCase().replace(/_/g, ' ')) : null)

/** Jen https odkaz se smí vykreslit jako odkaz nebo obrázek (data ze zdroje jsou cizí vstup). */
export const safeHttpsUrl = (v: unknown): string | null => {
  if (typeof v !== 'string' || v.length > 2000) return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/**
 * Hosty, ze kterých smí server stáhnout náhled kreativy (CDN Facebooku
 * a Instagramu). Prohlížeč na ně nesahá: CSP povoluje obrázky jen z vlastní
 * domény, náhled jde přes `/api/ads/nahled/<id>` (RK05, DECISIONS).
 */
export function isMetaImageUrl(v: unknown): boolean {
  const url = safeHttpsUrl(v)
  if (!url) return false
  const host = new URL(url).hostname.toLowerCase()
  return host.endsWith('.fbcdn.net') || host.endsWith('.cdninstagram.com')
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Adresa náhledu reklamy přes náš server; bez obrázku z Mety `null`. */
export function adsPreviewSrc(adId: string | null | undefined, creative: AdsCreative | null | undefined): string | null {
  if (!adId || !UUID_RE.test(adId) || !isMetaImageUrl(creative?.imageUrl)) return null
  return `/api/ads/nahled/${adId}`
}

/** Přímý odkaz do Ads Manageru na položku (u ukázkových dat žádný). */
export function adsManagerHref(accountExt: string, level: AdsLevel, externalId: string): string {
  const act = encodeURIComponent(accountExt.replace(/^act_/, ''))
  const id = encodeURIComponent(externalId)
  const view = level === 'campaign' ? 'campaigns' : level === 'adset' ? 'adsets' : 'ads'
  const param = level === 'campaign' ? 'selected_campaign_ids' : level === 'adset' ? 'selected_adset_ids' : 'selected_ad_ids'
  return `https://adsmanager.facebook.com/adsmanager/manage/${view}?act=${act}&${param}=${id}`
}

/** Parametr panelu v adrese: `campaign:123`. */
export function parseAdsItem(v: unknown): { level: AdsLevel; externalId: string } | null {
  if (typeof v !== 'string') return null
  const m = /^(campaign|adset|ad):([A-Za-z0-9_-]{1,64})$/.exec(v)
  return m && isAdsLevel(m[1]) ? { level: m[1], externalId: m[2] } : null
}

export const adsItemParam = (level: AdsLevel, externalId: string): string => `${level}:${externalId}`
