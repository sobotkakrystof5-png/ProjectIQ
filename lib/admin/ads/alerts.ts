/**
 * Upozornění Reklam (R-205, plán oddíl 7). Čisté funkce: z čísel a nastavení
 * spočítají, co právě platí. Ukládá a uklízí je `alerts-store.ts` po každé
 * synchronizaci; co přestalo platit, se samo vyřeší, skryté se 7 dní neopakuje.
 *
 * Odchylky od plánu (RK03): „Utrácí bez výsledku" hlídá jen kampaně s cílem
 * na leady (kampaň na prokliky lead nepřinese nikdy); „Unavená reklama" stojí
 * na poklesu CTR jako značka v galerii a podmínku frekvence přidá, až ji zdroj
 * dodá (RK05); „Synchronizace" zapisuje rovnou synchronizace při chybě.
 */

import { addDays } from '@/lib/ws/time'
import { isTired, type AdsWindow } from './creatives'
import type { AdsDailyRow } from './metrics'
import { alertEnabled, type AdsAlertRule, type AdsSettings } from './settings'

export type AdsAlertLevel = 'account' | 'campaign' | 'adset' | 'ad' | 'lead'

export interface AlertCandidate {
  rule: AdsAlertRule
  level: AdsAlertLevel
  externalId: string
  /** Den, ke kterému upozornění patří (u rozpočtu první den měsíce, u leadu den leadu). */
  day: string
  detail: Record<string, unknown>
}

export interface AlertCampaign {
  externalId: string
  name: string
  effectiveStatus: string | null
  objective: string | null
  /** YYYY-MM-DD začátku kampaně, nebo `null`. */
  startDay: string | null
  removed: boolean
}

export interface AlertAd {
  externalId: string
  name: string
  effectiveStatus: string | null
  removed: boolean
  recent: AdsWindow
  earlier: AdsWindow
}

export interface AlertLead {
  attributionId: string
  capturedAt: string
  capturedDay: string
  name: string | null
  campaignExt: string | null
}

export interface AlertInput {
  today: string
  settings: AdsSettings
  campaigns: readonly AlertCampaign[]
  ads: readonly AlertAd[]
  /** Denní řádky kampaní od začátku měsíce nebo posledních 14 dní (co je dřív). */
  campaignRows: readonly AdsDailyRow[]
  /** Leady z CRM podle kampaně za poslední 3 a 14 dní. */
  crmLeads3: ReadonlyMap<string, number>
  crmLeads14: ReadonlyMap<string, number>
  /** Leady z reklam starší 24 h, na které nikdo nereagoval. */
  leadsWithoutResponse: readonly AlertLead[]
}

/** Cíle kampaní, u kterých se čeká lead (pravidlo „Utrácí bez výsledku"). */
export const LEAD_OBJECTIVES: ReadonlySet<string> = new Set(['OUTCOME_LEADS', 'LEAD_GENERATION', 'OUTCOME_SALES', 'CONVERSIONS', 'MESSAGES'])
const PROBLEM_STATUSES: ReadonlySet<string> = new Set(['DISAPPROVED', 'WITH_ISSUES'])
const LIVE_STATUSES: ReadonlySet<string> = new Set(['ACTIVE', 'WITH_ISSUES', 'IN_PROCESS'])

export const EXPENSIVE_DAYS = 3
export const EXPENSIVE_MIN_LEADS = 3
export const NO_RESULT_DAYS = 14
export const NO_RESULT_MULTIPLE = 2

const round2 = (n: number) => Math.round(n * 100) / 100

function sumBy(rows: readonly AdsDailyRow[], from: string, to: string): Map<string, { spend: number; leads: number }> {
  const out = new Map<string, { spend: number; leads: number }>()
  for (const r of rows) {
    if (r.level !== 'campaign' || r.day < from || r.day > to) continue
    const s = out.get(r.externalId) ?? { spend: 0, leads: 0 }
    s.spend += r.spend
    s.leads += r.leads
    out.set(r.externalId, s)
  }
  return out
}

