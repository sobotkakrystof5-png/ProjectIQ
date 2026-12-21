import 'server-only'
import { createHash } from 'crypto'
import { z } from 'zod'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { META_GRAPH_VERSION } from './meta-config'
import { appSecretProof } from './meta-source'
import { redactSourceError } from './sync'
import { FAMILY } from './crm'

/**
 * Conversions API (R-206, RK07, plán oddíl 20): co se s lidmi z reklam stalo
 * v CRM, jde zpátky do Mety, aby reklamy hledaly lidi, kteří se opravdu stanou
 * klienty, ne jen ty, kdo kliknou.
 *
 * - **Vypnuté, dokud ho Kryštof nezapne** v Reklamy › Nastavení (a nepotvrdí,
 *   že je to v ochraně osobních údajů na vizeon.cz). Bez `META_CAPI_DATASET_ID`
 *   a `META_CAPI_TOKEN` se nic neposílá. Token je jiný než ten na čtení
 *   (`ads_read`, D-R4): smí jen posílat události do jedné datové sady.
 * - Jen **vlastní** účty (`owner = 'self'`): CRM je Kryštofovo, klientské
 *   účty platí klient a jeho zákazníky neznáme.
 * - Události: **Lead** (člověk z webu nebo přiřazený ručně; lead z formuláře
 *   Mety Meta zná sama), **Schedule** (první schůzka po leadu), **Purchase**
 *   (zaplacená faktura zakázky, jen CZK, R-049). Jen za posledních 7 dní
 *   (déle Meta nebere) a jen od zapnutí.
 * - E-mail a telefon se zahashují (SHA-256) až při odeslání a **nikde se
 *   neukládají**; `ads_capi_sent` drží jen ID události. Výmaz kontaktu
 *   (R-180) tak nemá co mazat a další události o něm už nevzniknou.
 */

/** Meta bere události nejvýš 7 dní staré. */
export const CAPI_WINDOW_DAYS = 7
/** Lead do 12 měsíců zpátky může ještě přinést schůzku nebo platbu (jako tržby v CRM). */
const LEAD_LOOKBACK_DAYS = 365
/** Meta bere nejvýš 1 000 událostí v jednom požadavku. */
const BATCH = 500
const GRAPH_HOST = 'graph.facebook.com'

export interface CapiConfig {
  datasetId: string
  token: string
  appSecret: string | null
  testCode: string | null
}

export function capiConfig(): CapiConfig | null {
  const datasetId = process.env.META_CAPI_DATASET_ID?.trim()
  const token = process.env.META_CAPI_TOKEN?.trim()
  if (!datasetId || !token || !/^\d{5,30}$/.test(datasetId)) return null
  const testCode = process.env.META_CAPI_TEST_CODE?.trim()
  return {
    datasetId,
    token,
    appSecret: process.env.META_APP_SECRET?.trim() || null,
    testCode: testCode && /^[A-Za-z0-9_-]{1,40}$/.test(testCode) ? testCode : null,
  }
}

export const capiConfigured = (): boolean => capiConfig() !== null

// ─── Zapnutí ────────────────────────────────────────────────────────────────

export interface CapiSetting {
  enabled: boolean
  /** Od kdy se posílá (ISO); události před tím se neposílají. */
  since: string | null
}

export function parseCapiSetting(raw: unknown): CapiSetting {
  if (!raw || typeof raw !== 'object') return { enabled: false, since: null }
  const r = raw as Record<string, unknown>
  const since = typeof r.since === 'string' && !Number.isNaN(Date.parse(r.since)) ? r.since : null
  return { enabled: r.enabled === true && since !== null, since }
}

const ToggleInput = z.discriminatedUnion('enabled', [
  z.object({ enabled: z.literal(true), privacyConfirmed: z.literal(true) }),
  z.object({ enabled: z.literal(false) }),
])

export type CapiToggleResult = { ok: true; message: string } | { ok: false; error: string }

