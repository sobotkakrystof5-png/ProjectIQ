import 'server-only'
import { createHmac, randomUUID, timingSafeEqual } from 'crypto'
import { z } from 'zod'
import { adminDb } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { createNotification } from '@/lib/notifications'
import { addDays, pragueToday } from '@/lib/ws/time'
import type { MetaLead } from './meta-source'
import { redactSourceError } from './sync'

/**
 * Leady z formulářů Mety (Lead Ads) → Kontakty a Hovory (R-206, RK06, plán
 * oddíl 8, zdroj 1, a oddíl 13).
 *
 * - Webhook `POST /api/public/reklamy/meta-leady` přinese jen `leadgen_id`;
 *   odpovědi se dočtou z Graph API (`leads_retrieval`). Podpis
 *   `X-Hub-Signature-256` = HMAC-SHA256 těla tajným klíčem aplikace.
 * - Hodinová synchronizace leady reklam za poslední 3 dny dotáhne znovu
 *   (pojistka, kdyby webhook nedorazil nebo nebyl nastavený).
 * - Idempotence podle `leadgen_id`: přiřazení s `external_lead_id` vznikne
 *   jednou (unikátní index z migrace 188) a řádek v Hovorech jen spolu s ním,
 *   v jednom příkazu. Druhé doručení nic nezdvojí.
 * - Údaje z formuláře nikdo neověřil: existujícímu kontaktu se nic nedoplní
 *   (`fillMissing: false`, stejně jako poptávka z webu, R-158).
 */

// ─── Podpis a tvar webhooku ─────────────────────────────────────────────────

/** Ověří `X-Hub-Signature-256: sha256=<hex>` proti tělu požadavku přesně tak, jak přišlo. */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim())
  if (!m) return false
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest()
  const got = Buffer.from(m[1], 'hex')
  return got.length === expected.length && timingSafeEqual(got, expected)
}