export function evaluateAlerts(input: AlertInput): AlertCandidate[] {
  const { today, settings } = input
  const on = (rule: AdsAlertRule) => alertEnabled(settings, rule)
  const out: AlertCandidate[] = []
  const yesterday = addDays(today, -1)
  const monthStart = `${today.slice(0, 8)}01`
  const live = input.campaigns.filter((c) => !c.removed)

  if (on('lead_no_response')) {
    for (const l of input.leadsWithoutResponse) {
      out.push({
        rule: 'lead_no_response',
        level: 'lead',
        externalId: l.attributionId,
        day: l.capturedDay,
        // Jméno se neukládá (výmaz kontaktu na žádost by ho v upozornění nechal); načte se při čtení.
        detail: { capturedAt: l.capturedAt, campaignExt: l.campaignExt },
      })
    }
  }

  if (settings.maxCpl !== null) {
    const maxCpl = settings.maxCpl
    const recent = sumBy(input.campaignRows, addDays(today, -(EXPENSIVE_DAYS - 1)), today)
    const twoWeeks = sumBy(input.campaignRows, addDays(today, -(NO_RESULT_DAYS - 1)), today)
    for (const c of live) {
      const r = recent.get(c.externalId)
      if (on('expensive_lead') && r) {
        const crm = input.crmLeads3.get(c.externalId) ?? 0
        const leads = crm > 0 ? crm : r.leads
        if (leads >= EXPENSIVE_MIN_LEADS && r.spend / leads > maxCpl) {
          out.push({
            rule: 'expensive_lead',
            level: 'campaign',
            externalId: c.externalId,
            day: today,
            detail: { name: c.name, cpl: round2(r.spend / leads), leads, spend: round2(r.spend), limit: maxCpl },
          })
        }
      }
      const w = twoWeeks.get(c.externalId)
      if (on('spend_no_result') && w && LEAD_OBJECTIVES.has(c.objective ?? '')) {
        const leads = (input.crmLeads14.get(c.externalId) ?? 0) + w.leads
        if (leads === 0 && w.spend > NO_RESULT_MULTIPLE * maxCpl) {
          out.push({
            rule: 'spend_no_result',
            level: 'campaign',
            externalId: c.externalId,
            day: today,
            detail: { name: c.name, spend: round2(w.spend), days: NO_RESULT_DAYS, limit: maxCpl },
          })
        }
      }
    }
  }

  if (on('no_spend')) {
    const y = sumBy(input.campaignRows, yesterday, yesterday)
    for (const c of live) {
      if (c.effectiveStatus !== 'ACTIVE') continue
      if (c.startDay !== null && c.startDay >= yesterday) continue
      if ((y.get(c.externalId)?.spend ?? 0) > 0) continue
      out.push({ rule: 'no_spend', level: 'campaign', externalId: c.externalId, day: today, detail: { name: c.name } })
    }
  }

  for (const a of input.ads) {
    if (a.removed) continue
    if (on('disapproved') && PROBLEM_STATUSES.has(a.effectiveStatus ?? '')) {
      out.push({ rule: 'disapproved', level: 'ad', externalId: a.externalId, day: today, detail: { name: a.name, status: a.effectiveStatus } })
    }
    if (on('fatigue') && LIVE_STATUSES.has(a.effectiveStatus ?? '') && isTired(a.recent, a.earlier)) {
      const before = a.earlier.impressions > 0 ? a.earlier.linkClicks / a.earlier.impressions : 0
      const now = a.recent.impressions > 0 ? a.recent.linkClicks / a.recent.impressions : 0
      out.push({
        rule: 'fatigue',
        level: 'ad',
        externalId: a.externalId,
        day: today,
        detail: { name: a.name, ctrBefore: Math.round(before * 10000) / 10000, ctrNow: Math.round(now * 10000) / 10000 },
      })
    }
  }

  if (settings.monthlyBudget !== null && on('budget_90')) {
    const spent = round2(input.campaignRows.filter((r) => r.level === 'campaign' && r.day >= monthStart && r.day <= today).reduce((n, r) => n + r.spend, 0))
    const share = spent / settings.monthlyBudget
    const detail = { spent, budget: settings.monthlyBudget, share: Math.round(share * 100) / 100 }
    if (share >= 1) out.push({ rule: 'budget_100', level: 'account', externalId: '', day: monthStart, detail })
    else if (share >= 0.9) out.push({ rule: 'budget_90', level: 'account', externalId: '', day: monthStart, detail })
  }

  return out
}

/** Klíč upozornění bez dne: stejné pravidlo u stejné položky. */
export const alertKey = (a: { rule: string; level: string; externalId: string }): string => `${a.rule}|${a.level}|${a.externalId}`

/** Upozornění jako věta pro seznam a Dnes. */
export function describeAlert(
  a: { rule: AdsAlertRule; detail: Record<string, unknown> },
  money: (v: number) => string,
): string {
  const d = a.detail
  const name = typeof d.name === 'string' && d.name ? d.name : null
  const n = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0))
  switch (a.rule) {
    case 'lead_no_response':
      return `${name ?? 'Lead z reklamy'} čeká přes 24 hodin na reakci.`
    case 'expensive_lead':
      return `${name ?? 'Kampaň'}: lead za 3 dny ${money(n(d.cpl))}, limit je ${money(n(d.limit))}.`
    case 'spend_no_result':
      return `${name ?? 'Kampaň'} utratila ${money(n(d.spend))} za ${n(d.days)} dní a nepřinesla žádný lead.`
    case 'no_spend':
      return `${name ?? 'Kampaň'} má běžet, ale včera nic neutratila.`
    case 'fatigue':
      return `${name ?? 'Reklama'}: míra prokliku klesla z ${(n(d.ctrBefore) * 100).toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} % na ${(n(d.ctrNow) * 100).toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} %.`
    case 'disapproved':
      return `${name ?? 'Reklama'}: Meta ji ${d.status === 'DISAPPROVED' ? 'zamítla' : 'hlásí problém'}.`
    case 'budget_90':
      return `Útrata za měsíc je ${money(n(d.spent))} z plánu ${money(n(d.budget))}.`
    case 'budget_100':
      return `Měsíční plán ${money(n(d.budget))} je vyčerpaný, utraceno ${money(n(d.spent))}.`
    case 'sync':
      return d.stale
        ? `Čísla z Mety nejsou aktuální, naposledy se načetla ${new Date(String(d.at)).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })}.`
        : 'Čísla z Mety se nepodařilo načíst. Zkusíme to znovu při další synchronizaci.'
  }
}
