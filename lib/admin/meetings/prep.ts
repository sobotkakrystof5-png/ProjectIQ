import 'server-only'
import { loadParts, type BatchPart } from '@/lib/admin/batch-parts'
import type { AdminRow } from '@/lib/admin/db'
import { readStoredResult } from '@/lib/admin/offers/result'
import { parseStoredSummary } from '@/lib/admin/voice/meeting-summary'
import {
  PREP_HISTORY_LIMIT,
  VARIANT_LABELS,
  type MeetingPrep,
  type PrepContact,
  type PrepHistoryItem,
  type PrepInvoice,
  type PrepOffer,
  type PrepPastMeeting,
  type PrepProject,
  type PrepRequest,
  type PrepResearch,
} from './prep-model'

/**
 * Podklady ke schůzce (R-191, RP02) jedním požadavkem do databáze (R-092).
 * Všechno se bere z „rodiny" hlavního kontaktu schůzky: kořen sloučených
 * kontaktů a všechno, co je do něj sloučené. Každá část snese chybějící
 * migraci (nabídky, cold calling, Voice) — zůstane prázdná.
 */

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString())
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v))
const str = (v: unknown): string | null => (v === null || v === undefined || String(v).trim() === '' ? null : String(v))
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const day = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).slice(0, 10)
}

/** Kořen kontaktu schůzky ($1 = id události). */
const ROOT = `(SELECT coalesce(c.merged_into, c.id) FROM calendar_events e JOIN contacts c ON c.id = e.contact_id WHERE e.id = $1::uuid)`
/** Kontakt schůzky a všechno sloučené do něj. */
const FAMILY = `(SELECT f.id FROM contacts f WHERE f.id = ${ROOT} OR f.merged_into = ${ROOT})`
/** Řádky Hovorů té rodiny. */
const LEADS = `(SELECT l.id FROM client_leads l WHERE l.contact_id IN ${FAMILY})`

function part<T>(queries: { text: string }[], eventId: string, map: (rows: AdminRow[][]) => T, empty: T): BatchPart<T> {
  return {
    queries: queries.map((qq) => ({ text: qq.text, params: [eventId] })),
    map,
    onError: () => empty,
    tolerant: true,
  }
}

type Head = { meeting: MeetingPrep['meeting']; contact: PrepContact | null } | null

function headPart(eventId: string): BatchPart<Head> {
  return part(
    [
      {
        text: `SELECT e.id::text AS id, e.title, e.description, e.starts_at, e.ends_at, e.meet_url,
                      r.id::text AS contact_id, r.display_name, r.company, r.email, r.phone, r.ico, r.source
                 FROM calendar_events e
                 LEFT JOIN contacts c ON c.id = e.contact_id
                 LEFT JOIN contacts r ON r.id = coalesce(c.merged_into, c.id)
                WHERE e.id = $1::uuid`,
      },
    ],
    eventId,
    ([rows = []]) => {
      const r = rows[0]
      if (!r) return null
      return {
        meeting: {
          id: String(r.id),
          title: str(r.title) ?? 'Schůzka',
          startsAt: iso(r.starts_at),
          endsAt: iso(r.ends_at),
          meetUrl: str(r.meet_url),
          note: str(r.description),
        },
        contact: r.contact_id
          ? {
              id: String(r.contact_id),
              name: str(r.display_name) ?? 'Kontakt',
              company: str(r.company),
              email: str(r.email),
              phone: str(r.phone),
              ico: str(r.ico),
              source: str(r.source),
            }
          : null,
      }
    },
    null,
  )
}

type Leads = { history: PrepHistoryItem[]; budget: number | null }

function leadsPart(eventId: string): BatchPart<Leads> {
  return part(
    [
      {
        text: `SELECT l.company_name, l.lead_status, l.next_action, l.estimated_value, l.notes, l.created_at
                 FROM client_leads l WHERE l.id IN ${LEADS}
                ORDER BY l.created_at DESC LIMIT 10`,
      },
      {
        text: `SELECT n.content, n.created_at FROM lead_notes n
                WHERE n.lead_id IN ${LEADS}
                ORDER BY n.created_at DESC LIMIT ${PREP_HISTORY_LIMIT}`,
      },
    ],
    eventId,
    ([leads = [], notes = []]) => {
      const history: PrepHistoryItem[] = []
      let budget: number | null = null
      for (const l of leads) {
        const value = num(l.estimated_value)
        if (value !== null && value > 0) budget = Math.max(budget ?? 0, value)
        const text = [str(l.company_name) ? `V Hovorech: ${l.company_name}` : 'V Hovorech', str(l.next_action)].filter(Boolean).join(' · ')
        history.push({ at: iso(l.created_at), kind: 'lead', text })
        if (str(l.notes)) history.push({ at: iso(l.created_at), kind: 'note', text: String(l.notes) })
      }
      for (const n of notes) if (str(n.content)) history.push({ at: iso(n.created_at), kind: 'note', text: String(n.content) })
      return { history, budget }
    },
    { history: [], budget: null },
  )
}

