import 'server-only'
import { createHash, createHmac } from 'crypto'
import { pragueDateTimeToISO } from '@/lib/prague-time'

/**
 * Ecomail API v2 (R-217, docs.ecomail.cz). Jediné místo, které s Ecomailem mluví.
 *
 * - Klíč `ECOMAIL_API_KEY` jde v hlavičce `key`, nikdy do adresy ani do logu.
 *   Klíč je k celému účtu, užší oprávnění Ecomail nenabízí.
 * - Newsletter odsud neposíláme: volání na rozeslání tu schválně není.
 * - Odpovědi se čtou opatrně, chybějící pole nesmí synchronizaci shodit.
 */

const BASE = 'https://api2.ecomailapp.cz'
const TIMEOUT_MS = 15_000
const MAX_RETRY_WAIT_MS = 5_000
/** Pojistka proti nekonečnému stránkování. */
const MAX_PAGES = 200

export class EcomailError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    /** Klíč neplatí nebo na tuhle část nemá právo. */
    readonly auth: boolean,
  ) {
    super(message)
    this.name = 'EcomailError'
  }
}

type Json = Record<string, unknown>
export type EcomailFetch = (url: string, init: RequestInit) => Promise<Response>

export type EcomailList = { id: number; name: string }
export type EcomailMember = { email: string; unsubscribedAt: string | null }
export type EcomailMemberStatus = 'subscribed' | 'unsubscribed' | 'bounced' | 'complained'
export type EcomailCampaign = { id: number; title: string; subject: string | null; sentAt: string | null; recipients: number; archiveUrl: string | null }
export type EcomailAutomation = { id: number; name: string; listId: number | null }
export type EcomailEventType = 'send' | 'open' | 'click' | 'soft_bounce' | 'hard_bounce' | 'unsub' | 'spam'
export type EcomailEvent = { key: string; email: string; type: EcomailEventType; url: string | null; at: string }
export type SubscribeInput = { email: string; website: string | null; source: string; first: boolean }

const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)
export const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : 0
}

/**
 * Čas z Ecomailu na ISO. S `Z` je to UTC; bez pásma pražský čas (v dokumentaci má
 * tentýž kontakt `inserted_at 13:59:21` a `subscribed_at 12:59:21Z`, listopad).
 */
export function ecomailTime(value: unknown): string | null {
  const text = str(value)
  if (!text) return null
  const bare = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/)
  if (bare) {
    const iso = pragueDateTimeToISO(bare[1], bare[2])
    return iso ? new Date(Date.parse(iso) + Number(bare[3] ?? 0) * 1000).toISOString() : null
  }
  const at = Date.parse(text)
  return Number.isFinite(at) ? new Date(at).toISOString() : null
}

const EVENT_TYPES: Record<string, EcomailEventType> = {
  send: 'send',
  open: 'open',
  click: 'click',
  soft_bounce: 'soft_bounce',
  bounce: 'soft_bounce',
  hard_bounce: 'hard_bounce',
  out_of_band: 'hard_bounce',
  unsub: 'unsub',
  spam: 'spam',
  spam_complaint: 'spam',
}

/** Jen webové odkazy; cokoli jiného by šlo vykreslit jako nebezpečný odkaz. */
const webUrl = (v: unknown): string | null => {
  const text = str(v)
  return text && /^https?:\/\//i.test(text) ? text.slice(0, 1000) : null
}

function toEvent(raw: unknown, email: unknown, key: (type: string, at: string, url: string) => string): EcomailEvent | null {
  const row = obj(raw)
  const type = EVENT_TYPES[str(row.event) ?? '']
  const at = ecomailTime(row.occured_at)
  const to = str(email)?.toLowerCase()
  if (!type || !at || !to) return null
  const url = webUrl(row.url)
  return { key: key(type, at, url ?? ''), email: to, type, url, at }
}

export class EcomailClient {
  constructor(
    private readonly key: string,
    private readonly options: { fetch?: EcomailFetch; sleep?: (ms: number) => Promise<void> } = {},
  ) {}

