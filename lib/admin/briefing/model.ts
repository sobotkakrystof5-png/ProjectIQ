// Ranní přehled (R-190, RP01): z řádků databáze sestaví sekce pro e-mail
// v 7:00 i blok na Dnes. Čisté funkce bez DB a bez AI — dotazy jsou
// v `load.ts`, text e-mailu v `email.ts`.
//
// Pravidla (R-190):
// * Horká nabídka = klient ji otevřel za posledních 48 h a ještě nevybral.
//   Patří do „Komu volat", dokud je čerstvá (D-RP3).
// * Nabídka bez reakce = odeslaná přesně před 3 nebo 7 dny (pražské dny),
//   pořád bez výběru. Připomene se jen v ty dva dny, ne každé ráno.
// * Komu volat = horké nabídky + Hovory s příští akcí dnes nebo zmeškanou
//   + cold calling „Zavolat znovu" na dnešek a zmeškané.
// * Prázdný den = žádný e-mail. Včerejší cold calling je jen informace,
//   sám o sobě e-mail neposílá.

import { daysBetween, formatClock, formatDayShort, formatRelativeDay, pragueParts } from '@/lib/ws/time'
import { plural } from '@/lib/ws/plural'
import { formatMoney } from '@/lib/money-currency'

/** Ranní e-mail chodí od 7:00 pražského času (D-RP1). */
export const BRIEFING_FROM_HOUR = 7
/** Okno „horké" nabídky v hodinách (D-RP2). */
export const HOT_OFFER_HOURS = 48
/** Ve které dny po odeslání se připomene nabídka bez reakce (D-RP2). */
export const QUIET_OFFER_DAYS: readonly number[] = [3, 7]
/** Nejvíc řádků v jedné sekci; zbytek je „a další N". */
export const BRIEFING_MAX_LINES = 8

export type BriefingMeeting = {
  id: string
  at: string
  title: string
  who: string | null
  href: string
  joinUrl: string | null
}

export type BriefingColdCall = { id: string; company: string; at: string; href: string }

export type BriefingLeadCall = {
  id: string
  company: string
  action: string | null
  /** Den příští akce, YYYY-MM-DD. */
  date: string
  /** Čas příští akce „HH:MM", nebo null (během dne). */
  time: string | null
  contactId: string | null
  href: string
}

export type BriefingOffer = {
  id: string
  company: string
  contactId: string | null
  href: string
  sentAt: string
  lastOpenedAt: string | null
  openCount: number
}

export type BriefingInvoice = {
  id: string
  number: string
  clientName: string | null
  dueOn: string
  amount: number
  currency: string
}

export type BriefingRequest = { id: string; clientName: string; summary: string | null }

export type BriefingColdDay = { calls: number; meetings: number; goal: number }

/** Povinnost ze smlouvy s termínem do týdne nebo po termínu (R-205, SM06). */
export type BriefingObligation = { id: string; contractId: string; title: string; contract: string; dueOn: string; party: 'us' | 'client' }

export type BriefingInput = {
  /** Dnešní pražský den, YYYY-MM-DD. */
  today: string
  now: Date
  meetings: BriefingMeeting[]
  coldCallbacks: BriefingColdCall[]
  leadCalls: BriefingLeadCall[]
  /** Odeslané nabídky bez výběru; rozřadí je `classifyOffer`. */
  offers: BriefingOffer[]
  overdueInvoices: BriefingInvoice[]
  dueToday: BriefingInvoice[]
  drafts: { count: number; deposits: number }
  requests: BriefingRequest[]
  coldYesterday: BriefingColdDay | null
  /** Smlouvy (R-205); bez migrace 190 prázdné. */
  obligations?: BriefingObligation[]
}

/** Odkud řádek je. Dnes podle toho vynechá, co už ukazuje jinde. */
export type BriefingLineKind =
  | 'meeting'
  | 'hot_offer'
  | 'lead_call'
  | 'cold_call'
  | 'quiet_offer'
  | 'draft'
  | 'overdue_invoice'
  | 'due_invoice'
  | 'request'
  | 'cold_day'
  | 'obligation'