export async function setCapiEnabled(input: unknown, now: Date = new Date()): Promise<CapiToggleResult> {
  const parsed = ToggleInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Nejdřív potvrďte, že je posílání v ochraně osobních údajů.' }
  if (parsed.data.enabled && !capiConfigured()) return { ok: false, error: 'Na serveru chybí přístup ke Conversions API (datová sada a token).' }
  const value = parsed.data.enabled ? { enabled: true, since: now.toISOString() } : { enabled: false, since: null }
  try {
    await adminDb`
      INSERT INTO admin_settings (id, ads_settings) VALUES (true, jsonb_build_object('capi', ${JSON.stringify(value)}::jsonb))
      ON CONFLICT (id) DO UPDATE SET ads_settings = coalesce(admin_settings.ads_settings, '{}'::jsonb) || jsonb_build_object('capi', ${JSON.stringify(value)}::jsonb)`
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: 'Reklamy čekají na nastavení databáze (migrace 188).' }
    throw err
  }
  return {
    ok: true,
    message: parsed.data.enabled
      ? 'Zapnuto. Výsledky z CRM se pošlou do Mety při další synchronizaci, od teď dál.'
      : 'Vypnuto. Do Mety už nic nepůjde.',
  }
}

// ─── Stav pro Nastavení ─────────────────────────────────────────────────────

export interface CapiStatus {
  configured: boolean
  setting: CapiSetting
  sent7d: number
  lastSentAt: string | null
  lastError: string | null
}

