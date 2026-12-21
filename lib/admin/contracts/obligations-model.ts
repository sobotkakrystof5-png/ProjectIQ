import { z } from 'zod'
import { addDays, daysBetween } from '@/lib/ws/time'
import { cleanLine, noticeDeadline } from './model'

/**
 * Povinnosti ze smluv (R-205, SM06) — čistá část: kdy je termín, kdy
 * připomenout, posun opakované povinnosti a termíny, které plynou ze smlouvy
 * samotné (konec platnosti, poslední den výpovědi).
 */

export type ObligationStatus = 'suggested' | 'active' | 'done' | 'dropped'
export type ObligationParty = 'us' | 'client'
export type Recurrence = 'monthly' | 'yearly' | null

export type Obligation = {
  id: string
  contractId: string
  party: ObligationParty
  title: string
  detail: string | null
  dueOn: string | null
  recurrence: Recurrence
  recurrenceDay: number | null
  remindDays: number[]
  status: ObligationStatus
  source: 'manual' | 'ai'
  articleKey: string | null
  clientVisible: boolean
  doneAt: string | null
  lastRemindedFor: string | null
}

export const OBLIGATION_TITLE_MAX = 300
export const OBLIGATION_DETAIL_MAX = 2000

/** Klíče článku, které označují povinnosti odvozené ze samotné smlouvy (synchronizují se samy). */
export const DEADLINE_KEYS = { end: '_konec_platnosti', notice: '_vypovedni_lhuta' } as const

const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