export type BriefingLine = {
  kind: BriefingLineKind
  text: string
  detail: string | null
  /** Odkaz do adminu (relativní). */
  href: string
  /** Odkaz na Google Meet, když schůzka nějaký má. */
  joinUrl?: string | null
}

export type BriefingSectionKey = 'meetings' | 'calls' | 'offers' | 'money' | 'requests' | 'contracts' | 'cold'

export type BriefingSection = {
  key: BriefingSectionKey
  title: string
  /** Kolik věcí sekce celkem nese (i těch, co se nevešly do řádků). */
  count: number
  lines: BriefingLine[]
  /** Kolik řádků se nevešlo. */
  more: number
  /** Kam vede „otevřít vše". */
  href: string
}

export type Briefing = {
  today: string
  sections: BriefingSection[]
}

/** Sekce, které nesou něco k udělání. Cold calling včera je jen informace. */
const ACTIONABLE: ReadonlySet<BriefingSectionKey> = new Set(['meetings', 'calls', 'offers', 'money', 'requests', 'contracts'])

const clock = (at: string): string => formatClock(at)

/** „dnes v 8:15", „včera v 21:40", „po 7. 12. v 9:00" */
function whenPhrase(at: string, today: string): string {
  return `${formatRelativeDay(pragueParts(at).date, today)} v ${clock(at)}`
}

export function classifyOffer(offer: BriefingOffer, now: Date, today: string): 'hot' | 'quiet' | null {
  if (offer.lastOpenedAt) {
    const age = now.getTime() - Date.parse(offer.lastOpenedAt)
    if (age >= 0 && age <= HOT_OFFER_HOURS * 3_600_000) return 'hot'
  }
  const days = daysBetween(pragueParts(offer.sentAt).date, today)
  return QUIET_OFFER_DAYS.includes(days) ? 'quiet' : null
}

function section(
  key: BriefingSectionKey,
  title: string,
  href: string,
  lines: BriefingLine[],
  count: number = lines.length,
): BriefingSection | null {
  if (lines.length === 0) return null
  const shown = lines.slice(0, BRIEFING_MAX_LINES)
  return { key, title, href, count, lines: shown, more: Math.max(count - shown.length, 0) }
}

function meetingsSection(input: BriefingInput): BriefingSection | null {
  const lines = [...input.meetings]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((m) => ({ kind: 'meeting' as const, text: `${clock(m.at)} · ${m.title}`, detail: m.who, href: m.href, joinUrl: m.joinUrl }))
  return section('meetings', 'Schůzky dnes', '/dashboard/schuzky', lines)
}

function callsSection(input: BriefingInput, hot: BriefingOffer[]): BriefingSection | null {
  const { today } = input
  const hotContacts = new Set(hot.map((o) => o.contactId).filter((id): id is string => Boolean(id)))

  const offerLines: BriefingLine[] = hot
    .sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? ''))
    .map((o) => ({
      kind: 'hot_offer' as const,
      text: o.company,
      detail: `Klient otevřel nabídku ${whenPhrase(o.lastOpenedAt as string, today)}${o.openCount > 1 ? ` (už ${o.openCount}×)` : ''}, zatím nevybral. Zavolejte, dokud je čerstvá.`,
      href: o.href,
    }))

  // Kontakt s horkou nabídkou už v seznamu je, druhý řádek z Hovorů by ho zdvojil.
  const leadLines: BriefingLine[] = input.leadCalls
    .filter((l) => !(l.contactId && hotContacts.has(l.contactId)))
    .sort((a, b) => `${a.date}T${a.time ?? '99:99'}`.localeCompare(`${b.date}T${b.time ?? '99:99'}`))
    .map((l) => {
      const when = l.date < today ? `zmeškané, mělo být ${formatDayShort(l.date)}` : l.time ? `v ${l.time.slice(0, 5).replace(/^0/, '')}` : 'během dne'
      return { kind: 'lead_call' as const, text: l.company, detail: [l.action?.trim() || 'Ozvat se', when].join(' · '), href: l.href }
    })

  const coldLines: BriefingLine[] = [...input.coldCallbacks]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((c) => {
      const missed = pragueParts(c.at).date < today
      return {
        kind: 'cold_call' as const,
        text: c.company,
        detail: `Cold calling · ${missed ? `zmeškané, mělo být ${whenPhrase(c.at, today)}` : `zavolat znovu v ${clock(c.at)}`}`,
        href: c.href,
      }
    })

  return section('calls', 'Komu dnes volat', '/dashboard/calls', [...offerLines, ...leadLines, ...coldLines])
}

