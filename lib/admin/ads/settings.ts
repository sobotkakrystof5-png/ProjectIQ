import { z } from 'zod'

/**
 * Nastavení Reklam (R-205, plán 5.7) v `admin_settings.ads_settings`: cíle
 * a vypínače upozornění. Kontext podnikání pro AI přibude s rozbory (RK04).
 * Čisté funkce, aby šly použít v prohlížeči i v testech.
 */

export type AdsAlertRule =
  | 'lead_no_response'
  | 'expensive_lead'
  | 'spend_no_result'
  | 'no_spend'
  | 'fatigue'
  | 'disapproved'
  | 'budget_90'
  | 'budget_100'
  | 'sync'

export interface AdsAlertRuleInfo {
  rule: AdsAlertRule
  label: string
  /** Kdy se upozornění objeví, obyčejnou větou. */
  when: string
  /** Bez tohoto cíle pravidlo neběží. */
  needs?: 'maxCpl' | 'monthlyBudget'
}

/** Pořadí je i pořadí v Nastavení. `budget_90` a `budget_100` mají jeden vypínač (`budget`). */
export const ALERT_RULES: readonly AdsAlertRuleInfo[] = [
  { rule: 'lead_no_response', label: 'Lead bez reakce', when: 'Člověk z reklamy čeká přes 24 hodin a nikdo mu nezavolal, nenapsal ani nedomluvil schůzku.' },
  { rule: 'expensive_lead', label: 'Drahý lead', when: 'Lead za poslední 3 dny vychází dráž, než je vaše nejvyšší cena (aspoň ze 3 leadů).', needs: 'maxCpl' },
  { rule: 'spend_no_result', label: 'Utrácí bez výsledku', when: 'Kampaň na leady utratila za 14 dní víc než dvojnásobek nejvyšší ceny za lead a nepřinesla žádný.', needs: 'maxCpl' },
  { rule: 'no_spend', label: 'Neutrácí', when: 'Kampaň má běžet, ale včera neutratila nic.' },
  { rule: 'fatigue', label: 'Unavená reklama', when: 'Míra prokliku za posledních 7 dní klesla o víc než 30 % proti 7 dnům předtím.' },
  { rule: 'disapproved', label: 'Zamítnutá reklama', when: 'Meta reklamu zamítla nebo u ní hlásí problém.' },
  { rule: 'budget_90', label: 'Rozpočet', when: 'Útrata za měsíc přešla 90 % a 100 % měsíčního plánu.', needs: 'monthlyBudget' },
  { rule: 'sync', label: 'Synchronizace', when: 'Čísla z Mety se nepodařilo načíst, nebo se přes 26 hodin nenačetla.' },
]

export const ALERT_LABELS: Record<AdsAlertRule, string> = {
  lead_no_response: 'Lead bez reakce',
  expensive_lead: 'Drahý lead',
  spend_no_result: 'Utrácí bez výsledku',
  no_spend: 'Neutrácí',
  fatigue: 'Unavená reklama',
  disapproved: 'Zamítnutá reklama',
  budget_90: 'Rozpočet z 90 % vyčerpaný',
  budget_100: 'Rozpočet vyčerpaný',
  sync: 'Synchronizace se nepovedla',
}

export const isAlertRule = (v: unknown): v is AdsAlertRule => typeof v === 'string' && v in ALERT_LABELS

/** Vypínač pravidla (oba rozpočty mají jeden). */
export const toggleKeyOf = (rule: AdsAlertRule): AdsAlertRule => (rule === 'budget_100' ? 'budget_90' : rule)

export interface AdsSettings {
  /** Měsíční plán útraty v měně účtu. */
  monthlyBudget: number | null
  /** Nejvyšší přijatelná cena za lead. */
  maxCpl: number | null
  /** Cílová cena za klienta. */
  targetCostPerClient: number | null
  /** Průměrná hodnota zakázky (odhad návratnosti, když chybí tržby). */
  avgDealValue: number | null
  /** Vypnutá pravidla; chybějící = zapnuté. */
  disabledAlerts: AdsAlertRule[]
}

export const DEFAULT_ADS_SETTINGS: AdsSettings = {
  monthlyBudget: null,
  maxCpl: null,
  targetCostPerClient: null,
  avgDealValue: null,
  disabledAlerts: [],
}

const amount = z.union([z.number(), z.null()]).transform((v) => (v === null || !Number.isFinite(v) || v <= 0 ? null : Math.round(v * 100) / 100))

export const adsSettingsSchema = z.object({
  monthlyBudget: amount.pipe(z.number().max(10_000_000).nullable()),
  maxCpl: amount.pipe(z.number().max(1_000_000).nullable()),
  targetCostPerClient: amount.pipe(z.number().max(10_000_000).nullable()),
  avgDealValue: amount.pipe(z.number().max(100_000_000).nullable()),
  disabledAlerts: z.array(z.string()).max(20).transform((xs) => [...new Set(xs.filter(isAlertRule).map(toggleKeyOf))]),
})

/** Čtení nikdy nespadne: neznámé nebo vadné hodnoty = výchozí. */
export function parseAdsSettings(raw: unknown): AdsSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ADS_SETTINGS }
  const r = raw as Record<string, unknown>
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
  return {
    monthlyBudget: num(r.monthlyBudget),
    maxCpl: num(r.maxCpl),
    targetCostPerClient: num(r.targetCostPerClient),
    avgDealValue: num(r.avgDealValue),
    disabledAlerts: Array.isArray(r.disabledAlerts) ? [...new Set(r.disabledAlerts.filter(isAlertRule).map(toggleKeyOf))] : [],
  }
}

export const alertEnabled = (settings: AdsSettings, rule: AdsAlertRule): boolean => !settings.disabledAlerts.includes(toggleKeyOf(rule))
