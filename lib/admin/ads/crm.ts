import type { AdminQuery, AdminRow } from '@/lib/admin/db'
import { EMPTY_CRM, type AdsCrmCounts } from './creatives'
import type { AdsLevel } from './model'

/**
 * Leady z reklam a jejich cesta CRM (R-205, plán oddíl 6 a 8). Jeden řádek
 * na lead: přiřazení z `ads_attributions` ve sledovaném období, a když jich
 * jeden člověk (kořen sloučených kontaktů) má víc, platí poslední (last click).
 *
 * - **Schůzka:** událost v kalendáři u kontaktu nebo jeho hosta (služba
 *   schůzek R-177), u řádku Hovorů nebo poptávky; ne blokace ani telefonát,
 *   založená nejdřív hodinu před leadem. Zrušená schůzka je smazaný řádek.
 * - **Klient:** zakázka kontaktu (ne osobní projekt, ne nepotvrzená poptávka)
 *   založená nejdřív hodinu před leadem. Potvrzená poptávka z webu je zakázka.
 * - **Tržby:** zaplacené vystavené faktury těch zakázek bez storna, jen CZK
 *   (R-049), vystavené do 12 měsíců od leadu.
 *
 * Dotazy jsou části dávky (R-092); `pick` je poddotaz vybraného účtu s $1.
 */

export type AdsLeadSource = 'lead_form' | 'utm' | 'manual'
export type AdsLeadState = 'paid' | 'client' | 'meeting' | 'calls' | 'lost' | 'new'

export const LEAD_SOURCE_LABELS: Record<AdsLeadSource, string> = {
  lead_form: 'Formulář Mety',
  utm: 'Web z reklamy',
  manual: 'Přiřazeno ručně',
}

export const LEAD_STATE_LABELS: Record<AdsLeadState, string> = {
  paid: 'Zaplaceno',
  client: 'Zakázka',
  meeting: 'Schůzka',
  calls: 'V Hovorech',
  lost: 'Ztracený',
  new: 'Nový',
}

export interface AdsLeadRow {
  attributionId: string
  source: AdsLeadSource
  capturedAt: string
  /** Den leadu v pražském čase (YYYY-MM-DD). */
  capturedDay: string
  campaignExt: string | null
  adsetExt: string | null
  adExt: string | null
  /** Kořen sloučených kontaktů; u smazaného kontaktu `null`. */
  contactId: string | null
  name: string | null
  hasMeeting: boolean
  projects: number
  revenue: number
  callStatus: string | null
  state: AdsLeadState
}

type AccountPick = { text: string; params: readonly unknown[] }

export const FAMILY = `(SELECT f.id FROM contacts f WHERE f.id = l.root OR f.merged_into = l.root)`