function offersSection(quiet: BriefingOffer[], today: string): BriefingSection | null {
  const lines = quiet
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    .map((o) => {
      const days = daysBetween(pragueParts(o.sentAt).date, today)
      const ago = `Odeslaná před ${plural(days, ['dnem', 'dny', 'dny'])}`
      return {
        kind: 'quiet_offer' as const,
        text: o.company,
        detail: o.openCount === 0 ? `${ago}, klient ji zatím neotevřel.` : `${ago}, klient ji otevřel (${o.openCount}×), ale nevybral.`,
        href: o.href,
      }
    })
  return section('offers', 'Nabídky bez reakce', '/dashboard/nabidky', lines)
}

function moneySection(input: BriefingInput): BriefingSection | null {
  const invoiceLine = (i: BriefingInvoice, kind: BriefingLineKind, detail: string): BriefingLine => ({
    kind,
    text: `Faktura ${i.number}${i.clientName ? ` · ${i.clientName}` : ''}`,
    detail: `${formatMoney(i.amount, i.currency)} · ${detail}`,
    href: `/dashboard/faktury/${i.id}`,
  })
  const overdue = [...input.overdueInvoices]
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    .map((i) => {
      const late = Math.max(daysBetween(i.dueOn, input.today), 1)
      return invoiceLine(i, 'overdue_invoice', `${plural(late, ['den', 'dny', 'dní'])} po splatnosti`)
    })
  const due = input.dueToday.map((i) => invoiceLine(i, 'due_invoice', 'splatná dnes'))
  const drafts: BriefingLine[] =
    input.drafts.count > 0
      ? [
          {
            kind: 'draft' as const,
            text: `${plural(input.drafts.count, ['koncept faktury čeká', 'koncepty faktur čekají', 'konceptů faktur čeká'])} na schválení`,
            detail: input.drafts.deposits > 0 ? `Z toho ${plural(input.drafts.deposits, ['záloha', 'zálohy', 'záloh'])} z přijaté nabídky.` : null,
            href: '/dashboard/faktury#ke-schvaleni',
          },
        ]
      : []
  // Koncepty nahoru: tam je jedna akce (Schválit a poslat), u faktur po splatnosti je to telefon.
  return section('money', 'Peníze', '/dashboard/faktury', [...drafts, ...overdue, ...due], drafts.length + overdue.length + due.length)
}

function requestsSection(input: BriefingInput): BriefingSection | null {
  const lines = input.requests.map((r) => ({
    kind: 'request' as const,
    text: r.clientName,
    detail: r.summary?.trim() || null,
    href: '/dashboard/pozadavky',
  }))
  return section('requests', 'Požadavky klientů', '/dashboard/pozadavky', lines)
}

function contractsSection(input: BriefingInput): BriefingSection | null {
  const lines = [...(input.obligations ?? [])]
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    .map((o) => {
      const left = daysBetween(input.today, o.dueOn)
      const when =
        left < 0 ? `${plural(-left, ['den', 'dny', 'dní'])} po termínu` : left === 0 ? 'dnes' : left === 1 ? 'zítra' : `za ${plural(left, ['den', 'dny', 'dní'])}`
      return {
        kind: 'obligation' as const,
        text: o.title,
        detail: `${o.party === 'client' ? 'Na klientovi · ' : ''}${o.contract} · ${when}`,
        href: `/dashboard/smlouvy/${o.contractId}#povinnosti`,
      }
    })
  return section('contracts', 'Ze smluv', '/dashboard/smlouvy', lines)
}