/** Ověřovací token webhooku (GET při přihlášení odběru) porovnaný v konstantním čase. */
export function verifyToken(given: string | null, expected: string | undefined): boolean {
  if (!given || !expected) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const idish = z.union([z.string().regex(/^\d{1,32}$/), z.number().int().nonnegative().transform(String)])

const leadgenChange = z.object({
  field: z.string().max(40),
  value: z
    .object({
      leadgen_id: idish,
      page_id: idish.optional(),
      form_id: idish.optional(),
      ad_id: idish.optional(),
      adgroup_id: idish.optional(),
      created_time: z.number().optional(),
    })
    .passthrough(),
})

export const leadgenWebhookSchema = z.object({
  object: z.string().max(40),
  entry: z
    .array(
      z.object({
        id: idish.optional(),
        time: z.number().optional(),
        changes: z.array(z.unknown()).max(100).default([]),
      }),
    )
    .max(50),
})

/** `leadgen_id` z těla webhooku (jen pole `leadgen`, bez opakování), nejvýš `max`. */
export function leadgenIdsFrom(payload: unknown, max = 50): string[] {
  const parsed = leadgenWebhookSchema.safeParse(payload)
  if (!parsed.success || parsed.data.object !== 'page') return []
  const ids = new Set<string>()
  for (const entry of parsed.data.entry) {
    for (const raw of entry.changes) {
      const change = leadgenChange.safeParse(raw)
      if (change.success && change.data.field === 'leadgen') ids.add(change.data.value.leadgen_id)
      if (ids.size >= max) return [...ids]
    }
  }
  return [...ids]
}

// ─── Odpovědi z formuláře ───────────────────────────────────────────────────

export interface MetaLeadContact {
  name: string | null
  company: string | null
  email: string | null
  phone: string | null
  /** Ostatní odpovědi (vlastní otázky formuláře) pro poznámku v Hovorech. */
  answers: Array<{ question: string; answer: string }>
}

const KNOWN: Record<string, keyof Omit<MetaLeadContact, 'answers'> | 'first' | 'last'> = {
  full_name: 'name',
  name: 'name',
  first_name: 'first',
  last_name: 'last',
  email: 'email',
  work_email: 'email',
  phone_number: 'phone',
  phone: 'phone',
  work_phone_number: 'phone',
  company_name: 'company',
  company: 'company',
}

// eslint-disable-next-line no-control-regex
const tidy = (v: string, max: number): string => v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

/** Odpovědi formuláře → kontakt a ostatní odpovědi. Název otázky čitelněji (podtržítka pryč). */
export function leadContactFrom(fields: Record<string, string>): MetaLeadContact {
  const out: MetaLeadContact = { name: null, company: null, email: null, phone: null, answers: [] }
  let first: string | null = null
  let last: string | null = null
  for (const [key, rawValue] of Object.entries(fields)) {
    const value = tidy(rawValue, 500)
    if (value === '') continue
    const role = KNOWN[key.toLowerCase()]
    if (role === 'first') first = value.slice(0, 100)
    else if (role === 'last') last = value.slice(0, 100)
    else if (role === 'email') out.email ??= value.slice(0, 254)
    else if (role === 'phone') out.phone ??= value.slice(0, 40)
    else if (role === 'name') out.name ??= value.slice(0, 200)
    else if (role === 'company') out.company ??= value.slice(0, 200)
    else out.answers.push({ question: tidy(key.replace(/_/g, ' '), 120), answer: value })
  }
  if (!out.name && (first || last)) out.name = [first, last].filter(Boolean).join(' ')
  return out
}

/** Poznámka do Hovorů: odkud lead je a co ve formuláři napsal. */
export function leadNote(p: { when: Date; campaign: string | null; ad: string | null; answers: MetaLeadContact['answers'] }): string {
  const day = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' }).format(p.when)
  const from = [p.campaign ? `kampaň „${p.campaign}"` : null, p.ad ? `reklama „${p.ad}"` : null].filter(Boolean).join(', ')
  const head = `Lead z formuláře Mety (${day})${from ? `: ${from}` : ''}`
  const answers = p.answers.map((a) => `${a.question}: ${a.answer}`).join('\n')
  return [head, answers || null].filter(Boolean).join('\n\n').slice(0, 4000)
}

// ─── Zápis ──────────────────────────────────────────────────────────────────

export type IngestResult = { status: 'created'; leadId: string; name: string; campaign: string | null } | { status: 'duplicate' }

/**
 * Lead → kontakt, řádek v Hovorech (warm, „Zavolat — lead z reklamy" na dnešek)
 * a přiřazení k reklamě. Chyba databáze vyletí (webhook pak vrátí 500 a Meta
 * doručení zopakuje; idempotence zajistí, že se nic nezdvojí).
 */
export async function ingestMetaLead(lead: MetaLead, options: { now?: Date } = {}): Promise<IngestResult> {
  const now = options.now ?? new Date()
  const [info] = await adminDb<{
    dup: boolean
    account_id: string | null
    campaign_ext: string | null
    adset_ext: string | null
    ad_ext: string | null
    campaign_name: string | null
    ad_name: string | null
  }>`
    SELECT EXISTS (SELECT 1 FROM ads_attributions WHERE external_lead_id = ${lead.id}) AS dup,
           coalesce(ad.account_id, camp.account_id)::text AS account_id,
           coalesce(ad.campaign_ext, camp.campaign_ext, ${lead.campaignId}::text) AS campaign_ext,
           coalesce(ad.adset_ext, ${lead.adsetId}::text) AS adset_ext,
           coalesce(ad.ad_ext, ${lead.adId}::text) AS ad_ext,
           coalesce(ad.campaign_name, camp.campaign_name) AS campaign_name, ad.ad_name
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (
      SELECT a.id AS account_id, c.external_id AS campaign_ext, s.external_id AS adset_ext, d.external_id AS ad_ext,
             c.name AS campaign_name, d.name AS ad_name
      FROM ads_ads d JOIN ads_adsets s ON s.id = d.adset_id JOIN ads_campaigns c ON c.id = s.campaign_id
      JOIN ads_accounts a ON a.id = d.account_id
      WHERE ${lead.adId}::text IS NOT NULL AND d.external_id = ${lead.adId}::text
      ORDER BY a.is_demo LIMIT 1
    ) ad ON true
    LEFT JOIN LATERAL (
      SELECT a.id AS account_id, c.external_id AS campaign_ext, c.name AS campaign_name
      FROM ads_campaigns c JOIN ads_accounts a ON a.id = c.account_id
      WHERE ${lead.campaignId}::text IS NOT NULL AND c.external_id = ${lead.campaignId}::text
      ORDER BY a.is_demo LIMIT 1
    ) camp ON true`
  if (info?.dup) return { status: 'duplicate' }

  const contact = leadContactFrom(lead.fields)
  const created = lead.createdTime && !Number.isNaN(Date.parse(lead.createdTime)) ? new Date(lead.createdTime) : now
  const contactId = await ensureContact({
    name: contact.name,
    company: contact.company,
    email: contact.email,
    phone: contact.phone,
    source: 'reklama',
    seenAt: created.toISOString(),
    fillMissing: false,
  })
  const name = contact.company ?? contact.name ?? contact.email ?? contact.phone ?? 'Lead z formuláře Mety'
  const leadId = randomUUID()
  const note = leadNote({ when: created, campaign: info?.campaign_name ?? null, ad: info?.ad_name ?? null, answers: contact.answers })

  const rows = await adminDb`
    WITH att AS (
      INSERT INTO ads_attributions (account_id, contact_id, client_lead_id, campaign_ext, adset_ext, ad_ext, source, external_lead_id, captured_at)
      VALUES (${info?.account_id ?? null}::uuid, ${contactId}::uuid, ${leadId}::uuid, ${info?.campaign_ext ?? null}, ${info?.adset_ext ?? null},
              ${info?.ad_ext ?? null}, 'lead_form', ${lead.id}, ${created.toISOString()}::timestamptz)
      ON CONFLICT (external_lead_id) WHERE external_lead_id IS NOT NULL DO NOTHING
      RETURNING id
    )
    INSERT INTO client_leads (id, company_name, contact_name, phone, email, lead_status, next_action, next_action_date, next_action_type, notes, contact_id)
    SELECT ${leadId}::uuid, ${name.slice(0, 200)}, ${contact.company ? contact.name : null}, ${contact.phone}, ${contact.email}, 'warm',
           'Zavolat — lead z reklamy', ${pragueToday(now)}::date, 'call', ${note}, ${contactId}::uuid
    FROM att
    RETURNING id::text`
  if (rows.length === 0) return { status: 'duplicate' }
  return { status: 'created', leadId, name, campaign: info?.campaign_name ?? null }
}

/** Upozornění do zvonku o novém leadu. Nikdy nevyhazuje (`createNotification` chyby chytá sama). */
export async function notifyAdsLead(r: { name: string; campaign: string | null }): Promise<void> {
  await createNotification({
    type: 'ads_lead',
    title: `Lead z reklamy — ${r.name}`.slice(0, 200),
    body: `${r.campaign ? `${r.campaign}. ` : ''}Je v Hovorech, zavolejte ideálně do hodiny.`,
    link: '/dashboard/calls',
  })
}

// ─── Pojistka: dotažení leadů při synchronizaci ─────────────────────────────

export const ADS_LEAD_PULL_DAYS = 3
const MAX_ADS_TO_PULL = 20

export interface LeadPullSource {
  fetchAdLeads?(adId: string, sinceUnix: number): Promise<MetaLead[]>
}

export interface LeadPullResult {
  created: number
  /** Chyba Mety (typicky chybí oprávnění `leads_retrieval`), bez tokenu. */
  error: string | null
}

/**
 * Leady reklam účtu, které za poslední 3 dny podle Mety nějaký lead měly.
 * Co už je uložené (webhook), se přeskočí. Chyba jedné reklamy ukončí běh
 * (bývá to chybějící oprávnění), synchronizaci ale neshodí.
 */
export async function pullRecentMetaLeads(source: LeadPullSource, accountId: string, now: Date = new Date()): Promise<LeadPullResult> {
  if (!source.fetchAdLeads) return { created: 0, error: null }
  const since = addDays(pragueToday(now), -(ADS_LEAD_PULL_DAYS - 1))
  const ads = await adminDb<{ external_id: string }>`
    SELECT external_id FROM ads_insights_daily
    WHERE account_id = ${accountId}::uuid AND level = 'ad' AND day >= ${since}::date AND leads > 0
    GROUP BY external_id ORDER BY max(day) DESC LIMIT ${MAX_ADS_TO_PULL}`
  const sinceUnix = Math.floor(now.getTime() / 1000) - ADS_LEAD_PULL_DAYS * 86_400
  let created = 0
  for (const ad of ads) {
    let leads: MetaLead[]
    try {
      leads = await source.fetchAdLeads(ad.external_id, sinceUnix)
    } catch (err) {
      const message = err instanceof Error ? redactSourceError(err.message).slice(0, 200) : 'chyba'
      return { created, error: message }
    }
    for (const lead of leads) {
      const r = await ingestMetaLead(lead, { now })
      if (r.status === 'created') {
        created++
        await notifyAdsLead(r)
      }
    }
  }
  return { created, error: null }
}

// ─── Webhook ────────────────────────────────────────────────────────────────

export const MAX_LEADS_PER_WEBHOOK = 20

export interface LeadgenWebhookDeps {
  appSecret: string
  source: { fetchLead(leadgenId: string): Promise<MetaLead | null> }
  now?: Date
}

export interface LeadgenWebhookResult {
  /** 200 = vše uložené nebo už dřív, 401 = špatný podpis, 400 = vadné tělo, 500 = Meta to má zkusit znovu. */
  status: 200 | 400 | 401 | 500
  created: Array<{ name: string; campaign: string | null }>
  duplicates: number
}

/**
 * Jedno doručení webhooku. Podpis se ověřuje nad tělem přesně tak, jak
 * přišlo. Leady se zpracují hned (ne až po odpovědi), aby při chybě dostala
 * Meta 500 a doručení zopakovala; to, co se uložit stihlo, se nezdvojí.
 */
export async function handleLeadgenWebhook(rawBody: string, signature: string | null, deps: LeadgenWebhookDeps): Promise<LeadgenWebhookResult> {
  const result: LeadgenWebhookResult = { status: 200, created: [], duplicates: 0 }
  if (!verifyMetaSignature(rawBody, signature, deps.appSecret)) return { ...result, status: 401 }
  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return { ...result, status: 400 }
  }
  const ids = leadgenIdsFrom(payload, MAX_LEADS_PER_WEBHOOK)
  for (const id of ids) {
    try {
      const lead = await deps.source.fetchLead(id)
      if (!lead) continue
      const r = await ingestMetaLead(lead, { now: deps.now })
      if (r.status === 'created') result.created.push({ name: r.name, campaign: r.campaign })
      else result.duplicates++
    } catch (err) {
      console.error('[reklamy] lead z formuláře Mety se nepodařilo uložit', err instanceof Error ? redactSourceError(err.message).slice(0, 200) : 'chyba')
      result.status = 500
    }
  }
  return result
}
