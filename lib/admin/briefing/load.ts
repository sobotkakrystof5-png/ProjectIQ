import 'server-only'
import { adminDb, q, type AdminRow } from '@/lib/admin/db'
import { loadParts, type BatchPart } from '@/lib/admin/batch-parts'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { mapMeetingList, meetingListQueries } from '@/lib/admin/meetings'
import { coldFirmHrefFor } from '@/lib/admin/cold/links'
import { progressPart, snapshotsFrom, type ProgressRows } from '@/lib/admin/cold/progress-load'
import { adjustmentsPart } from '@/lib/admin/cold/adjustments'
import { projectPath } from '@/lib/lead-origins'
import { addDays, pragueToUtc, pragueToday } from '@/lib/ws/time'
import {
  buildBriefing,
  type Briefing,
  type BriefingColdCall,
  type BriefingColdDay,
  type BriefingInput,
  type BriefingInvoice,
  type BriefingLeadCall,
  type BriefingMeeting,
  type BriefingObligation,
  type BriefingOffer,
} from './model'

/**
 * Data ranního přehledu (R-190, RP01) jedním požadavkem do databáze (R-092):
 * věci k vyřízení, dnešní schůzky, cold calling „Zavolat znovu" a včerejší
 * výkon. Části snesou chybějící migraci — sekce pak zůstane prázdná, ranní
 * e-mail kvůli tomu nespadne.
 */

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString())
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Jak daleko dozadu bere zmeškané akce z Hovorů. Starší už nejsou „na dnes". */
const LEAD_MISSED_DAYS = 14
/** Nabídky bez reakce se připomínají nejpozději sedmý den (D-RP2); o den víc kvůli hranici dne. */
const OFFER_LOOKBACK_DAYS = 8

type MainRows = {
  leadCalls: BriefingLeadCall[]
  offers: BriefingOffer[]
  overdueInvoices: BriefingInvoice[]
  dueToday: BriefingInvoice[]
  drafts: { count: number; deposits: number }
  requests: BriefingInput['requests']
  slots: BriefingMeeting[]
}

const EMPTY_MAIN: MainRows = {
  leadCalls: [],
  offers: [],
  overdueInvoices: [],
  dueToday: [],
  drafts: { count: 0, deposits: 0 },
  requests: [],
  slots: [],
}

const invoiceRow = (r: AdminRow): BriefingInvoice => ({
  id: String(r.id),
  number: String(r.invoice_number ?? ''),
  clientName: str(r.client_name),
  dueOn: String(r.due_on),
  amount: num(r.amount),
  currency: String(r.currency ?? 'CZK'),
})

