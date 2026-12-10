/**
 * Podklady ke schůzce (R-191, RP02): tvar dat a čisté funkce. Načtení je
 * v `prep.ts`, tady jen skládání a pravidla „Na co se zeptat" (D-RP6) bez AI:
 * podle toho, co o klientovi chybí nebo visí.
 */
import { daysBetween, pragueParts } from '@/lib/ws/time'
import { formatMoney } from '@/lib/money-currency'
import { plural } from '@/lib/ws/plural'
import { VARIANT_NAMES } from '@/lib/admin/offers/pricing'

export type PrepContact = {
  id: string
  name: string
  company: string | null
  email: string | null
  phone: string | null
  ico: string | null
  source: string | null
}

export type PrepHistoryKind = 'note' | 'cold' | 'lead'
export type PrepHistoryItem = { at: string; kind: PrepHistoryKind; text: string }

export type PrepResearch = {
  status: string
  createdAt: string
  /** Jen u hotového rozboru. */
  summary: string | null
  webState: 'none' | 'outdated' | 'ok' | 'good' | null
  webUrl: string | null
  askClient: string[]
  typicalJob: { min: number | null; max: number | null } | null
}

export type PrepOffer = {
  id: string
  company: string
  status: string
  sentAt: string | null
  openCount: number
  lastOpenedAt: string | null
  chosenVariant: string | null
  variants: { name: string; price: number }[]
}

export type PrepProject = { id: string; name: string; status: string | null; price: number | null; url: string | null }

export type PrepInvoice = {
  id: string
  number: string
  amount: number
  currency: string
  dueOn: string | null
  paidOn: string | null
  cancelled: boolean
  sentAt: string | null
  /** Stav doručení od Resendu (R-146), když e-mail s fakturou odešel. */
  delivery: string | null
}

export type PrepRequest = { id: string; summary: string; status: string; createdAt: string }

export type PrepPastMeeting = {
  id: string
  title: string
  at: string
  summary: string | null
  openQuestions: string[]
}

export type MeetingPrep = {
  meeting: { id: string; title: string; startsAt: string; endsAt: string; meetUrl: string | null; note: string | null }
  contact: PrepContact | null
  history: PrepHistoryItem[]
  research: PrepResearch | null
  offers: PrepOffer[]
  projects: PrepProject[]
  invoices: PrepInvoice[]
  requests: PrepRequest[]
  pastMeetings: PrepPastMeeting[]
  /** Nejvyšší odhad hodnoty z Hovorů (Kč), když ho někdo zapsal. */
  budget: number | null
  /** Web firmy, jak ho známe (cold calling, rozbor, zakázka). */
  website: string | null
}

export type PrepQuestion = { text: string; source: 'rule' | 'meeting' | 'research' }

/** Víc otázek na jednu schůzku nikdo nepřečte. */
export const PREP_MAX_QUESTIONS = 8
/** Kolik položek historie ukázat. */
export const PREP_HISTORY_LIMIT = 12

export const OFFER_STATUS_LABELS: Record<string, string> = {
  draft: 'Koncept',
  sent: 'Odeslaná',
  accepted: 'Přijatá',
  declined: 'Odmítnutá',
  negotiating: 'Jednáme',
  no_reply: 'Bez odpovědi',
}

export const VARIANT_LABELS: Record<string, string> = VARIANT_NAMES

export function invoiceState(inv: PrepInvoice, today: string): 'paid' | 'cancelled' | 'overdue' | 'open' {
  if (inv.cancelled) return 'cancelled'
  if (inv.paidOn) return 'paid'
  if (inv.dueOn && inv.dueOn < today) return 'overdue'
  return 'open'
}

/** Nezaplacené a zaplacené částky po měnách (měny se nesčítají). */
export function moneyTotals(invoices: PrepInvoice[], today: string): { paid: string[]; unpaid: string[] } {
  const paid = new Map<string, number>()
  const unpaid = new Map<string, number>()
  for (const inv of invoices) {
    const state = invoiceState(inv, today)
    if (state === 'cancelled') continue
    const bucket = state === 'paid' ? paid : unpaid
    bucket.set(inv.currency, (bucket.get(inv.currency) ?? 0) + inv.amount)
  }
  const fmt = (m: Map<string, number>) => [...m.entries()].map(([cur, sum]) => formatMoney(sum, cur))
  return { paid: fmt(paid), unpaid: fmt(unpaid) }
}

/** „3. 12." z ISO dne. */
export function dayMonth(iso: string): string {
  const [, m, d] = iso.split('-').map(Number)
  return `${d}. ${m}.`
}

/** Den po pražsku z okamžiku (pro porovnání se splatností). */
export function prepToday(now: Date): string {
  return pragueParts(now).date
}

/**
 * Na co se zeptat (D-RP6): pravidla nad tím, co chybí nebo visí, pak otevřené
 * body z minulé schůzky a otázky z rozboru firmy. Bez kontaktu nic.
 */
export function prepQuestions(prep: MeetingPrep, now: Date): PrepQuestion[] {
  if (!prep.contact) return []
  const today = prepToday(now)
  const out: PrepQuestion[] = []
  const rule = (text: string) => out.push({ text, source: 'rule' })

  for (const inv of prep.invoices) {
    if (invoiceState(inv, today) !== 'overdue' || !inv.dueOn) continue
    const days = daysBetween(inv.dueOn, today)
    rule(`Faktura ${inv.number} je ${plural(days, ['den', 'dny', 'dní'])} po splatnosti (${formatMoney(inv.amount, inv.currency)}). Kdy přijde platba?`)
  }

  const sent = prep.offers.filter((o) => o.status === 'sent' && !o.chosenVariant)
  for (const o of sent) {
    const when = o.sentAt ? ` z ${dayMonth(pragueParts(new Date(o.sentAt)).date)}` : ''
    if (o.openCount === 0) rule(`Nabídku${when} zatím neotevřel. Dorazila mu?`)
    else rule(`Nabídku${when} otevřel ${o.openCount}×, variantu zatím nevybral. Která mu dává smysl a co brání rozhodnutí?`)
  }

  if (!prep.research || prep.research.status !== 'done') {
    rule('Rozbor firmy chybí. Čím se firma živí, kdo jsou její zákazníci a odkud dnes přicházejí?')
  }

  const hasPrice = prep.budget !== null || prep.offers.some((o) => o.sentAt) || prep.projects.some((p) => p.price !== null && p.price > 0)
  if (!hasPrice) rule('S jakým rozpočtem počítá?')

  const noWeb = prep.research?.webState === 'none' || (!prep.website && !prep.research?.webUrl)
  if (noWeb) rule('Má dnes web? Když ne, kde ho zákazníci hledají?')

  const last = prep.pastMeetings.find((m) => m.openQuestions.length > 0)
  for (const q of last?.openQuestions.slice(0, 2) ?? []) out.push({ text: q, source: 'meeting' })

  if (prep.research?.status === 'done') {
    for (const q of prep.research.askClient.slice(0, 3)) out.push({ text: q, source: 'research' })
  }

  const seen = new Set<string>()
  return out
    .filter((q) => {
      const key = q.text.trim().toLowerCase()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, PREP_MAX_QUESTIONS)
}

export const QUESTION_SOURCE_LABELS: Record<PrepQuestion['source'], string | null> = {
  rule: null,
  meeting: 'Z minulé schůzky',
  research: 'Z rozboru',
}

/** Odkaz na stránku podkladů (e-mail, panel). */
export function prepPath(eventId: string): string {
  return `/dashboard/schuzky/${eventId}/podklady`
}
