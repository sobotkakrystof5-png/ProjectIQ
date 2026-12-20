import 'server-only'
import { createHmac } from 'crypto'
import { addDays } from '@/lib/ws/time'
import { META_GRAPH_VERSION, type MetaConfig } from './meta-config'
import type { AdsCreative, AdsLevel } from './model'
import type {
  AdsSource,
  SourceAccount,
  SourceAccountListing,
  SourceAd,
  SourceAdset,
  SourceCampaign,
  SourceDailyRow,
  SourceStructure,
} from './source'

/**
 * Zdroj dat z Marketing API Mety (R-205, RK05, plán oddíl 12). Jen čte
 * (`ads_read`, D-R4): žádný požadavek tu nic v Metě nemění, všechno je GET.
 *
 * - Token jde v hlavičce `Authorization`, ne v adrese, a ke každému požadavku
 *   se přidá `appsecret_proof` (HMAC tokenu tajným klíčem aplikace). Adresa
 *   další stránky od Mety se pouští jen na graph.facebook.com a bez tokenu.
 * - Při limitech Mety (kódy 4, 17, 32, 613, 80000–80014) a přechodných chybách
 *   se počká a zkusí znovu, nejvýš třikrát.
 * - Rozpočty vrací Meta v nejmenších jednotkách měny (haléře), útratu
 *   v hlavních (Kč). Převádí se tady, ven jdou vždy hlavní jednotky.
 */

const GRAPH_HOST = 'graph.facebook.com'
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014])
const RETRY_DELAYS_MS = [2_000, 6_000]
const MAX_PAGES = 25
const PAGE_LIMIT = 200
const REQUEST_TIMEOUT_MS = 20_000

/** Měny, které Meta počítá bez setin (currency offset 1). */
const ZERO_DECIMAL = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'])

/** Chyba z Mety. `auth` = token neplatí nebo vypršel (kód 190), pomůže jen nový token. */
export class MetaApiError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly auth: boolean,
  ) {
    super(message)
    this.name = 'MetaApiError'
  }
}

type Json = Record<string, unknown>
type Fetch = (url: string, init: RequestInit) => Promise<Response>

export interface MetaSourceOptions {
  fetch?: Fetch
  sleep?: (ms: number) => Promise<void>
  version?: string
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : 0
}
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** `act_123` i `123` → `123` (v databázi se ukládá bez předpony). */
export const metaAccountId = (ext: string): string => ext.replace(/^act_/, '')

/** Rozpočet z nejmenších jednotek měny (řetězec od Mety) na hlavní; nula a nic = `null`. */
export function metaBudget(value: unknown, currency: string): number | null {
  const n = num(value)
  if (n <= 0) return null
  return ZERO_DECIMAL.has(currency) ? n : Math.round(n) / 100
}

export function appSecretProof(token: string, appSecret: string): string {
  return createHmac('sha256', appSecret).update(token).digest('hex')
}

// ─── Výsledky a leady z pole `actions` ──────────────────────────────────────

/** Typ výsledku podle cíle optimalizace sady (u kampaně podle cíle kampaně). */
const RESULT_BY_GOAL: Record<string, string> = {
  LINK_CLICKS: 'link_click',
  LANDING_PAGE_VIEWS: 'landing_page_view',
  LEAD_GENERATION: 'lead',
  QUALITY_LEAD: 'lead',
  OFFSITE_CONVERSIONS: 'lead',
  REACH: 'reach',
  POST_ENGAGEMENT: 'post_engagement',
  CONVERSATIONS: 'messaging_conversation_started_7d',
  THRUPLAY: 'thruplay',
}
const RESULT_BY_OBJECTIVE: Record<string, string> = {
  OUTCOME_LEADS: 'lead',
  LEAD_GENERATION: 'lead',
  OUTCOME_TRAFFIC: 'link_click',
  LINK_CLICKS: 'link_click',
  OUTCOME_ENGAGEMENT: 'post_engagement',
  POST_ENGAGEMENT: 'post_engagement',
  OUTCOME_AWARENESS: 'reach',
  REACH: 'reach',
  MESSAGES: 'messaging_conversation_started_7d',
  VIDEO_VIEWS: 'thruplay',
}
/** Kde v `actions` hledat výsledek daného typu (první nalezený vyhrává). */
const ACTION_KEYS: Record<string, string[]> = {
  link_click: ['link_click'],
  landing_page_view: ['landing_page_view', 'omni_landing_page_view'],
  lead: ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'],
  post_engagement: ['post_engagement'],
  messaging_conversation_started_7d: ['onsite_conversion.messaging_conversation_started_7d'],
  thruplay: ['video_thruplay_watched_actions', 'video_view'],
}
const LEAD_KEYS = ACTION_KEYS.lead