function mainPart(now: Date, today: string, endOfToday: string): BatchPart<MainRows> {
  const startOfToday = pragueToUtc(today, 0).toISOString()
  return {
    tolerant: true,
    queries: [
      // Hovory: příští akce dnes nebo zmeškaná (nejvýš 14 dní). Akce, která je
      // schůzkou s Meetem nebo konzultací, patří do Schůzek, ne sem.
      q`SELECT l.id::text AS id, l.company_name, l.next_action,
               to_char(l.next_action_date, 'YYYY-MM-DD') AS date, to_char(l.next_action_time, 'HH24:MI') AS time,
               l.contact_id::text AS contact_id
          FROM client_leads l
         WHERE l.next_action_date IS NOT NULL
           AND l.next_action_date <= ${today}::date
           AND l.next_action_date >= ${today}::date - ${LEAD_MISSED_DAYS}::int
           AND l.lead_status NOT IN ('converted', 'lost')
           AND NOT EXISTS (
             SELECT 1 FROM calendar_events e
              WHERE (e.id = l.calendar_event_id OR e.lead_id = l.id)
                AND (e.meet_url IS NOT NULL OR e.consultation_slot_id IS NOT NULL))
         ORDER BY l.next_action_date, l.next_action_time NULLS LAST
         LIMIT 30`,
      // Odeslané nabídky bez výběru, které můžou být horké nebo bez reakce.
      // Rozřazení dělá model (D-RP2), tady jen hrubé okno.
      q`SELECT p.id::text AS id, p.company, p.contact_id::text AS contact_id, p.sent_at, p.last_opened_at, p.open_count
          FROM offer_proposals p
         WHERE p.status = 'sent' AND p.chosen_variant IS NULL AND p.sent_at IS NOT NULL
           AND (p.last_opened_at > ${now.toISOString()}::timestamptz - interval '48 hours'
                OR p.sent_at > ${now.toISOString()}::timestamptz - ${`${OFFER_LOOKBACK_DAYS} days`}::interval)
         ORDER BY p.sent_at
         LIMIT 50`,
      // Pražský den, ne `current_date` (UTC): mezi půlnocí a jednou ráno by se lišil.
      q`SELECT i.id::text AS id, i.invoice_number, i.client_name, to_char(i.due_on, 'YYYY-MM-DD') AS due_on, i.amount::float AS amount, i.currency
          FROM invoices i
         WHERE i.paid_on IS NULL AND i.cancelled_at IS NULL AND i.due_on IS NOT NULL AND i.due_on < ${today}::date
         ORDER BY i.due_on
         LIMIT 50`,
      q`SELECT i.id::text AS id, i.invoice_number, i.client_name, to_char(i.due_on, 'YYYY-MM-DD') AS due_on, i.amount::float AS amount, i.currency
          FROM invoices i
         WHERE i.paid_on IS NULL AND i.cancelled_at IS NULL AND i.due_on = ${today}::date
         ORDER BY i.invoice_number
         LIMIT 20`,
      q`SELECT count(*)::int AS n, count(*) FILTER (WHERE d.source = 'offer_accepted')::int AS deposits
          FROM invoice_drafts d WHERE d.status = 'draft'`,
      q`SELECT r.id::text AS id, r.ai_summary, p.client_name
          FROM client_requests r JOIN projects p ON p.id = r.project_id
         WHERE r.status = 'new'
         ORDER BY r.created_at
         LIMIT 20`,
      // Konzultace dnes bez Meetu (s Meetem je to schůzka ze služby, níž).
      q`SELECT cs.id::text AS id, cs.scheduled_at, p.client_name, p.id::text AS project_id
          FROM consultation_slots cs JOIN projects p ON p.id = cs.project_id
         WHERE cs.scheduled_at >= ${startOfToday}::timestamptz AND cs.scheduled_at < ${endOfToday}::timestamptz
           AND NOT EXISTS (SELECT 1 FROM calendar_events e WHERE e.consultation_slot_id = cs.id AND e.meet_url IS NOT NULL)
           AND (to_jsonb(cs) ->> 'team_member_id') IS NULL
         ORDER BY cs.scheduled_at
         LIMIT 10`,
    ],
    map: ([leads = [], offers = [], overdue = [], due = [], drafts = [], requests = [], slots = []]) => ({
      leadCalls: leads.map((r) => ({
        id: String(r.id),
        company: String(r.company_name ?? ''),
        action: str(r.next_action),
        date: String(r.date),
        time: str(r.time),
        contactId: str(r.contact_id),
        href: '/dashboard/calls',
      })),
      offers: offers.map((r) => ({
        id: String(r.id),
        company: String(r.company ?? ''),
        contactId: str(r.contact_id),
        href: r.contact_id ? `/dashboard/kontakty/${String(r.contact_id)}` : '/dashboard/nabidky',
        sentAt: iso(r.sent_at),
        lastOpenedAt: r.last_opened_at ? iso(r.last_opened_at) : null,
        openCount: num(r.open_count),
      })),
      overdueInvoices: overdue.map(invoiceRow),
      dueToday: due.map(invoiceRow),
      drafts: { count: num(drafts[0]?.n), deposits: num(drafts[0]?.deposits) },
      requests: requests.map((r) => ({ id: String(r.id), clientName: String(r.client_name ?? ''), summary: str(r.ai_summary) })),
      slots: slots.map((r) => ({
        id: `slot-${String(r.id)}`,
        at: iso(r.scheduled_at),
        title: `Konzultace: ${String(r.client_name ?? '')}`,
        who: null,
        href: projectPath(String(r.project_id)),
        joinUrl: null,
      })),
    }),
    onError: (err) => {
      if (isMissingSchema(err)) return EMPTY_MAIN
      throw err
    },
  }
}

function meetingsPart(today: string, endOfToday: string): BatchPart<BriefingMeeting[]> {
  return {
    queries: meetingListQueries({ from: pragueToUtc(today, 0).toISOString(), to: endOfToday, limit: 20 }),
    map: (rows) =>
      mapMeetingList(rows).map((m) => {
        const names = m.guests.map((g) => g.name?.trim()).filter((n): n is string => Boolean(n))
        return {
          id: m.id,
          at: m.startsAt,
          title: m.consultation ? `Konzultace: ${m.projectName ?? m.contactName ?? m.title}` : m.title,
          who: names.length > 0 ? names.join(', ') : m.contactName,
          href: '/dashboard/schuzky',
          joinUrl: m.meetUrl,
        }
      }),
    onError: (err) => {
      if (isMissingSchema(err)) return []
      throw err
    },
  }
}

function coldCallbacksPart(endOfToday: string): BatchPart<BriefingColdCall[]> {
  return {
    queries: [
      q`SELECT id::text AS id, company, next_call_at FROM cold_leads
         WHERE status = 'callback' AND next_call_at < ${endOfToday}::timestamptz
         ORDER BY next_call_at
         LIMIT 30`,
    ],
    map: ([rows = []]) =>
      rows.map((r) => ({ id: String(r.id), company: String(r.company ?? ''), at: iso(r.next_call_at), href: coldFirmHrefFor(String(r.id)) })),
    onError: (err) => {
      if (isMissingSchema(err)) return []
      throw err
    },
  }
}