  private async request(method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
    const run = this.options.fetch ?? ((url: string, init: RequestInit) => fetch(url, init))
    const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await run(`${BASE}${path}`, {
          method,
          headers: { key: this.key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
      } catch (err) {
        // Všechna volání jdou opakovat bez škody (zápis kontaktu přepisuje sám sebe).
        if (attempt === 0) {
          await sleep(500)
          continue
        }
        throw new EcomailError(`Ecomail neodpovídá (${err instanceof Error ? err.name : 'chyba'})`, null, false)
      }
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        await sleep(Math.min(Math.max(num(res.headers.get('retry-after')) * 1000, 500), MAX_RETRY_WAIT_MS))
        continue
      }
      const data = await res.json().catch(() => null)
      if (res.ok) return { status: res.status, data }
      if (res.status === 404) return { status: 404, data: null }
      const auth = res.status === 401 || res.status === 403
      // Text odpovědi do chyby nepatří, může nést e-mail člověka.
      throw new EcomailError(auth ? 'Ecomail klíč nepřijal' : `Ecomail vrátil chybu ${res.status}`, res.status, auth)
    }
  }

  // ─── Seznam a oznámení ─────────────────────────────────────────────────────

  async lists(): Promise<EcomailList[]> {
    const { data } = await this.request('GET', '/lists')
    return arr(data).map(obj).filter((l) => num(l.id) > 0).map((l) => ({ id: num(l.id), name: str(l.name) ?? `Seznam ${num(l.id)}` }))
  }

  async createList(name: string, from: { name: string; email: string }): Promise<number> {
    // Potvrzení odběru už proběhlo na webu, druhé by lidi mátlo.
    const { data } = await this.request('POST', '/lists', { name, from_name: from.name, from_email: from.email, reply_to: from.email, double_optin: false })
    const id = num(obj(data).id)
    if (id <= 0) throw new EcomailError('Ecomail nevrátil číslo nového seznamu', null, false)
    return id
  }

  async setWebhook(url: string): Promise<void> {
    await this.request('POST', '/account/settings/webhook', { url })
  }

  async webhook(): Promise<string | null> {
    const { data } = await this.request('GET', '/account/settings/webhook')
    return str(obj(obj(data).webhook).url)
  }

  // ─── Kontakty ──────────────────────────────────────────────────────────────

  /** Volat jen s doloženým souhlasem: `resubscribe` vrátí i člověka, který se dřív odhlásil. */
  async subscribe(listId: number, s: SubscribeInput): Promise<void> {
    const { status } = await this.request('POST', `/lists/${listId}/subscribe`, {
      subscriber_data: { email: s.email, status: 1, source: 'vizeon.cz', custom_fields: { WEB: s.website ?? '', ZDROJ: s.source } },
      skip_confirmation: true,
      update_existing: true,
      resubscribe: true,
      // Uvítací e-mail (když ho Kryštof v Ecomailu nastaví) jen napoprvé.
      trigger_autoresponders: s.first,
      trigger_notification: false,
    })
    if (status === 404) throw new EcomailError('Seznam v Ecomailu neexistuje', 404, false)
  }

  /** 404 = člověk v seznamu není, což je přesně to, co chceme. */
  async unsubscribe(listId: number, email: string): Promise<void> {
    await this.request('DELETE', `/lists/${listId}/unsubscribe`, { email })
  }

  /** Úplný výmaz z účtu (GDPR). */
  async erase(email: string): Promise<void> {
    await this.request('DELETE', `/subscribers/${encodeURIComponent(email)}/delete`)
  }

  /** Přihlášení jsou výchozí stav, ten se neposílá (dokumentace ho mezi filtry neuvádí). */
  async members(listId: number, status: EcomailMemberStatus): Promise<EcomailMember[]> {
    const out: EcomailMember[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { status: code, data } = await this.request('GET', `/lists/${listId}/subscribers?${status === 'subscribed' ? '' : `status=${status}&`}per_page=1000&page=${page}`)
      if (code === 404) throw new EcomailError('Seznam v Ecomailu neexistuje', 404, false)
      const rows = arr(obj(data).data).map(obj)
      for (const r of rows) {
        const email = (str(r.email) ?? str(obj(r.subscriber).email))?.toLowerCase()
        if (email) out.push({ email, unsubscribedAt: ecomailTime(r.unsubscribed_at) })
      }
      if (rows.length === 0 || page * num(obj(data).per_page || 1000) >= num(obj(data).total)) break
    }
    return out
  }