/** Leady účtu za období (od–do včetně), nejnovější první. */
export function crmLeadsQuery(pick: AccountPick, range: { from: string; to: string }): AdminQuery {
  return {
    text: `
      WITH att AS (
        SELECT a.id, a.source, a.captured_at, a.campaign_ext, a.adset_ext, a.ad_ext, a.client_lead_id, a.web_lead_id,
               coalesce(ct.merged_into, ct.id) AS root
        FROM ads_attributions a
        LEFT JOIN client_leads cl ON cl.id = a.client_lead_id
        LEFT JOIN projects wp ON wp.id = a.web_lead_id
        LEFT JOIN contacts ct ON ct.id = coalesce(a.contact_id, cl.contact_id, wp.contact_id)
        WHERE a.account_id = (${pick.text})
          AND (a.captured_at AT TIME ZONE 'Europe/Prague')::date BETWEEN $2::date AND $3::date
      ),
      l AS (
        SELECT DISTINCT ON (coalesce(root::text, id::text)) *
        FROM att ORDER BY coalesce(root::text, id::text), captured_at DESC
      )
      SELECT l.id::text AS attribution_id, l.source, l.captured_at,
             (l.captured_at AT TIME ZONE 'Europe/Prague')::date::text AS captured_day, l.campaign_ext, l.adset_ext, l.ad_ext,
             l.root::text AS contact_id, coalesce(c.company, c.display_name) AS name,
             EXISTS (
               SELECT 1 FROM calendar_events e
               WHERE e.created_at >= l.captured_at - interval '1 hour'
                 AND coalesce(e.event_type, 'manual') <> 'block'
                 AND coalesce(e.appointment_type, 'meeting') <> 'call'
                 AND (e.contact_id IN ${FAMILY}
                      OR EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id AND g.removed_at IS NULL AND g.contact_id IN ${FAMILY})
                      OR (l.client_lead_id IS NOT NULL AND e.lead_id = l.client_lead_id)
                      OR (l.web_lead_id IS NOT NULL AND e.project_id = l.web_lead_id))
             ) AS has_meeting,
             (SELECT count(*) FROM projects p
              WHERE (p.contact_id IN ${FAMILY} OR p.id = l.web_lead_id)
                AND NOT coalesce(p.lead_pending, false)
                AND coalesce(p.project_type, 'client') <> 'personal'
                AND p.created_at >= l.captured_at - interval '1 hour') AS projects,
             (SELECT coalesce(sum(i.amount), 0) FROM invoices i JOIN projects p ON p.id = i.project_id
              WHERE (p.contact_id IN ${FAMILY} OR p.id = l.web_lead_id)
                AND NOT coalesce(p.lead_pending, false)
                AND coalesce(p.project_type, 'client') <> 'personal'
                AND p.created_at >= l.captured_at - interval '1 hour'
                AND i.paid_on IS NOT NULL AND i.cancelled_at IS NULL
                AND coalesce(i.direction, 'issued') = 'issued' AND i.currency = 'CZK'
                AND i.issued_on <= (l.captured_at + interval '12 months')::date) AS revenue,
             (SELECT cl.lead_status FROM client_leads cl
              WHERE cl.contact_id IN ${FAMILY} OR cl.id = l.client_lead_id
              ORDER BY cl.updated_at DESC NULLS LAST LIMIT 1) AS call_status
      FROM l LEFT JOIN contacts c ON c.id = l.root
      ORDER BY l.captured_at DESC`,
    params: [...pick.params, range.from, range.to],
  }
}

const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))
const isSource = (v: unknown): v is AdsLeadSource => v === 'lead_form' || v === 'utm' || v === 'manual'

export function leadState(p: { revenue: number; projects: number; hasMeeting: boolean; callStatus: string | null }): AdsLeadState {
  if (p.revenue > 0) return 'paid'
  if (p.projects > 0) return 'client'
  if (p.hasMeeting) return 'meeting'
  if (p.callStatus === 'lost') return 'lost'
  if (p.callStatus) return 'calls'
  return 'new'
}

export function mapLeadRows(rows: readonly AdminRow[]): AdsLeadRow[] {
  return rows.map((r) => {
    const base = {
      hasMeeting: r.has_meeting === true,
      projects: Number(r.projects ?? 0),
      revenue: Math.round(Number(r.revenue ?? 0) * 100) / 100,
      callStatus: str(r.call_status),
    }
    return {
      attributionId: String(r.attribution_id),
      source: isSource(r.source) ? r.source : 'manual',
      capturedAt: iso(r.captured_at),
      capturedDay: String(r.captured_day),
      campaignExt: str(r.campaign_ext),
      adsetExt: str(r.adset_ext),
      adExt: str(r.ad_ext),
      contactId: str(r.contact_id),
      name: str(r.name),
      ...base,
      state: leadState(base),
    }
  })
}

const KEY_OF: Record<AdsLevel, 'campaignExt' | 'adsetExt' | 'adExt'> = { campaign: 'campaignExt', adset: 'adsetExt', ad: 'adExt' }