function coldSection(day: BriefingColdDay | null): BriefingSection | null {
  if (!day || (day.calls === 0 && day.meetings === 0)) return null
  const goal = day.calls >= day.goal ? 'Denní cíl splněný.' : `Cíl je ${plural(day.goal, ['hovor', 'hovory', 'hovorů'])} za den.`
  return section('cold', 'Cold calling včera', '/dashboard/cold-calling', [
    {
      kind: 'cold_day',
      text: `${plural(day.calls, ['hovor', 'hovory', 'hovorů'])}, ${plural(day.meetings, ['domluvená schůzka', 'domluvené schůzky', 'domluvených schůzek'])}`,
      detail: goal,
      href: '/dashboard/cold-calling',
    },
  ])
}

/** Sekce v pevném pořadí, prázdné vynechané. */
export function buildBriefing(input: BriefingInput): Briefing {
  const hot: BriefingOffer[] = []
  const quiet: BriefingOffer[] = []
  for (const offer of input.offers) {
    const kind = classifyOffer(offer, input.now, input.today)
    if (kind === 'hot') hot.push(offer)
    else if (kind === 'quiet') quiet.push(offer)
  }
  const sections = [
    meetingsSection(input),
    callsSection(input, hot),
    offersSection(quiet, input.today),
    moneySection(input),
    requestsSection(input),
    contractsSection(input),
    coldSection(input.coldYesterday),
  ].filter((s): s is BriefingSection => s !== null)
  return { today: input.today, sections }
}

/** Je co hlásit? Bez věci k udělání ranní e-mail nejde. */
export function isBriefingEmpty(briefing: Briefing): boolean {
  return !briefing.sections.some((s) => ACTIONABLE.has(s.key))
}

const SUBJECT_FORMS: Partial<Record<BriefingSectionKey, readonly [string, string, string]>> = {
  meetings: ['schůzka', 'schůzky', 'schůzek'],
  calls: ['hovor', 'hovory', 'hovorů'],
  offers: ['nabídka bez reakce', 'nabídky bez reakce', 'nabídek bez reakce'],
  money: ['věc k penězům', 'věci k penězům', 'věcí k penězům'],
  requests: ['požadavek klienta', 'požadavky klientů', 'požadavků klientů'],
  contracts: ['povinnost ze smlouvy', 'povinnosti ze smluv', 'povinností ze smluv'],
}

/** „Dnes 10. 12.: 2 schůzky, 4 hovory, 1 věc k penězům" */
export function briefingSubject(briefing: Briefing): string {
  const [, m, d] = briefing.today.split('-').map(Number)
  const parts = briefing.sections
    .map((s) => {
      const forms = SUBJECT_FORMS[s.key]
      return forms ? plural(s.count, forms) : null
    })
    .filter((p): p is string => p !== null)
  return `Dnes ${d}. ${m}.: ${parts.join(', ')}`
}

/** Počty do souhrnného řádku na Dnes. */
export function briefingCounts(briefing: Briefing): { key: BriefingSectionKey; label: string; href: string }[] {
  return briefing.sections
    .filter((s) => SUBJECT_FORMS[s.key])
    .map((s) => ({ key: s.key, label: plural(s.count, SUBJECT_FORMS[s.key] as readonly [string, string, string]), href: s.href }))
}

/**
 * Co z přehledu ukázat na Dnes pod řádkem s počty. Schůzky, Hovory, cold
 * calling „Zavolat znovu", faktury po splatnosti a požadavky má Dnes vlastní
 * (sekce a karta cold callingu), tak se tu neopakují.
 */
const TODAY_EXTRA: ReadonlySet<BriefingLineKind> = new Set(['hot_offer', 'quiet_offer', 'draft', 'due_invoice', 'obligation', 'cold_day'])

export const TODAY_EXTRA_LABELS: Partial<Record<BriefingLineKind, string>> = {
  hot_offer: 'Horká nabídka',
  quiet_offer: 'Bez reakce',
  draft: 'Ke schválení',
  due_invoice: 'Splatná dnes',
  obligation: 'Ze smlouvy',
  cold_day: 'Cold calling včera',
}

export function todayExtras(briefing: Briefing): BriefingLine[] {
  return briefing.sections.flatMap((s) => s.lines.filter((l) => TODAY_EXTRA.has(l.kind)))
}