const COLD_OUTCOMES: Record<string, string> = {
  no_answer: 'Nezvedl',
  bad_number: 'Špatné číslo',
  not_interested: 'Nezájem',
  callback: 'Zavolat znovu',
  warm: 'Warm call',
  meeting: 'Schůzka',
  do_not_call: 'Nevolat',
  later: 'Zavolat jindy',
  no_point: 'Nemá cenu volat',
}

type Cold = { history: PrepHistoryItem[]; website: string | null }

function coldPart(eventId: string): BatchPart<Cold> {
  const leads = `(SELECT k.id FROM cold_leads k WHERE k.contact_id IN ${FAMILY} OR k.client_lead_id IN ${LEADS})`
  return part(
    [
      { text: `SELECT k.website, k.industry FROM cold_leads k WHERE k.id IN ${leads} ORDER BY k.created_at DESC LIMIT 5` },
      {
        text: `SELECT c.outcome, c.note, c.called_at FROM cold_calls c
                WHERE c.lead_id IN ${leads}
                ORDER BY c.called_at DESC LIMIT ${PREP_HISTORY_LIMIT}`,
      },
    ],
    eventId,
    ([firms = [], calls = []]) => ({
      website: firms.map((f) => str(f.website)).find(Boolean) ?? null,
      history: calls.map((c) => ({
        at: iso(c.called_at),
        kind: 'cold' as const,
        text: [`Cold calling: ${COLD_OUTCOMES[String(c.outcome)] ?? String(c.outcome)}`, str(c.note)].filter(Boolean).join(' · '),
      })),
    }),
    { history: [], website: null },
  )
}

function researchPart(eventId: string): BatchPart<PrepResearch | null> {
  return part(
    [
      {
        text: `SELECT r.status, r.result, r.created_at FROM offer_research r
                WHERE r.contact_id IN ${FAMILY}
                ORDER BY (r.status = 'done') DESC, r.created_at DESC LIMIT 1`,
      },
    ],
    eventId,
    ([rows = []]) => {
      const r = rows[0]
      if (!r) return null
      const result = r.status === 'done' ? readStoredResult(r.result) : null
      return {
        status: String(r.status),
        createdAt: iso(r.created_at),
        summary: result?.company.summary ?? null,
        webState: result?.web.state ?? null,
        webUrl: result?.web.url ?? null,
        askClient: (result?.ask_client ?? []).filter((q) => typeof q === 'string' && q.trim()),
        typicalJob: result ? { min: result.typical_job.min_czk, max: result.typical_job.max_czk } : null,
      }
    },
    null,
  )
}

function readVariants(value: unknown): { name: string; price: number }[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((v) => {
    if (!v || typeof v !== 'object') return []
    const o = v as { key?: unknown; name?: unknown; price?: unknown }
    const price = Number(o.price)
    if (!Number.isFinite(price)) return []
    const name = typeof o.name === 'string' && o.name ? o.name : VARIANT_LABELS[String(o.key)] ?? 'Varianta'
    return [{ name, price }]
  })
}

function offersPart(eventId: string): BatchPart<PrepOffer[]> {
  return part(
    [
      {
        text: `SELECT p.id::text AS id, p.company, p.status, p.sent_at, p.open_count, p.last_opened_at,
                      p.chosen_variant, coalesce(p.sent_variants, p.variants) AS variants
                 FROM offer_proposals p
                WHERE p.contact_id IN ${FAMILY}
                ORDER BY coalesce(p.sent_at, p.created_at) DESC LIMIT 5`,
      },
    ],
    eventId,
    ([rows = []]) =>
      rows.map((r) => ({
        id: String(r.id),
        company: str(r.company) ?? 'Nabídka',
        status: String(r.status),
        sentAt: isoOrNull(r.sent_at),
        openCount: num(r.open_count) ?? 0,
        lastOpenedAt: isoOrNull(r.last_opened_at),
        chosenVariant: str(r.chosen_variant),
        variants: readVariants(r.variants),
      })),
    [],
  )
}

type Work = { projects: PrepProject[]; invoices: PrepInvoice[]; requests: PrepRequest[] }