/** Povinnosti ze smluv do týdne a po termínu (R-205, SM06). Bez migrace 190 prázdné. */
function obligationsPart(today: string): BatchPart<BriefingObligation[]> {
  return {
    queries: [
      q`SELECT o.id::text AS id, o.contract_id::text AS contract_id, o.title, o.due_on, o.party,
               coalesce(c.number, c.title) AS contract
          FROM contract_obligations o JOIN contracts c ON c.id = o.contract_id
         WHERE o.status = 'active' AND o.due_on IS NOT NULL AND o.due_on <= ${addDays(today, 7)}::date
           AND c.status IN ('signed', 'active')
         ORDER BY o.due_on LIMIT 30`,
    ],
    map: ([rows = []]) =>
      rows.map((r) => ({
        id: String(r.id),
        contractId: String(r.contract_id),
        title: String(r.title ?? ''),
        contract: String(r.contract ?? ''),
        dueOn: r.due_on instanceof Date ? r.due_on.toISOString().slice(0, 10) : String(r.due_on).slice(0, 10),
        party: r.party === 'client' ? ('client' as const) : ('us' as const),
      })),
    onError: (err) => {
      if (isMissingSchema(err)) return []
      throw err
    },
  }
}

/** Včerejší výkon ze stejného výpočtu jako cold calling › Výkon (R-184), i s ručními úpravami. */
export function coldYesterdayFrom(progress: ProgressRows | null, adjustments: ProgressRows['adjustments'], today: string): BriefingColdDay | null {
  if (!progress) return null
  const yesterdayNoon = pragueToUtc(addDays(today, -1), 12 * 60)
  const snap = snapshotsFrom({ ...progress, adjustments: adjustments ?? [] }, yesterdayNoon).all
  return { calls: snap.calls, meetings: snap.meetings, goal: snap.goal }
}

/** Části přehledu; `loadBriefing` je pošle jednou dávkou. Vystavené kvůli testu kol. */
export function briefingParts(now: Date) {
  const today = pragueToday(now)
  const endOfToday = pragueToUtc(addDays(today, 1), 0).toISOString()
  return {
    today,
    parts: [
      mainPart(now, today, endOfToday),
      meetingsPart(today, endOfToday),
      coldCallbacksPart(endOfToday),
      progressPart(now),
      adjustmentsPart,
      obligationsPart(today),
    ] as const,
  }
}

export async function loadBriefing(now: Date = new Date()): Promise<Briefing> {
  const { today, parts } = briefingParts(now)
  const [main, meetings, coldCallbacks, progress, adjustments, obligations] = await loadParts(parts)
  return buildBriefing({
    today,
    now,
    meetings: [...meetings, ...main.slots],
    coldCallbacks,
    leadCalls: main.leadCalls,
    offers: main.offers,
    overdueInvoices: main.overdueInvoices,
    dueToday: main.dueToday,
    drafts: main.drafts,
    requests: main.requests,
    coldYesterday: coldYesterdayFrom(progress, adjustments, today),
    obligations,
  })
}

/* ------------------------------------------------------------------ */
/* Nastavení (D-RP7, migrace 176)                                       */
/* ------------------------------------------------------------------ */

export type BriefingSettings = { morning: boolean; prep: boolean }
export const DEFAULT_BRIEFING_SETTINGS: BriefingSettings = { morning: true, prep: true }

/** Čtení nikdy nespadne: bez migrace 176 nebo bez záznamu platí výchozí „zapnuto". */
export async function loadBriefingSettings(): Promise<BriefingSettings> {
  try {
    const rows = await adminDb`SELECT to_jsonb(s) -> 'briefing' AS briefing FROM admin_settings s WHERE s.id = true LIMIT 1`
    const raw = rows[0]?.briefing as Partial<Record<keyof BriefingSettings, unknown>> | null | undefined
    return {
      morning: typeof raw?.morning === 'boolean' ? raw.morning : DEFAULT_BRIEFING_SETTINGS.morning,
      prep: typeof raw?.prep === 'boolean' ? raw.prep : DEFAULT_BRIEFING_SETTINGS.prep,
    }
  } catch (err) {
    console.error('[Ranní přehled] Nastavení se nepodařilo přečíst, platí výchozí.', err instanceof Error ? err.message : String(err))
    return { ...DEFAULT_BRIEFING_SETTINGS }
  }
}

export async function saveBriefingSettings(settings: BriefingSettings): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await adminDb`
      INSERT INTO admin_settings (id, briefing, updated_at)
      VALUES (true, ${JSON.stringify(settings)}::jsonb, now())
      ON CONFLICT (id) DO UPDATE SET briefing = EXCLUDED.briefing, updated_at = now()
    `
    return { ok: true }
  } catch (err) {
    if ((err as { code?: string })?.code === '42703') {
      return { ok: false, error: 'Nastavení zatím nejde uložit: v databázi chybí migrace 176_ranni_prehled.' }
    }
    console.error('[Ranní přehled] Nastavení se nepodařilo uložit.', err instanceof Error ? err.message : String(err))
    return { ok: false, error: 'Nastavení se nepodařilo uložit. Zkuste to prosím znovu.' }
  }
}