  // ─── Rozesílky ─────────────────────────────────────────────────────────────

  /** Posledních sto odeslaných rozesílek, nejnovější první. */
  async sentCampaigns(): Promise<EcomailCampaign[]> {
    const { data } = await this.request('GET', '/campaigns?per_page=100&sort_by=sent_at&sort_dir=desc')
    return (Array.isArray(data) ? data : arr(obj(data).data))
      .map(obj)
      .filter((c) => num(c.id) > 0)
      .map((c) => ({
        id: num(c.id),
        title: (str(c.title) ?? str(c.subject) ?? `Rozesílka ${num(c.id)}`).slice(0, 300),
        subject: str(c.subject)?.slice(0, 300) ?? null,
        sentAt: ecomailTime(c.sent_at),
        recipients: num(c.recipients),
        archiveUrl: str(c.archive_url)?.startsWith('https://') ? str(c.archive_url) : null,
      }))
      .filter((c) => c.sentAt !== null)
  }

  async campaignStats(id: number): Promise<Json> {
    return obj(obj((await this.request('GET', `/campaigns/${id}/stats`)).data).stats)
  }

  /** Záznam po lidech od nejstaršího. `page` od 1, `last` = poslední stránka. */
  async campaignLog(id: number, page: number): Promise<{ events: EcomailEvent[]; total: number; last: boolean }> {
    const { data } = await this.request('GET', `/campaigns/${id}/log?per_page=100&page=${page}&sort_by=id&sort_dir=asc`)
    const body = obj(data)
    const rows = arr(body.campaign_log).map(obj)
    return {
      events: rows
        .filter((r) => num(r.id) > 0)
        .map((r) => toEvent(r, r.email, () => `c:${num(r.id)}`))
        .filter((e): e is EcomailEvent => e !== null),
      total: num(body.total),
      last: rows.length === 0 || page >= num(body.last_page) || page >= MAX_PAGES,
    }
  }

  // ─── Automatizace ──────────────────────────────────────────────────────────

  async automations(): Promise<EcomailAutomation[]> {
    const { data } = await this.request('GET', '/pipelines')
    return (Array.isArray(data) ? data : arr(obj(data).data))
      .map(obj)
      .filter((p) => num(p.id) > 0)
      .map((p) => ({ id: num(p.id), name: (str(p.name) ?? `Automatizace ${num(p.id)}`).slice(0, 300), listId: num(p.list_id) || null }))
  }

  async automationStats(id: number): Promise<Json> {
    return obj(obj((await this.request('GET', `/pipelines/${id}/stats`)).data).stats)
  }

  async automationLog(id: number, fromDay: string, page: number): Promise<{ events: EcomailEvent[]; last: boolean }> {
    const { data } = await this.request('GET', `/pipelines/${id}/stats-detail?detail=true&per_page=100&page=${page}&from_date=${fromDay}`)
    const body = obj(data)
    const events: EcomailEvent[] = []
    for (const [email, rows] of Object.entries(obj(body.subscribers))) {
      for (const raw of arr(rows)) {
        // Záznam tu nemá číslo, klíč je otisk obsahu. Stejný řádek podruhé se tak nezapíše znovu.
        const e = toEvent(raw, email, (type, at, url) =>
          `a:${createHash('sha256').update([id, email.toLowerCase(), type, at, url, str(obj(raw).action_id) ?? ''].join('|')).digest('hex').slice(0, 40)}`)
        if (e) events.push(e)
      }
    }
    return { events, last: str(body.next_page_url) === null || page >= MAX_PAGES }
  }
}

export function ecomailClient(): EcomailClient | null {
  const key = process.env.ECOMAIL_API_KEY?.trim()
  return key ? new EcomailClient(key) : null
}

/**
 * Tajná část adresy, na kterou Ecomail hlásí, že se něco stalo. Ecomail oznámení
 * nepodepisuje, adresa je proto jediné, co ho ověřuje. Odvozuje se z klíče k API,
 * takže není další tajemství k nastavení a s novým klíčem se změní sama.
 */
export function ecomailHookToken(): string | null {
  const key = process.env.ECOMAIL_API_KEY?.trim()
  return key ? createHmac('sha256', key).update('zakaziq-newsletter-hook').digest('hex') : null
}
