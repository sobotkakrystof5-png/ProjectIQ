import { batchTolerant, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { BASE_CURRENCY, isMissingLedgerCurrency, toForeignTotals, withLedger, type LedgerSql } from '@/lib/admin/ledger'
import { invoiceSql } from '@/lib/invoice-status'
import { projectPath } from '@/lib/lead-origins'
import { getPragueTodayISO } from '@/lib/prague-time'
import { calculateTax } from '@/lib/tax'
import { STALE_AFTER_DAYS, type MonthMoney, type TodayData, type TodayWhatsapp, type UnpaidInvoiceLine } from '@/lib/admin-today'
import { mapVoiceToday, voiceTodayQuery, type VoiceToday } from '@/lib/admin/voice/queries'
import { mapMeetingList, meetingListQueries, type MeetingListItem } from '@/lib/admin/meetings'
import { suggestedWhatsappKind } from '@/lib/admin/meetings/whatsapp'

const iso = (value: Date | string): string => new Date(value).toISOString()

/**
 * Datum z Postgresu jako YYYY-MM-DD. Sloupec `date` vrací Neon jako Date
 * (místní půlnoc), takže `String(date)` dá „Thu Nov 12 2026…" a složený
 * ISO řetězec by byl neplatný — Dnes na tom padalo s chybou 500.
 */
const dateOnly = (value: Date | string): string =>
  value instanceof Date
    ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
    : String(value).slice(0, 10)

/**
 * Data pro Dnes. Od AD06 jedním požadavkem místo šesti (`batchTolerant`:
 * `client_requests` a `project_activity` vznikají migracemi 092 a 093, takže
 * na databázi bez nich se dotazy zkusí jednotlivě a chybějící sekce zůstane
 * prázdná, místo aby shodila celou obrazovku).
 */
export async function loadTodayData(now: Date = new Date()): Promise<TodayData> {
  return mapToday(await batchTolerant(todayQueries(now)), now)
}

/** Kolik dní dopředu Dnes hledá schůzky s Meetem. */
const MEETINGS_AHEAD_DAYS = 60

/**
 * Nejbližší schůzky (SC05, R-177): schůzky s Meetem jdou ze služby
 * (`meetingListQueries`, tytéž jako Schůzky), konzultace bez Meetu
 * z `consultation_slots` a hovory z Hovorů. Konzultace, kontakt v Hovorech
 * a událost v kalendáři jsou jedna věc, proto se konzultace se schůzkou
 * a hovor navázaný na schůzku nebo konzultaci znovu neukazují.
 * Schůzka, která právě běží, zůstává (ať jde „Připojit se").
 */
const todayQueries = (now: Date = new Date()): AdminQuery[] => [
    q`
      SELECT r.id, r.ai_summary, r.created_at, p.id AS project_id, p.client_name
      FROM client_requests r JOIN projects p ON p.id = r.project_id
      WHERE r.status = 'new'
      ORDER BY r.created_at ASC LIMIT 20
    `,
    q`
      SELECT p.id AS project_id, p.client_name,
             count(*)::int AS count, count(*) FILTER (WHERE a.contains_sensitive)::int AS sensitive
      FROM project_activity a JOIN projects p ON p.id = a.project_id
      WHERE a.status = 'draft'
      GROUP BY p.id, p.client_name
      ORDER BY min(a.created_at) ASC LIMIT 20
    `,
    // Stav faktury se počítá na jednom místě (`lib/invoice-status.ts`, AD13).
    // Stornovaný doklad do „po splatnosti" nepatří — nikdo ho nevymáhá.
    {
      text: `
        SELECT i.id, i.invoice_number, i.client_name, i.due_on, i.amount, i.currency
        FROM invoices i
        WHERE ${invoiceSql.overdue('i')}
        ORDER BY i.due_on ASC LIMIT 10
      `,
      params: [],
    },
    q`
      SELECT cs.id, cs.scheduled_at AS at, p.client_name, p.id AS project_id
      FROM consultation_slots cs JOIN projects p ON p.id = cs.project_id
      WHERE cs.scheduled_at > now()
        AND NOT EXISTS (SELECT 1 FROM calendar_events e WHERE e.consultation_slot_id = cs.id AND e.meet_url IS NOT NULL)
        AND (to_jsonb(cs) ->> 'team_member_id') IS NULL
      ORDER BY cs.scheduled_at LIMIT 5
    `,
    q`
      SELECT l.id, l.company_name, l.next_action, l.next_action_date, l.next_action_time
      FROM client_leads l
      WHERE l.next_action_date IS NOT NULL AND l.next_action_date >= CURRENT_DATE
        AND l.lead_status NOT IN ('converted', 'lost')
        AND NOT EXISTS (
          SELECT 1 FROM calendar_events e
           WHERE (e.id = l.calendar_event_id OR e.lead_id = l.id)
             AND (e.meet_url IS NOT NULL OR e.consultation_slot_id IS NOT NULL))
      ORDER BY l.next_action_date, l.next_action_time NULLS LAST LIMIT 5
    `,
    q`
      SELECT id, client_name, updated_at
      FROM projects
      WHERE status IN ('new', 'in_progress', 'review')
        AND updated_at < now() - interval '1 day' * ${STALE_AFTER_DAYS}
        AND NOT lead_pending
      ORDER BY updated_at ASC LIMIT 5
    `,
    // Zálohy z přijatých nabídek čekají na odeslání (R-188, migrace 174).
    q`
      SELECT d.id, p.id AS project_id, p.client_name, p.price::float AS price
      FROM invoice_drafts d JOIN projects p ON p.id = d.project_id
      WHERE d.source = 'offer_accepted' AND d.status = 'draft'
      ORDER BY d.created_at ASC LIMIT 5
    `,
    ...meetingListQueries({
      from: new Date(now.getTime() - 4 * 3_600_000).toISOString(),
      to: new Date(now.getTime() + MEETINGS_AHEAD_DAYS * 86_400_000).toISOString(),
      limit: 8,
    }),
]

/** Popisek schůzky na Dnes: konzultace podle zakázky, jinak název. */
function meetingLabel(m: MeetingListItem): string {
  if (m.consultation) return `Konzultace: ${m.projectName ?? m.contactName ?? m.title}`
  return m.title
}

/** Kdo přijde: jména hostů, jinak hlavní kontakt. */
function meetingDetail(m: MeetingListItem): string | null {
  const names = m.guests.map((g) => g.name?.trim()).filter((n): n is string => Boolean(n))
  if (names.length > 0) return names.join(', ')
  return m.contactName
}

/** Připomínka přes WhatsApp prvnímu hostovi s telefonem, jen do 36 hodin před začátkem (R-208, R-209). */
function meetingWhatsapp(m: MeetingListItem, now: Date): TodayWhatsapp | null {
  const kind = suggestedWhatsappKind(m.startsAt, now)
  if (kind !== 'h24' && kind !== 'soon') return null
  const guest = m.guests.find((g) => g.phone)
  if (!guest?.phone) return null
  return {
    eventId: m.id,
    guestId: guest.id,
    phone: guest.phone,
    name: guest.name?.trim() || m.contactName || guest.phone,
    startsAt: m.startsAt,
    meetUrl: m.meetUrl,
    kind,
  }
}

function mapToday([requests, drafts, invoices, slots, calls, stale, deposits = [], meetEvents = [], meetGuests = []]: AdminRow[][], now: Date = new Date()): TodayData {
  const meetings = mapMeetingList([meetEvents, meetGuests]).filter((m) => Date.parse(m.endsAt) > now.getTime())
  return {
    requests: (requests as { id: string; ai_summary: string | null; created_at: string; client_name: string }[]).map((r) => ({
      id: r.id,
      clientName: r.client_name,
      summary: r.ai_summary,
      createdAt: iso(r.created_at),
      href: '/dashboard/pozadavky',
    })),
    deposits: (deposits as { id: string; project_id: string; client_name: string; price: number | null }[]).map((d) => ({
      draftId: d.id,
      projectId: d.project_id,
      clientName: d.client_name,
      price: d.price === null ? null : Number(d.price),
      href: '/dashboard/faktury#ke-schvaleni',
    })),
    drafts: (drafts as { project_id: string; client_name: string; count: number; sensitive: number }[]).map((d) => ({
      projectId: d.project_id,
      clientName: d.client_name,
      count: d.count,
      sensitive: d.sensitive,
      href: `${projectPath(d.project_id)}?zalozka=aktivita`,
    })),
    overdueInvoices: (invoices as { id: string; invoice_number: string; client_name: string | null; due_on: string; amount: number; currency: string }[]).map((i) => ({
      id: i.id,
      number: i.invoice_number,
      clientName: i.client_name,
      dueOn: iso(i.due_on),
      amount: Number(i.amount),
      currency: i.currency,
    })),
    upcoming: [
      ...meetings.map((m) => ({
        id: `meeting-${m.id}`,
        at: m.startsAt,
        label: meetingLabel(m),
        detail: meetingDetail(m),
        href: '/dashboard/schuzky',
        joinUrl: m.meetUrl,
        whatsapp: meetingWhatsapp(m, now),
      })),
      ...(slots as { id: string; at: string; client_name: string; project_id: string }[]).map((s) => ({
        id: `slot-${s.id}`,
        at: iso(s.at),
        label: `Konzultace: ${s.client_name}`,
        detail: null,
        href: projectPath(s.project_id),
        joinUrl: null,
      })),
      ...(calls as { id: string; company_name: string; next_action: string | null; next_action_date: Date | string; next_action_time: string | null }[]).map((c) => ({
        id: `call-${c.id}`,
        at: iso(`${dateOnly(c.next_action_date)}T${(c.next_action_time ?? '09:00').slice(0, 5)}:00`),
        label: c.company_name,
        detail: c.next_action,
        href: '/dashboard/calls',
        joinUrl: null,
      })),
    ].sort((a, b) => a.at.localeCompare(b.at)),
    stale: (stale as { id: string; client_name: string; updated_at: string }[]).map((s) => ({
      id: s.id,
      clientName: s.client_name,
      updatedAt: iso(s.updated_at),
      href: projectPath(s.id),
    })),
  }
}

/**
 * Peníze pro pravý sloupec Dnes (AD03). Stejné údaje jako Finance › Podnikání,
 * jen na jeden pohled: příjem měsíce, z toho přiznaný, nezaplacené faktury,
 * odhad daně a rezerva.
 *
 * Pravidla se nikde nevymýšlejí znovu — příjem má stejné podmínky jako
 * `getBusinessIncome` (`user_id IS NULL`, `type = 'income'`, příznak `declared`),
 * nezaplacená faktura stejné jako `getInvoices` (`paid_on IS NULL`) a daň počítá
 * tatáž `calculateTax` jako kalkulačka. Dva dotazy místo šesti: Dnes je první
 * obrazovka adminu a nemá čekat na seznam faktur, který nikdo nevidí.
 */
export async function loadMonthMoney(todayIso: string = getPragueTodayISO()): Promise<MonthMoney> {
  const month = todayIso.slice(0, 7)
  const year = Number(todayIso.slice(0, 4))

  const rows = await withLedger((L) => batchTolerant(moneyQueries(L, month, year), isMissingLedgerCurrency))
  return mapMoney(rows, month, year)
}

const moneyQueries = (L: LedgerSql, month: string, year: number): AdminQuery[] => [
    // Po měnách, ne přes ně (R-048, migrace 109): eurová faktura se nesmí
    // přičíst ke korunám v příjmu měsíce ani v přiznaném příjmu za rok,
    // ze kterého se počítá odhad daně.
    {
      text: `
        SELECT
          ${L.currency()} AS currency,
          COALESCE(SUM(amount) FILTER (WHERE to_char(date, 'YYYY-MM') = $1), 0)::float AS month_income,
          COALESCE(SUM(amount) FILTER (WHERE to_char(date, 'YYYY-MM') = $1 AND declared), 0)::float AS month_declared,
          COALESCE(SUM(amount) FILTER (WHERE declared), 0)::float AS year_declared,
          COUNT(*) FILTER (WHERE to_char(date, 'YYYY-MM') = $1)::int AS count
        FROM finance_transactions
        WHERE user_id IS NULL AND type = 'income' AND EXTRACT(YEAR FROM date) = $2
        GROUP BY 1
      `,
      params: [month, year],
    },
    {
      text: `
        SELECT i.currency,
               COALESCE(SUM(i.amount), 0)::float AS amount,
               COUNT(*)::int AS count,
               COUNT(*) FILTER (WHERE ${invoiceSql.overdue('i')})::int AS overdue
        FROM invoices i
        WHERE ${invoiceSql.outstanding('i')}
        GROUP BY i.currency
        ORDER BY SUM(i.amount) DESC
      `,
      params: [],
    },
]

type IncomeByCurrency = {
  currency: string
  month_income: number
  month_declared: number
  year_declared: number
  count: number
}

function mapMoney([incomeRows, invoiceRows]: AdminRow[][], month: string, year: number): MonthMoney {
  const byCurrency = incomeRows as unknown as IncomeByCurrency[]
  const income = byCurrency.find((row) => String(row.currency) === BASE_CURRENCY)
  const yearDeclaredIncome = Number(income?.year_declared ?? 0)
  const tax = calculateTax({ income: yearDeclaredIncome, year })

  return {
    month,
    year,
    income: Number(income?.month_income ?? 0),
    declaredIncome: Number(income?.month_declared ?? 0),
    yearDeclaredIncome,
    foreignIncome: toForeignTotals(
      byCurrency.map((row) => ({ currency: row.currency, amount: row.month_income, count: row.count })),
    ),
    unpaidInvoices: (invoiceRows as unknown as UnpaidInvoiceLine[]).map((i) => ({
      currency: i.currency,
      amount: Number(i.amount),
      count: i.count,
      overdue: i.overdue,
    })),
    levies: tax.totalLevies,
    monthlyReserve: tax.monthlyReserve,
    ratesYear: tax.ratesYear,
    ratesMatchYear: tax.ratesMatchYear,
  }
}

/**
 * Celá obrazovka Dnes jedním požadavkem: věci k vyřízení (6 dotazů), peníze
 * za měsíc (2) a karta Diktování (1, ZakazIQ Voice, VO10) jdou v jedné dávce.
 * Odděleně by to byla víc kol v jedné vlně a navigace na Dnes by stála víc
 * než dvě (menu + obsah).
 *
 * Diktování je na konci dávky: databáze bez migrace 138 shodí transakci,
 * `batchTolerant` pak zkusí dotazy jednotlivě a karta se jen neukáže. Takových
 * kol je víc, proto se 138 nasazuje spolu s kódem (VO12).
 */
export async function loadTodayScreen(
  todayIso: string = getPragueTodayISO(),
): Promise<{ data: TodayData; money: MonthMoney; voice: VoiceToday | null }> {
  const month = todayIso.slice(0, 7)
  const year = Number(todayIso.slice(0, 4))
  const now = new Date()
  const today = todayQueries(now)
  // `batchTolerant` snese chybějící tabulku z pozdějších migrací, ale
  // „sloupec currency neexistuje" spolknout nesmí — jinak by se peníze
  // tiše nespočítaly (AD13).
  const rows = await withLedger((L) =>
    batchTolerant([...today, ...moneyQueries(L, month, year), voiceTodayQuery(todayIso)], isMissingLedgerCurrency),
  )
  return {
    data: mapToday(rows.slice(0, today.length), now),
    money: mapMoney(rows.slice(today.length, -1), month, year),
    voice: mapVoiceToday(rows[rows.length - 1], todayIso),
  }
}