function workPart(eventId: string): BatchPart<Work> {
  const projects = `(SELECT p.id FROM projects p WHERE p.contact_id IN ${FAMILY})`
  return part(
    [
      {
        text: `SELECT p.id::text AS id, nullif(concat_ws(' · ', nullif(p.client_name, ''), nullif(p.service_type, '')), '') AS name,
                      p.status, p.price, p.project_url
                 FROM projects p WHERE p.id IN ${projects}
                ORDER BY p.created_at DESC LIMIT 10`,
      },
      {
        text: `SELECT i.id::text AS id, i.invoice_number, i.amount, i.currency, i.due_on, i.paid_on,
                      i.cancelled_at IS NOT NULL AS cancelled, i.sent_at
                 FROM invoices i WHERE i.project_id IN ${projects}
                ORDER BY i.invoice_number DESC LIMIT 20`,
      },
      // Stav doručení zvlášť: bez migrace 170 (`sent_provider_id`) zůstane prázdný a faktury se ukážou dál.
      {
        text: `SELECT i.id::text AS id, d.status FROM invoices i
                 JOIN email_deliveries d ON d.provider_id = i.sent_provider_id
                WHERE i.project_id IN ${projects}`,
      },
      {
        text: `SELECT r.id::text AS id, r.ai_summary, r.status, r.created_at
                 FROM client_requests r WHERE r.project_id IN ${projects}
                ORDER BY r.created_at DESC LIMIT 5`,
      },
    ],
    eventId,
    ([projectRows = [], invoiceRows = [], deliveryRows = [], requestRows = []]) => {
      const delivery = new Map(deliveryRows.map((d) => [String(d.id), String(d.status)]))
      return {
        projects: projectRows.map((p) => ({
          id: String(p.id),
          name: str(p.name) ?? 'Zakázka',
          status: str(p.status),
          price: num(p.price),
          url: str(p.project_url),
        })),
        invoices: invoiceRows.map((i) => ({
          id: String(i.id),
          number: String(i.invoice_number),
          amount: num(i.amount) ?? 0,
          currency: str(i.currency) ?? 'CZK',
          dueOn: day(i.due_on),
          paidOn: day(i.paid_on),
          cancelled: Boolean(i.cancelled),
          sentAt: isoOrNull(i.sent_at),
          delivery: delivery.get(String(i.id)) ?? null,
        })),
        requests: requestRows.map((r) => ({
          id: String(r.id),
          summary: str(r.ai_summary) ?? 'Požadavek klienta',
          status: String(r.status),
          createdAt: iso(r.created_at),
        })),
      }
    },
    { projects: [], invoices: [], requests: [] },
  )
}

function pastPart(eventId: string): BatchPart<PrepPastMeeting[]> {
  const start = `(SELECT starts_at FROM calendar_events WHERE id = $1::uuid)`
  return part(
    [
      {
        text: `SELECT e.id::text AS id, e.title, e.starts_at FROM calendar_events e
                WHERE e.meet_url IS NOT NULL AND e.id <> $1::uuid AND e.starts_at < ${start}
                  AND (e.contact_id IN ${FAMILY}
                       OR EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id AND g.contact_id IN ${FAMILY} AND g.removed_at IS NULL))
                ORDER BY e.starts_at DESC LIMIT 5`,
      },
      {
        text: `SELECT v.id::text AS id, v.calendar_event_id::text AS event_id, v.title, v.started_at, v.summary
                 FROM voice_meetings v
                WHERE v.contact_id IN ${FAMILY} AND v.summary IS NOT NULL AND v.started_at < ${start}
                ORDER BY v.started_at DESC LIMIT 5`,
      },
    ],
    eventId,
    ([events = [], voice = []]) => {
      const byEvent = new Map<string, AdminRow>()
      const loose: AdminRow[] = []
      for (const v of voice) {
        if (v.event_id) byEvent.set(String(v.event_id), v)
        else loose.push(v)
      }
      const fromSummary = (v: AdminRow | undefined) => {
        const s = v ? parseStoredSummary(v.summary) : null
        return { summary: s?.summary ?? null, openQuestions: s?.openQuestions ?? [] }
      }
      const out: PrepPastMeeting[] = events.map((e) => ({
        id: String(e.id),
        title: str(e.title) ?? 'Schůzka',
        at: iso(e.starts_at),
        ...fromSummary(byEvent.get(String(e.id))),
      }))
      for (const v of loose) out.push({ id: String(v.id), title: str(v.title) ?? 'Nahrávka schůzky', at: iso(v.started_at), ...fromSummary(v) })
      return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)
    },
    [],
  )
}

/** Všechny dotazy podkladů (pro test počtu kol a pro vlastní dávku). */
export function meetingPrepParts(eventId: string) {
  return [
    headPart(eventId),
    leadsPart(eventId),
    coldPart(eventId),
    researchPart(eventId),
    offersPart(eventId),
    workPart(eventId),
    pastPart(eventId),
  ] as const
}

/** Podklady ke schůzce, nebo `null`, když schůzka neexistuje. */
export async function loadMeetingPrep(eventId: string): Promise<MeetingPrep | null> {
  const [head, leads, cold, research, offers, work, past] = await loadParts(meetingPrepParts(eventId))
  if (!head) return null
  if (!head.contact) {
    return {
      ...head,
      history: [],
      research: null,
      offers: [],
      projects: [],
      invoices: [],
      requests: [],
      pastMeetings: [],
      budget: null,
      website: null,
    }
  }
  const history = [...leads.history, ...cold.history].sort((a, b) => b.at.localeCompare(a.at)).slice(0, PREP_HISTORY_LIMIT)
  const website = cold.website ?? research?.webUrl ?? work.projects.map((p) => p.url).find(Boolean) ?? null
  return {
    meeting: head.meeting,
    contact: head.contact,
    history,
    research,
    offers,
    projects: work.projects,
    invoices: work.invoices,
    requests: work.requests,
    pastMeetings: past,
    budget: leads.budget,
    website,
  }
}