/** Součty CRM podle kampaně, sady nebo reklamy. Lead bez dané úrovně (ruční ke kampani) se v ní nepočítá. */
export function crmCountsBy(leads: readonly AdsLeadRow[], level: AdsLevel): Map<string, AdsCrmCounts> {
  const out = new Map<string, AdsCrmCounts>()
  for (const l of leads) {
    const key = l[KEY_OF[level]]
    if (!key) continue
    const c = out.get(key) ?? { ...EMPTY_CRM }
    c.leads += 1
    if (l.hasMeeting || l.projects > 0) c.meetings += 1
    if (l.projects > 0) c.clients += 1
    c.revenue = Math.round((c.revenue + l.revenue) * 100) / 100
    out.set(key, c)
  }
  return out
}

/** Součet celého účtu (každý lead jednou). */
export function crmTotals(leads: readonly AdsLeadRow[]): AdsCrmCounts {
  const c = { ...EMPTY_CRM }
  for (const l of leads) {
    c.leads += 1
    if (l.hasMeeting || l.projects > 0) c.meetings += 1
    if (l.projects > 0) c.clients += 1
    c.revenue += l.revenue
  }
  c.revenue = Math.round(c.revenue * 100) / 100
  return c
}

// ─── Nepřiřazené poptávky ───────────────────────────────────────────────────

export interface AdsUnassignedLead {
  kind: 'project' | 'contact'
  /** id poptávky (`projects`) nebo kontaktu. */
  id: string
  createdAt: string
  name: string | null
  origin: string | null
  contactId: string | null
}

/**
 * Poptávky z webů (i už potvrzené) a kontakty z webu vzniklé v období, které
 * nemají přiřazení k žádné reklamě. Poptávka předaná do Hovorů se maže, zůstane
 * po ní kontakt ze zdroje „web". Nejvýš 50.
 */
export function unassignedQuery(range: { from: string; to: string }): AdminQuery {
  return {
    text: `
      WITH p AS (
        SELECT p.id, p.created_at, coalesce(p.company, p.client_name) AS name, p.lead_origin,
               coalesce(c.merged_into, c.id) AS root
        FROM projects p LEFT JOIN contacts c ON c.id = p.contact_id
        WHERE p.source IS NOT NULL AND p.source <> 'manual'
          AND (p.created_at AT TIME ZONE 'Europe/Prague')::date BETWEEN $1::date AND $2::date
      ),
      k AS (
        SELECT c.id, c.created_at, coalesce(c.company, c.display_name) AS name, c.id AS root
        FROM contacts c
        WHERE c.merged_into IS NULL AND c.source = 'web'
          AND (c.created_at AT TIME ZONE 'Europe/Prague')::date BETWEEN $1::date AND $2::date
          AND NOT EXISTS (SELECT 1 FROM p WHERE p.root = c.id)
      ),
      u AS (
        SELECT 'project' AS kind, id, created_at, name, lead_origin AS origin, root FROM p
        UNION ALL
        SELECT 'contact', id, created_at, name, NULL, root FROM k
      )
      SELECT u.kind, u.id::text, u.created_at, u.name, u.origin, u.root::text AS contact_id
      FROM u
      WHERE NOT EXISTS (
        SELECT 1 FROM ads_attributions a
        WHERE (u.kind = 'project' AND a.web_lead_id = u.id)
           OR (u.root IS NOT NULL AND a.contact_id IN (SELECT f.id FROM contacts f WHERE f.id = u.root OR f.merged_into = u.root))
      )
      ORDER BY u.created_at DESC
      LIMIT 50`,
    params: [range.from, range.to],
  }
}

export function mapUnassigned(rows: readonly AdminRow[]): AdsUnassignedLead[] {
  return rows.map((r) => ({
    kind: r.kind === 'contact' ? 'contact' : 'project',
    id: String(r.id),
    createdAt: iso(r.created_at),
    name: str(r.name),
    origin: str(r.origin),
    contactId: str(r.contact_id),
  }))
}