export async function loadCapiStatus(): Promise<CapiStatus | null> {
  try {
    const [settings, stats] = await adminDb.batch([
      q`SELECT ads_settings -> 'capi' AS capi FROM admin_settings LIMIT 1`,
      q`SELECT count(*) FILTER (WHERE sent_at > now() - interval '7 days')::int AS sent7d,
               max(sent_at) AS last_sent,
               (SELECT last_error FROM ads_capi_sent WHERE sent_at IS NULL AND last_error IS NOT NULL ORDER BY created_at DESC LIMIT 1) AS last_error
        FROM ads_capi_sent`,
    ])
    const s = stats[0] ?? {}
    return {
      configured: capiConfigured(),
      setting: parseCapiSetting(settings[0]?.capi),
      sent7d: Number(s.sent7d ?? 0),
      lastSentAt: s.last_sent instanceof Date ? s.last_sent.toISOString() : typeof s.last_sent === 'string' ? s.last_sent : null,
      lastError: typeof s.last_error === 'string' ? s.last_error : null,
    }
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}

// ─── Události ───────────────────────────────────────────────────────────────

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex')

/** Normalizace podle Mety: e-mail malými písmeny bez mezer, telefon jen číslice s předvolbou. */
export function hashEmail(email: string | null): string | null {
  const v = email?.trim().toLowerCase()
  return v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? sha256(v) : null
}

export function hashPhone(phone: string | null): string | null {
  const digits = phone?.replace(/\D/g, '') ?? ''
  return digits.length >= 8 && digits.length <= 15 ? sha256(digits) : null
}

export interface CapiCandidate {
  attributionId: string
  accountId: string
  source: 'lead_form' | 'utm' | 'manual'
  capturedAt: Date
  fbclid: string | null
  externalLeadId: string | null
  contactId: string | null
  email: string | null
  phone: string | null
  meetingAt: Date | null
  paid: { id: string; amount: number; currency: string; paidOn: string }[]
}

export interface CapiEvent {
  event_name: 'Lead' | 'Schedule' | 'Purchase'
  event_time: number
  event_id: string
  action_source: 'system_generated'
  user_data: Record<string, string | string[]>
  custom_data: Record<string, string | number>
  /** Jen pro nás (neodesílá se): k jakému účtu událost patří. */
  accountId: string
}

/** Zaplaceno dne `paidOn` → poledne toho dne v Praze, ale nejpozději teď (Meta nebere budoucnost). */
function paidTime(paidOn: string, now: Date): Date {
  const noon = new Date(`${paidOn}T11:00:00Z`)
  return noon.getTime() > now.getTime() ? now : noon
}

export function buildCapiEvents(candidates: readonly CapiCandidate[], opts: { since: Date; now: Date }): CapiEvent[] {
  const from = Math.max(opts.since.getTime(), opts.now.getTime() - CAPI_WINDOW_DAYS * 86_400_000)
  const inWindow = (d: Date) => d.getTime() >= from && d.getTime() <= opts.now.getTime()
  const out: CapiEvent[] = []
  for (const c of candidates) {
    const user: Record<string, string | string[]> = {}
    const em = hashEmail(c.email)
    const ph = hashPhone(c.phone)
    if (em) user.em = [em]
    if (ph) user.ph = [ph]
    if (c.contactId) user.external_id = [sha256(c.contactId)]
    if (c.fbclid && /^[A-Za-z0-9_-]{10,500}$/.test(c.fbclid)) user.fbc = `fb.1.${c.capturedAt.getTime()}.${c.fbclid}`
    if (c.source === 'lead_form' && c.externalLeadId && /^\d{5,30}$/.test(c.externalLeadId)) user.lead_id = c.externalLeadId
    // Bez e-mailu, telefonu, prokliku i ID leadu by Meta událost s nikým nespárovala.
    if (!user.em && !user.ph && !user.fbc && !user.lead_id) continue
    const crm = { event_source: 'crm', lead_event_source: 'ZakazIQ' }
    if (c.source !== 'lead_form' && inWindow(c.capturedAt)) {
      out.push({ event_name: 'Lead', event_time: Math.floor(c.capturedAt.getTime() / 1000), event_id: `zq-lead-${c.attributionId}`, action_source: 'system_generated', user_data: user, custom_data: crm, accountId: c.accountId })
    }
    if (c.meetingAt && inWindow(c.meetingAt)) {
      out.push({ event_name: 'Schedule', event_time: Math.floor(c.meetingAt.getTime() / 1000), event_id: `zq-schedule-${c.attributionId}`, action_source: 'system_generated', user_data: user, custom_data: crm, accountId: c.accountId })
    }
    for (const p of c.paid) {
      if (p.currency !== 'CZK' || !(p.amount > 0)) continue
      const at = paidTime(p.paidOn, opts.now)
      if (!inWindow(at)) continue
      out.push({
        event_name: 'Purchase',
        event_time: Math.floor(at.getTime() / 1000),
        event_id: `zq-purchase-${p.id}`,
        action_source: 'system_generated',
        user_data: user,
        custom_data: { ...crm, value: Math.round(p.amount * 100) / 100, currency: 'CZK' },
        accountId: c.accountId,
      })
    }
  }
  return out
}

/** Kandidáti: poslední přiřazení každého člověka u vlastních účtů za rok, se schůzkou a zaplacenými fakturami (jako CRM v crm.ts). */
function candidatesQuery(paidSince: string): AdminQuery {
  // FAMILY je kus SQL (podle crm.ts), proto text a parametry ručně, ne šablonou q``.
  return {
    text: `
    WITH att AS (
      SELECT a.id, a.account_id, a.source, a.captured_at, a.fbclid, a.external_lead_id, a.client_lead_id, a.web_lead_id,
             coalesce(ct.merged_into, ct.id) AS root
      FROM ads_attributions a
      JOIN ads_accounts acc ON acc.id = a.account_id AND acc.owner = 'self' AND acc.active AND NOT acc.is_demo
      LEFT JOIN client_leads cl ON cl.id = a.client_lead_id
      LEFT JOIN projects wp ON wp.id = a.web_lead_id
      LEFT JOIN contacts ct ON ct.id = coalesce(a.contact_id, cl.contact_id, wp.contact_id)
      WHERE a.captured_at > now() - make_interval(days => $1::int)
    ),
    l AS (
      SELECT DISTINCT ON (coalesce(root::text, id::text)) *
      FROM att ORDER BY coalesce(root::text, id::text), captured_at DESC
    )
    SELECT l.id::text AS attribution_id, l.account_id::text, l.source, l.captured_at, l.fbclid, l.external_lead_id,
           l.root::text AS contact_id, c.email, c.phone,
           (SELECT min(e.created_at) FROM calendar_events e
            WHERE e.created_at >= l.captured_at - interval '1 hour'
              AND coalesce(e.event_type, 'manual') <> 'block'
              AND coalesce(e.appointment_type, 'meeting') <> 'call'
              AND (e.contact_id IN ${FAMILY}
                   OR EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id AND g.removed_at IS NULL AND g.contact_id IN ${FAMILY})
                   OR (l.client_lead_id IS NOT NULL AND e.lead_id = l.client_lead_id)
                   OR (l.web_lead_id IS NOT NULL AND e.project_id = l.web_lead_id))) AS meeting_at,
           (SELECT coalesce(json_agg(json_build_object('id', i.id::text, 'amount', i.amount, 'currency', i.currency, 'paidOn', i.paid_on::text)), '[]'::json)
            FROM invoices i JOIN projects p ON p.id = i.project_id
            WHERE (p.contact_id IN ${FAMILY} OR p.id = l.web_lead_id)
              AND NOT coalesce(p.lead_pending, false)
              AND coalesce(p.project_type, 'client') <> 'personal'
              AND p.created_at >= l.captured_at - interval '1 hour'
              AND i.paid_on IS NOT NULL AND i.paid_on >= $2::date AND i.cancelled_at IS NULL
              AND coalesce(i.direction, 'issued') = 'issued'
              AND i.issued_on <= (l.captured_at + interval '12 months')::date) AS paid
    FROM l LEFT JOIN contacts c ON c.id = l.root`,
    params: [LEAD_LOOKBACK_DAYS, paidSince],
  }
}

const asDate = (v: unknown): Date | null => (v instanceof Date ? v : typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : null)

function mapCandidate(r: AdminRow): CapiCandidate | null {
  const capturedAt = asDate(r.captured_at)
  if (!capturedAt) return null
  const source = r.source === 'lead_form' || r.source === 'utm' || r.source === 'manual' ? r.source : null
  if (!source) return null
  const paidRaw = typeof r.paid === 'string' ? (JSON.parse(r.paid) as unknown) : r.paid
  const paid = Array.isArray(paidRaw)
    ? paidRaw.flatMap((p) => {
        if (!p || typeof p !== 'object') return []
        const x = p as Record<string, unknown>
        return typeof x.id === 'string' && typeof x.paidOn === 'string'
          ? [{ id: x.id, amount: Number(x.amount), currency: String(x.currency), paidOn: x.paidOn.slice(0, 10) }]
          : []
      })
    : []
  return {
    attributionId: String(r.attribution_id),
    accountId: String(r.account_id),
    source,
    capturedAt,
    fbclid: typeof r.fbclid === 'string' ? r.fbclid : null,
    externalLeadId: typeof r.external_lead_id === 'string' ? r.external_lead_id : null,
    contactId: typeof r.contact_id === 'string' ? r.contact_id : null,
    email: typeof r.email === 'string' ? r.email : null,
    phone: typeof r.phone === 'string' ? r.phone : null,
    meetingAt: asDate(r.meeting_at),
    paid,
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>

export interface CapiRunSummary {
  ran: boolean
  skipped?: 'not_configured' | 'disabled'
  sent: number
  failed: number
}

/**
 * Pošle nové události. Běží v hodinové synchronizaci (`syncMetaAccounts`).
 * Selhání nezastaví synchronizaci; chyba se zapíše k událostem (bez tokenu).
 */
export async function sendCapiEvents(opts: { now?: Date; config?: CapiConfig | null; fetch?: Fetch } = {}): Promise<CapiRunSummary> {
  const now = opts.now ?? new Date()
  const config = opts.config === undefined ? capiConfig() : opts.config
  if (!config) return { ran: false, skipped: 'not_configured', sent: 0, failed: 0 }

  let setting: CapiSetting
  try {
    const rows = await adminDb`SELECT ads_settings -> 'capi' AS capi FROM admin_settings LIMIT 1`
    setting = parseCapiSetting(rows[0]?.capi)
  } catch (err) {
    if (isMissingSchema(err)) return { ran: false, skipped: 'disabled', sent: 0, failed: 0 }
    throw err
  }
  if (!setting.enabled || !setting.since) return { ran: false, skipped: 'disabled', sent: 0, failed: 0 }
  const since = new Date(setting.since)
  const paidSince = new Date(Math.max(since.getTime(), now.getTime() - CAPI_WINDOW_DAYS * 86_400_000) - 86_400_000).toISOString().slice(0, 10)

  let rows: AdminRow[]
  try {
    rows = (await adminDb.batch([candidatesQuery(paidSince)]))[0]
  } catch (err) {
    if (isMissingSchema(err)) return { ran: false, skipped: 'disabled', sent: 0, failed: 0 }
    throw err
  }
  const events = buildCapiEvents(rows.map(mapCandidate).filter((c): c is CapiCandidate => c !== null), { since, now })
  if (events.length === 0) return { ran: true, sent: 0, failed: 0 }

  const done = new Set(
    (await adminDb`SELECT event_id FROM ads_capi_sent WHERE event_id = ANY(${events.map((e) => e.event_id)}::text[]) AND sent_at IS NOT NULL`).map((r) =>
      String(r.event_id),
    ),
  )
  const pending = events.filter((e) => !done.has(e.event_id))
  const fetchImpl: Fetch = opts.fetch ?? ((url, init) => fetch(url, init))
  const summary: CapiRunSummary = { ran: true, sent: 0, failed: 0 }

  for (let i = 0; i < pending.length; i += BATCH) {
    const chunk = pending.slice(i, i + BATCH)
    const error = await postEvents(config, chunk, fetchImpl)
    const ids = chunk.map((e) => e.event_id)
    const names = chunk.map((e) => e.event_name)
    const accounts = chunk.map((e) => e.accountId)
    const times = chunk.map((e) => new Date(e.event_time * 1000).toISOString())
    await adminDb`
      INSERT INTO ads_capi_sent (event_id, event_name, account_id, event_time, sent_at, attempts, last_error)
      SELECT x.id, x.name, x.account::uuid, x.at::timestamptz, ${error ? null : now.toISOString()}::timestamptz, 1, ${error}
      FROM unnest(${ids}::text[], ${names}::text[], ${accounts}::text[], ${times}::text[]) AS x(id, name, account, at)
      ON CONFLICT (event_id) DO UPDATE SET
        sent_at = coalesce(ads_capi_sent.sent_at, EXCLUDED.sent_at),
        attempts = ads_capi_sent.attempts + 1,
        last_error = EXCLUDED.last_error`
    if (error) {
      summary.failed += chunk.length
      break
    }
    summary.sent += chunk.length
  }
  return summary
}

/** Jeden požadavek na Metu. Vrátí chybu (bez tokenu), nebo `null`. Token jde v těle, ne v adrese. */
async function postEvents(config: CapiConfig, events: CapiEvent[], fetchImpl: Fetch): Promise<string | null> {
  const body: Record<string, unknown> = {
    data: events.map(({ accountId: _a, ...e }) => {
      void _a
      return e
    }),
    access_token: config.token,
  }
  if (config.appSecret) body.appsecret_proof = appSecretProof(config.token, config.appSecret)
  if (config.testCode) body.test_event_code = config.testCode
  let res: Response
  try {
    res = await fetchImpl(`https://${GRAPH_HOST}/${META_GRAPH_VERSION}/${config.datasetId}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err) {
    return `Meta neodpověděla (${err instanceof Error ? err.name : 'síť'})`
  }
  let json: Record<string, unknown> = {}
  try {
    json = (await res.json()) as Record<string, unknown>
  } catch {
    json = {}
  }
  const err = json.error && typeof json.error === 'object' ? (json.error as Record<string, unknown>) : null
  if (res.ok && !err) return null
  const message = typeof err?.message === 'string' ? err.message : `HTTP ${res.status}`
  // Meta občas vrací token v textu chyby; obecné začernění hlídá tvary tokenů, tady i přesnou hodnotu.
  const text = config.token ? message.split(config.token).join('[skryto]') : message
  return redactSourceError(`Meta událost nepřijala: ${text}`).slice(0, 300)
}