export function metaResultType(goal: unknown, objective: unknown): string | null {
  return (typeof goal === 'string' && RESULT_BY_GOAL[goal]) || (typeof objective === 'string' && RESULT_BY_OBJECTIVE[objective]) || null
}

function actionValue(actions: unknown, keys: readonly string[]): number {
  const list = arr(actions).map(obj)
  for (const key of keys) {
    const hit = list.find((a) => a.action_type === key)
    if (hit) return Math.round(num(hit.value))
  }
  return 0
}

/** Jeden řádek insights z Mety → denní řádek zdroje. */
export function mapInsightRow(level: AdsLevel, raw: Json): SourceDailyRow | null {
  const externalId = str(level === 'campaign' ? raw.campaign_id : level === 'adset' ? raw.adset_id : raw.ad_id)
  const day = str(raw.date_start)
  if (!externalId || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const resultType = metaResultType(raw.optimization_goal, raw.objective)
  const reach = Math.round(num(raw.reach))
  const linkClicks = Math.round(num(raw.inline_link_clicks))
  const results =
    resultType === 'reach' ? reach : resultType === 'thruplay' ? actionValue(raw.video_thruplay_watched_actions, ['video_view']) : resultType ? actionValue(raw.actions, ACTION_KEYS[resultType] ?? []) : 0
  const frequency = num(raw.frequency)
  return {
    level,
    externalId,
    day,
    spend: Math.round(num(raw.spend) * 100) / 100,
    impressions: Math.round(num(raw.impressions)),
    reach,
    clicks: Math.round(num(raw.clicks)),
    linkClicks,
    results: resultType === 'link_click' && results === 0 ? linkClicks : results,
    resultType,
    leads: actionValue(raw.actions, LEAD_KEYS),
    frequency: frequency > 0 ? Math.round(frequency * 1000) / 1000 : null,
  }
}

// ─── Kreativa ───────────────────────────────────────────────────────────────

/** Kreativa z Mety do tvaru aplikace. Text bere z kreativy, chybí-li, z `object_story_spec`. */
export function mapCreative(raw: Json, bigThumbnail?: string | null): AdsCreative {
  const spec = obj(raw.object_story_spec)
  const link = obj(spec.link_data)
  const video = obj(spec.video_data)
  const cta = obj(link.call_to_action ?? video.call_to_action)
  const isVideo = raw.object_type === 'VIDEO' || Boolean(str(raw.video_id)) || Object.keys(video).length > 0
  const isCarousel = arr(link.child_attachments).length > 1
  return {
    title: str(raw.title) ?? str(link.name) ?? str(video.title),
    body: str(raw.body) ?? str(link.message) ?? str(video.message),
    imageUrl: str(raw.image_url) ?? bigThumbnail ?? str(raw.thumbnail_url) ?? str(link.picture) ?? str(video.image_url),
    videoUrl: null,
    callToAction: str(raw.call_to_action_type) ?? str(cta.type),
    linkUrl: str(raw.link_url) ?? str(link.link) ?? str(obj(cta.value).link),
    format: isCarousel ? 'carousel' : isVideo ? 'video' : 'image',
    urlTags: str(raw.url_tags),
  }
}

const ACCOUNT_PROBLEMS: Record<number, string> = {
  2: 'Účet je zablokovaný',
  3: 'Účet má nezaplacenou útratu',
  7: 'Účet čeká na kontrolu rizika',
  8: 'Účet čeká na vyrovnání',
  9: 'Účet je v prodloužené lhůtě',
  100: 'Účet čeká na uzavření',
  101: 'Účet je uzavřený',
}

// ─── Leady z formulářů (Lead Ads, RK06) ─────────────────────────────────────

/** Lead z formuláře Mety. Odpovědi jsou nedůvěryhodný text, `fields` jsou ořezané. */
export interface MetaLead {
  id: string
  createdTime: string | null
  adId: string | null
  adsetId: string | null
  campaignId: string | null
  formId: string | null
  isOrganic: boolean
  /** Odpovědi: název pole → hodnota (víc hodnot spojených čárkou). */
  fields: Record<string, string>
}

const LEAD_FIELDS = 'id,created_time,ad_id,adset_id,campaign_id,form_id,is_organic,field_data'
const MAX_LEAD_FIELDS = 30

export function mapMetaLead(raw: Json): MetaLead | null {
  const id = str(raw.id)
  if (!id || !/^\d{1,32}$/.test(id)) return null
  const fields: Record<string, string> = {}
  for (const f of arr(raw.field_data).map(obj).slice(0, MAX_LEAD_FIELDS)) {
    const name = str(f.name)?.slice(0, 80)
    const values = arr(f.values).filter((v): v is string => typeof v === 'string')
    if (name && values.length > 0) fields[name] = values.join(', ').slice(0, 1000)
  }
  const idOf = (v: unknown): string | null => {
    const s = typeof v === 'number' ? String(v) : str(v)
    return s && /^\d{1,32}$/.test(s) ? s : null
  }
  return {
    id,
    createdTime: str(raw.created_time),
    adId: idOf(raw.ad_id),
    adsetId: idOf(raw.adset_id),
    campaignId: idOf(raw.campaign_id),
    formId: idOf(raw.form_id),
    isOrganic: raw.is_organic === true,
    fields,
  }
}

// ─── Zdroj ──────────────────────────────────────────────────────────────────

export class MetaApiSource implements AdsSource {
  readonly kind = 'meta' as const
  private readonly fetchImpl: Fetch
  private readonly sleep: (ms: number) => Promise<void>
  private readonly version: string
  private readonly proof: string
  /** Měna účtu pro převod rozpočtů (načte se s účtem). */
  private readonly currencies = new Map<string, string>()

  constructor(
    private readonly config: MetaConfig,
    options: MetaSourceOptions = {},
  ) {
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init))
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.version = options.version ?? META_GRAPH_VERSION
    this.proof = appSecretProof(config.token, config.appSecret)
  }

  private url(path: string, params: Record<string, string>): string {
    const u = new URL(`https://${GRAPH_HOST}/${this.version}/${path.replace(/^\//, '')}`)
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
    u.searchParams.set('appsecret_proof', this.proof)
    return u.toString()
  }

  /** Adresa další stránky od Mety: jen náš host, bez tokenu v adrese, s naším `appsecret_proof`. */
  private nextUrl(next: unknown): string | null {
    if (typeof next !== 'string') return null
    let u: URL
    try {
      u = new URL(next)
    } catch {
      return null
    }
    if (u.protocol !== 'https:' || u.hostname !== GRAPH_HOST) return null
    u.searchParams.delete('access_token')
    u.searchParams.set('appsecret_proof', this.proof)
    return u.toString()
  }

  private async request(url: string): Promise<Json> {
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await this.fetchImpl(url, {
          method: 'GET',
          headers: { Authorization: `Bearer ${this.config.token}`, Accept: 'application/json' },
          cache: 'no-store',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
      } catch (err) {
        if (attempt < RETRY_DELAYS_MS.length) {
          await this.sleep(RETRY_DELAYS_MS[attempt])
          continue
        }
        throw new MetaApiError(`Meta neodpověděla (${err instanceof Error ? err.name : 'síť'})`, null, false)
      }
      let body: Json
      try {
        body = obj(await res.json())
      } catch {
        body = {}
      }
      const error = obj(body.error)
      if (res.ok && Object.keys(error).length === 0) return body

      const code = typeof error.code === 'number' ? error.code : null
      const transient = error.is_transient === true || res.status >= 500 || (code !== null && RATE_LIMIT_CODES.has(code))
      if (transient && attempt < RETRY_DELAYS_MS.length) {
        await this.sleep(RETRY_DELAYS_MS[attempt])
        continue
      }
      const auth = code === 190 || res.status === 401
      const message = str(error.message) ?? `HTTP ${res.status}`
      throw new MetaApiError(`Meta: ${message}${code !== null ? ` (kód ${code})` : ''}`, code, auth)
    }
  }

  private get(path: string, params: Record<string, string> = {}): Promise<Json> {
    return this.request(this.url(path, params))
  }

  /** Všechny stránky hrany (`data` + `paging.next`), nejvýš `MAX_PAGES`. */
  private async getAll(path: string, params: Record<string, string>): Promise<Json[]> {
    const out: Json[] = []
    let url: string | null = this.url(path, { limit: String(PAGE_LIMIT), ...params })
    for (let page = 0; url && page < MAX_PAGES; page++) {
      const body = await this.request(url)
      out.push(...arr(body.data).map(obj))
      url = this.nextUrl(obj(body.paging).next)
    }
    return out
  }

  private mapAccount(raw: Json): SourceAccount {
    const externalId = metaAccountId(str(raw.account_id) ?? str(raw.id) ?? '')
    const currency = (str(raw.currency) ?? 'CZK').toUpperCase()
    this.currencies.set(externalId, currency)
    return {
      externalId,
      name: str(raw.name) ?? `Reklamní účet ${externalId}`,
      currency,
      timezone: str(raw.timezone_name) ?? 'Europe/Prague',
    }
  }

  async listAccounts(): Promise<SourceAccountListing[]> {
    const rows = await this.getAll('me/adaccounts', { fields: 'account_id,name,currency,timezone_name,account_status,business{name}' })
    return rows.map((r) => ({
      ...this.mapAccount(r),
      problem: ACCOUNT_PROBLEMS[num(r.account_status)] ?? null,
      businessName: str(obj(r.business).name),
    }))
  }

  async getAccount(accountExternalId: string): Promise<SourceAccount> {
    const raw = await this.get(`act_${metaAccountId(accountExternalId)}`, { fields: 'account_id,name,currency,timezone_name' })
    return this.mapAccount(raw)
  }

  private async currencyOf(ext: string): Promise<string> {
    const id = metaAccountId(ext)
    return this.currencies.get(id) ?? (await this.getAccount(id)).currency
  }

  async fetchStructure(accountExternalId: string): Promise<SourceStructure> {
    const id = metaAccountId(accountExternalId)
    const currency = await this.currencyOf(id)
    const [campaigns, adsets, ads] = await Promise.all([
      this.getAll(`act_${id}/campaigns`, {
        fields: 'id,name,objective,status,effective_status,daily_budget,lifetime_budget,bid_strategy,start_time,stop_time,created_time',
      }),
      this.getAll(`act_${id}/adsets`, {
        fields: 'id,name,campaign_id,status,effective_status,optimization_goal,daily_budget,lifetime_budget,targeting,start_time,end_time',
      }),
      this.getAll(`act_${id}/ads`, {
        fields:
          'id,name,adset_id,status,effective_status,creative{id,object_type,title,body,image_url,thumbnail_url,video_id,call_to_action_type,link_url,url_tags,object_story_spec}',
      }),
    ])
    const thumbs = await this.bigThumbnails(ads.map((a) => obj(a.creative)))
    return {
      campaigns: campaigns.map(
        (c): SourceCampaign => ({
          externalId: String(c.id),
          name: str(c.name) ?? String(c.id),
          objective: str(c.objective),
          status: str(c.status),
          effectiveStatus: str(c.effective_status),
          dailyBudget: metaBudget(c.daily_budget, currency),
          lifetimeBudget: metaBudget(c.lifetime_budget, currency),
          bidStrategy: str(c.bid_strategy),
          startAt: str(c.start_time),
          stopAt: str(c.stop_time),
          createdAt: str(c.created_time),
        }),
      ),
      adsets: adsets.map(
        (s): SourceAdset => ({
          externalId: String(s.id),
          campaignExternalId: String(s.campaign_id),
          name: str(s.name) ?? String(s.id),
          status: str(s.status),
          effectiveStatus: str(s.effective_status),
          optimizationGoal: str(s.optimization_goal),
          dailyBudget: metaBudget(s.daily_budget, currency),
          lifetimeBudget: metaBudget(s.lifetime_budget, currency),
          targeting: obj(s.targeting),
          startAt: str(s.start_time),
          stopAt: str(s.end_time),
        }),
      ),
      ads: ads.map((a): SourceAd => {
        const creative = obj(a.creative)
        return {
          externalId: String(a.id),
          adsetExternalId: String(a.adset_id),
          name: str(a.name) ?? String(a.id),
          status: str(a.status),
          effectiveStatus: str(a.effective_status),
          creative: mapCreative(creative, thumbs.get(String(creative.id)) ?? null),
        }
      }),
    }
  }

  /**
   * Výchozí náhled kreativy je 64 × 64 px. Větší se dá vyžádat jen u čtení
   * kreativy samotné, proto jeden dotaz na všechny kreativy bez obrázku
   * (`?ids=`). Když selže, zůstane malý náhled: synchronizace kvůli němu
   * nepadá.
   */
  private async bigThumbnails(creatives: Json[]): Promise<Map<string, string>> {
    const ids = [...new Set(creatives.filter((c) => !str(c.image_url) && str(c.id)).map((c) => String(c.id)))]
    const out = new Map<string, string>()
    for (let i = 0; i < ids.length; i += 50) {
      try {
        const body = await this.get('', { ids: ids.slice(i, i + 50).join(','), fields: 'thumbnail_url', thumbnail_width: '600', thumbnail_height: '600' })
        for (const [id, value] of Object.entries(body)) {
          const url = str(obj(value).thumbnail_url)
          if (url) out.set(id, url)
        }
      } catch (err) {
        console.warn('[reklamy] větší náhledy kreativ se nenačetly', err instanceof MetaApiError ? err.code : 'chyba')
      }
    }
    return out
  }

  async fetchInsights(accountExternalId: string, from: string, to: string): Promise<SourceDailyRow[]> {
    const id = metaAccountId(accountExternalId)
    const levels: AdsLevel[] = ['campaign', 'adset', 'ad']
    const idField = { campaign: 'campaign_id', adset: 'campaign_id,adset_id', ad: 'campaign_id,adset_id,ad_id' } as const
    const out: SourceDailyRow[] = []
    // Úroveň po úrovni: tři souběžné dotazy na insights rychle vyčerpají limit účtu.
    for (const level of levels) {
      const rows = await this.getAll(`act_${id}/insights`, {
        level,
        time_increment: '1',
        time_range: JSON.stringify({ since: from, until: to }),
        use_unified_attribution_setting: 'true',
        fields: `${idField[level]},date_start,objective,optimization_goal,spend,impressions,reach,clicks,inline_link_clicks,frequency,actions,video_thruplay_watched_actions`,
      })
      for (const r of rows) {
        const row = mapInsightRow(level, r)
        if (row) out.push(row)
      }
    }
    return out
  }

  async fetchRecentFrequency(accountExternalId: string, today?: string): Promise<Record<string, number>> {
    const id = metaAccountId(accountExternalId)
    const params: Record<string, string> = { level: 'ad', fields: 'ad_id,frequency' }
    if (today) params.time_range = JSON.stringify({ since: addDays(today, -6), until: today })
    else params.date_preset = 'last_7d'
    const rows = await this.getAll(`act_${id}/insights`, params)
    const out: Record<string, number> = {}
    for (const r of rows) {
      const ad = str(r.ad_id)
      const f = num(r.frequency)
      if (ad && f > 0) out[ad] = Math.round(f * 1000) / 1000
    }
    return out
  }

  /** Jeden lead z formuláře podle `leadgen_id` (webhook). Potřebuje oprávnění `leads_retrieval`. */
  async fetchLead(leadgenId: string): Promise<MetaLead | null> {
    if (!/^\d{1,32}$/.test(leadgenId)) return null
    return mapMetaLead(await this.get(leadgenId, { fields: LEAD_FIELDS }))
  }

  /** Leady reklamy od času `sinceUnix` (pojistka, kdyby webhook nedorazil). */
  async fetchAdLeads(adId: string, sinceUnix: number): Promise<MetaLead[]> {
    if (!/^\d{1,32}$/.test(adId)) return []
    const rows = await this.getAll(`${adId}/leads`, {
      fields: LEAD_FIELDS,
      filtering: JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: Math.floor(sinceUnix) }]),
    })
    return rows.map(mapMetaLead).filter((l): l is MetaLead => l !== null)
  }
}