/** Další termín měsíční povinnosti po daném dni (den v měsíci, krácený na konec měsíce). */
export function nextMonthly(after: string, day: number): string {
  const [y, m] = after.split('-').map(Number)
  let year = y
  let month = m + 1
  if (month > 12) {
    month = 1
    year++
  }
  const d = Math.min(day, lastDayOf(year, month))
  return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Termín po splnění: měsíční o měsíc dál, roční o rok, jednorázová žádný. */
export function nextDue(o: Pick<Obligation, 'dueOn' | 'recurrence' | 'recurrenceDay'>): string | null {
  if (!o.dueOn) return null
  if (o.recurrence === 'monthly' && o.recurrenceDay) return nextMonthly(o.dueOn, o.recurrenceDay)
  if (o.recurrence === 'yearly') {
    const [y, m, d] = o.dueOn.split('-').map(Number)
    const day = Math.min(d, lastDayOf(y + 1, m))
    return `${y + 1}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }
  return null
}

/** Má se dnes připomenout? Týden a den předem (podle `remindDays`), nejvýš jednou za den. */
export function shouldRemind(o: Pick<Obligation, 'status' | 'dueOn' | 'remindDays' | 'lastRemindedFor'>, today: string): boolean {
  if (o.status !== 'active' || !o.dueOn) return false
  if (o.lastRemindedFor === today) return false
  const left = daysBetween(today, o.dueOn)
  return o.remindDays.includes(left)
}

/** Věta do zvonku a ranního přehledu. */
export function dueText(dueOn: string, today: string): string {
  const left = daysBetween(today, dueOn)
  if (left < 0) return `po termínu ${-left} ${-left === 1 ? 'den' : -left < 5 ? 'dny' : 'dní'}`
  if (left === 0) return 'dnes'
  if (left === 1) return 'zítra'
  return `za ${left} ${left < 5 ? 'dny' : 'dní'}`
}

/** Termíny, které plynou ze smlouvy samé (konec platnosti, poslední den výpovědi). */
export function contractDeadlines(c: { validTo: string | null; noticeDays: number | null; autoRenew: boolean }): {
  key: string
  title: string
  dueOn: string
}[] {
  const out: { key: string; title: string; dueOn: string }[] = []
  if (c.validTo && !c.autoRenew) out.push({ key: DEADLINE_KEYS.end, title: 'Konec platnosti smlouvy', dueOn: c.validTo })
  const notice = noticeDeadline(c.validTo, c.noticeDays)
  if (notice) {
    out.push({
      key: DEADLINE_KEYS.notice,
      title: c.autoRenew ? 'Poslední den výpovědi, jinak se smlouva prodlouží' : 'Poslední den výpovědi',
      dueOn: notice,
    })
  }
  return out
}

/** Povinnosti z etap zakázky (smlouva o dílo): dodat etapu do jejího termínu. */
export function phaseObligations(phases: readonly { name: string; dueDate: string | null }[], today: string): { title: string; dueOn: string }[] {
  return phases
    .filter((p) => p.dueDate && p.dueDate >= today)
    .map((p) => ({ title: cleanLine(`Dodat etapu: ${p.name}`, OBLIGATION_TITLE_MAX), dueOn: p.dueDate! }))
}

// ---------------------------------------------------------------- Návrh od AI

export const obligationsAiSchema = z.object({
  obligations: z
    .array(
      z.object({
        party: z.enum(['us', 'client']).describe('us = Kryštof / VIZEON, client = klient.'),
        title: z.string().describe('Krátce, co je potřeba udělat, např. „Poslat měsíční report“.'),
        detail: z.string().describe('Podrobnost z článku, nebo prázdné.'),
        dueOn: z.string().describe('Termín YYYY-MM-DD, jen když ze smlouvy plyne přesné datum. Jinak prázdné.'),
        monthlyDay: z.number().nullable().describe('U povinnosti každý měsíc den v měsíci (1–31), jinak null.'),
        articleKey: z.string().describe('Klíč článku, ze kterého povinnost plyne.'),
      }),
    )
    .describe('Jen povinnosti s termínem nebo opakováním. Obecná ujednání bez termínu vynech.'),
})
export type ObligationsAi = z.infer<typeof obligationsAiSchema>

export type CleanSuggestion = {
  party: ObligationParty
  title: string
  detail: string | null
  dueOn: string | null
  recurrence: Recurrence
  recurrenceDay: number | null
  articleKey: string | null
}

const isoDay = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(`${v.trim()}T00:00:00Z`)) ? v.trim() : null)

/** Uklidí návrhy od AI: bez termínu i opakování nic, měsíční dostane první termín od dneška. */
export function cleanSuggestions(out: ObligationsAi, articleKeys: readonly string[], today: string): CleanSuggestion[] {
  const keys = new Set(articleKeys)
  return out.obligations.slice(0, 20).flatMap((o) => {
    const title = cleanLine(o.title, OBLIGATION_TITLE_MAX)
    if (!title) return []
    const day = typeof o.monthlyDay === 'number' && Number.isInteger(o.monthlyDay) && o.monthlyDay >= 1 && o.monthlyDay <= 31 ? o.monthlyDay : null
    let dueOn = isoDay(o.dueOn)
    if (day) {
      const [y, m] = today.split('-').map(Number)
      const thisMonth = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, lastDayOf(y, m))).padStart(2, '0')}`
      dueOn = thisMonth >= today ? thisMonth : nextMonthly(today, day)
    }
    if (!dueOn) return []
    return [
      {
        party: o.party,
        title,
        detail: cleanLine(o.detail, OBLIGATION_DETAIL_MAX) || null,
        dueOn,
        recurrence: day ? ('monthly' as const) : null,
        recurrenceDay: day,
        articleKey: keys.has(o.articleKey) ? o.articleKey : null,
      },
    ]
  })
}

/** Den připomínky do Efektivity: den termínu (nebo dnešek, když termín už je). */
export function diaryDayFor(dueOn: string, today: string): string {
  return dueOn < today ? today : dueOn
}

export { addDays }

/** E-mail klientovi o jeho povinnosti ze smlouvy (SM07, `contracts.client_reminders`). */
export function clientReminderEmail(input: {
  title: string
  detail: string | null
  dueOn: string
  today: string
  contractName: string
  senderName: string
  clientSpace: boolean
}): { subject: string; text: string } {
  const [y, m, d] = input.dueOn.split('-').map(Number)
  const date = `${d}. ${m}. ${y}`
  const lines = [
    'Dobrý den,',
    '',
    `jen připomínám, že podle smlouvy ${input.contractName} je do ${date} (${dueText(input.dueOn, input.today)}) potřeba:`,
    input.title,
  ]
  if (input.detail) lines.push('', input.detail)
  if (input.clientSpace) lines.push('', 'Smlouvu i přehled termínů najdete ve svém klientském prostoru u zakázky.')
  lines.push('', 'Kdyby se to nestihlo nebo bylo potřeba něco změnit, stačí odpovědět na tenhle e-mail.', '', input.senderName || 'Kryštof Sobotka')
  return { subject: `Připomínka ze smlouvy: ${input.title}`.slice(0, 200), text: lines.join('\n') }
}
