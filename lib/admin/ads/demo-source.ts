/**
 * Ukázkový zdroj dat pro Reklamy (R-205, D-R5). Vymyšlený účet se stejným
 * tvarem dat jako Meta, aby šlo postavit a vyzkoušet celou sekci dřív, než
 * se napojí Marketing API (RK05). Účet se uloží s `is_demo` a v rozhraní nese
 * štítek „Ukázková data"; na produkci se nenačítá (`demoAllowed`).
 *
 * Data jsou deterministická: tentýž den dá vždy stejná čísla (testy, snímky).
 * Sada má součty svých reklam a kampaň součty svých sad, jako u Mety.
 */

import { addDays, pragueToday } from '@/lib/ws/time'
import type { AdsCreative, AdsLevel } from './model'
import type { AdsSource, SourceAccount, SourceAd, SourceAdset, SourceCampaign, SourceDailyRow, SourceStructure } from './source'

export const DEMO_ACCOUNT_EXT = 'demo-ucet'

/** Ukázková data jen mimo produkci (Vercel Production je nikdy nenačte). */
export const demoAllowed = (): boolean => process.env.VERCEL_ENV !== 'production'

interface DemoAd {
  ext: string
  name: string
  creative: AdsCreative
  /** Podíl prokliků na zobrazení. */
  ctr: number
  /** Podíl leadů na proklik. */
  leadRate: number
  /** Od kolika dní zpět klesá CTR (únava kreativy). */
  fatigueDays?: number
}

interface DemoAdset {
  ext: string
  name: string
  optimizationGoal: string
  targeting: Record<string, unknown>
  share: number
  ads: DemoAd[]
}

interface DemoCampaign {
  ext: string
  name: string
  objective: string
  status: 'ACTIVE' | 'PAUSED'
  dailyBudget: number | null
  lifetimeBudget: number | null
  startDaysAgo: number
  stopDaysAgo?: number
  resultType: 'lead' | 'link_click'
  adsets: DemoAdset[]
}

const PLATFORMS = ['facebook', 'instagram']

const CAMPAIGNS: DemoCampaign[] = [
  {
    ext: 'demo-c1',
    name: 'Weby pro řemeslníky — poptávky',
    objective: 'OUTCOME_LEADS',
    status: 'ACTIVE',
    dailyBudget: 250,
    lifetimeBudget: null,
    startDaysAgo: 75,
    resultType: 'lead',
    adsets: [
      {
        ext: 'demo-s1',
        name: 'Řemeslníci 25–55, Praha + 40 km',
        optimizationGoal: 'LEAD_GENERATION',
        targeting: {
          age_min: 25,
          age_max: 55,
          geo_locations: { cities: [{ name: 'Praha', radius: 40, distance_unit: 'kilometer' }] },
          flexible_spec: [{ interests: [{ name: 'Stavebnictví' }, { name: 'Řemeslo' }] }],
          publisher_platforms: PLATFORMS,
        },
        share: 0.6,
        ads: [
          {
            ext: 'demo-a1',
            name: 'Video: web hotový za 14 dní',
            creative: { format: 'video', title: 'Web hotový za 14 dní', body: 'Postavíme vám web, který přivádí poptávky. Ukázku máte do týdne.', callToAction: 'GET_QUOTE', linkUrl: 'https://vizeon.cz/' },
            ctr: 0.018,
            leadRate: 0.09,
            fatigueDays: 14,
          },
          {
            ext: 'demo-a2',
            name: 'Obrázek: web před a po',
            creative: { format: 'image', title: 'Před a po', body: 'Takhle vypadal web řemeslníka před námi a takhle po nás.', callToAction: 'LEARN_MORE', linkUrl: 'https://vizeon.cz/' },
            ctr: 0.011,
            leadRate: 0.06,
          },
        ],
      },
      {
        ext: 'demo-s2',
        name: 'Podobné publikum jako klienti 1 %',
        optimizationGoal: 'LEAD_GENERATION',
        targeting: {
          geo_locations: { countries: ['CZ'] },
          custom_audiences: [{ name: 'Podobné publikum: klienti (1 %)' }],
          publisher_platforms: PLATFORMS,
        },
        share: 0.4,
        ads: [
          {
            ext: 'demo-a3',
            name: 'Video: web hotový za 14 dní',
            creative: { format: 'video', title: 'Web hotový za 14 dní', body: 'Postavíme vám web, který přivádí poptávky. Ukázku máte do týdne.', callToAction: 'GET_QUOTE', linkUrl: 'https://vizeon.cz/' },
            ctr: 0.014,
            leadRate: 0.07,
          },
          {
            ext: 'demo-a4',
            name: 'Recenze klienta',
            creative: { format: 'image', title: 'Co říkají klienti', body: '„Od nového webu mi chodí dvakrát víc poptávek." Vymyšlená ukázková recenze.', callToAction: 'LEARN_MORE', linkUrl: 'https://vizeon.cz/' },
            ctr: 0.009,
            leadRate: 0.05,
          },
        ],
      },
    ],
  },
  {
    ext: 'demo-c2',
    name: 'Návštěvnost webu — portfolio',
    objective: 'OUTCOME_TRAFFIC',
    status: 'ACTIVE',
    dailyBudget: 120,
    lifetimeBudget: null,
    startDaysAgo: 110,
    resultType: 'link_click',
    adsets: [
      {
        ext: 'demo-s3',
        name: 'Majitelé malých firem, Česko',
        optimizationGoal: 'LANDING_PAGE_VIEWS',
        targeting: {
          age_min: 28,
          age_max: 60,
          geo_locations: { countries: ['CZ'] },
          flexible_spec: [{ interests: [{ name: 'Podnikání' }, { name: 'Malé a střední podniky' }] }],
          publisher_platforms: PLATFORMS,
        },
        share: 1,
        ads: [
          {
            ext: 'demo-a5',
            name: 'Karusel: pět hotových webů',
            creative: { format: 'carousel', title: 'Pět webů, které jsme postavili', body: 'Projeďte si, jak vypadají weby našich klientů.', callToAction: 'LEARN_MORE', linkUrl: 'https://vizeon.cz/' },
            ctr: 0.021,
            leadRate: 0.004,
          },
          {
            ext: 'demo-a6',
            name: 'Obrázek: ukázka webu na mobilu',
            creative: { format: 'image', title: 'Web, který funguje i v mobilu', body: 'Většina zákazníků vás hledá z telefonu.', callToAction: 'LEARN_MORE', linkUrl: 'https://vizeon.cz/' },
            ctr: 0.013,
            leadRate: 0.002,
          },
        ],
      },
    ],
  },
  {
    ext: 'demo-c3',
    name: 'Remarketing návštěvníků webu',
    objective: 'OUTCOME_LEADS',
    status: 'ACTIVE',
    dailyBudget: 80,
    lifetimeBudget: null,
    startDaysAgo: 21,
    resultType: 'lead',
    adsets: [
      {
        ext: 'demo-s4',
        name: 'Návštěvníci webu za 30 dní',
        optimizationGoal: 'LEAD_GENERATION',
        targeting: { custom_audiences: [{ name: 'Návštěvníci webu (30 dní)' }], publisher_platforms: PLATFORMS },
        share: 1,
        ads: [
          {
            ext: 'demo-a7',
            name: 'Obrázek: konzultace zdarma',
            creative: { format: 'image', title: 'Probereme váš web zdarma', body: 'Za 20 minut vám řekneme, co na webu brzdí poptávky.', callToAction: 'BOOK_NOW', linkUrl: 'https://vizeon.cz/' },
            ctr: 0.024,
            leadRate: 0.12,
          },
        ],
      },
    ],
  },
  {
    ext: 'demo-c4',
    name: 'Podpořený příspěvek: otevírání zabouchnutých dveří',
    objective: 'LINK_CLICKS',
    status: 'PAUSED',
    dailyBudget: null,
    lifetimeBudget: 55,
    startDaysAgo: 44,
    stopDaysAgo: 42,
    resultType: 'link_click',
    adsets: [
      {
        ext: 'demo-s5',
        name: 'Okolí Prahy 25 km',
        optimizationGoal: 'LINK_CLICKS',
        targeting: { geo_locations: { cities: [{ name: 'Praha', radius: 25, distance_unit: 'kilometer' }] }, publisher_platforms: ['instagram'] },
        share: 1,
        ads: [
          {
            ext: 'demo-a8',
            name: 'Příspěvek z Instagramu',
            creative: { format: 'image', title: null, body: 'Zabouchnuté dveře? Otevřeme do 30 minut.', callToAction: 'LEARN_MORE', linkUrl: 'https://vizeon.cz/' },
            ctr: 0.05,
            leadRate: 0,
          },
        ],
      },
    ],
  },
]

/** Malý deterministický generátor (mulberry32) nad otiskem textu. */
function rand(seed: string): () => number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100
const between = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r()

export class DemoAdsSource implements AdsSource {
  readonly kind = 'demo' as const
  private readonly today: string

  constructor(now: Date = new Date()) {
    this.today = pragueToday(now)
  }

  private dayOf(daysAgo: number): string {
    return addDays(this.today, -daysAgo)
  }

  async getAccount(): Promise<SourceAccount> {
    return { externalId: DEMO_ACCOUNT_EXT, name: 'Ukázkový účet (vymyšlená data)', currency: 'CZK', timezone: 'Europe/Prague' }
  }

  async fetchStructure(): Promise<SourceStructure> {
    const campaigns: SourceCampaign[] = []
    const adsets: SourceAdset[] = []
    const ads: SourceAd[] = []
    for (const c of CAMPAIGNS) {
      const start = `${this.dayOf(c.startDaysAgo)}T09:00:00+01:00`
      const stop = c.stopDaysAgo !== undefined ? `${this.dayOf(c.stopDaysAgo)}T23:59:00+01:00` : null
      campaigns.push({
        externalId: c.ext,
        name: c.name,
        objective: c.objective,
        status: c.status,
        effectiveStatus: c.status,
        dailyBudget: c.dailyBudget,
        lifetimeBudget: c.lifetimeBudget,
        bidStrategy: 'LOWEST_COST_WITHOUT_CAP',
        startAt: start,
        stopAt: stop,
        createdAt: start,
      })
      for (const s of c.adsets) {
        const effective = c.status === 'ACTIVE' ? 'ACTIVE' : 'CAMPAIGN_PAUSED'
        adsets.push({
          externalId: s.ext,
          campaignExternalId: c.ext,
          name: s.name,
          status: 'ACTIVE',
          effectiveStatus: effective,
          optimizationGoal: s.optimizationGoal,
          dailyBudget: null,
          lifetimeBudget: null,
          targeting: s.targeting,
          startAt: start,
          stopAt: stop,
        })
        for (const a of s.ads) {
          ads.push({
            externalId: a.ext,
            adsetExternalId: s.ext,
            name: a.name,
            status: 'ACTIVE',
            effectiveStatus: c.status === 'ACTIVE' ? 'ACTIVE' : 'CAMPAIGN_PAUSED',
            creative: a.creative,
          })
        }
      }
    }
    return { campaigns, adsets, ads }
  }

  async fetchInsights(_account: string, from: string, to: string): Promise<SourceDailyRow[]> {
    const out: SourceDailyRow[] = []
    for (let day = from; day <= to; day = addDays(day, 1)) {
      const daysAgo = Math.round((Date.parse(`${this.today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000)
      if (daysAgo < 0) continue
      for (const c of CAMPAIGNS) {
        if (daysAgo > c.startDaysAgo) continue
        if (c.stopDaysAgo !== undefined && daysAgo < c.stopDaysAgo) continue
        const budget = c.dailyBudget ?? (c.lifetimeBudget ?? 0) / Math.max(1, c.startDaysAgo - (c.stopDaysAgo ?? 0) + 1)
        const adsetRows: SourceDailyRow[] = []
        for (const s of c.adsets) {
          const adRows: SourceDailyRow[] = []
          for (const a of s.ads) adRows.push(this.adDay(c, s, a, day, daysAgo, budget))
          out.push(...adRows)
          adsetRows.push(sumRows('adset', s.ext, day, adRows))
        }
        out.push(...adsetRows, sumRows('campaign', c.ext, day, adsetRows))
      }
    }
    return out
  }

  private adDay(c: DemoCampaign, s: DemoAdset, a: DemoAd, day: string, daysAgo: number, budget: number): SourceDailyRow {
    const r = rand(`${a.ext}|${day}`)
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay()
    const weekend = weekday === 0 || weekday === 6 ? 0.88 : 1
    const partial = daysAgo === 0 ? 0.55 : 1
    const spend = round2(budget * s.share * (1 / s.ads.length) * between(r, 0.85, 1.04) * weekend * partial)
    const impressions = Math.round((spend / between(r, 85, 140)) * 1000)
    const fatigue = a.fatigueDays && daysAgo < a.fatigueDays ? 1 - 0.035 * (a.fatigueDays - daysAgo) : 1
    const linkClicks = Math.round(impressions * a.ctr * fatigue * between(r, 0.75, 1.25))
    const leads = Math.floor(linkClicks * a.leadRate + r())
    const reach = Math.max(impressions > 0 ? 1 : 0, Math.round(impressions / between(r, 1.15, 1.6)))
    return {
      level: 'ad',
      externalId: a.ext,
      day,
      spend,
      impressions,
      reach,
      clicks: Math.round(linkClicks * between(r, 1.2, 1.6)),
      linkClicks,
      results: c.resultType === 'lead' ? leads : linkClicks,
      resultType: c.resultType,
      leads,
      frequency: reach > 0 ? Math.round((impressions / reach) * 1000) / 1000 : null,
    }
  }
}

function sumRows(level: AdsLevel, externalId: string, day: string, rows: SourceDailyRow[]): SourceDailyRow {
  const s = rows.reduce(
    (acc, r) => ({
      spend: acc.spend + r.spend,
      impressions: acc.impressions + r.impressions,
      reach: acc.reach + r.reach,
      clicks: acc.clicks + r.clicks,
      linkClicks: acc.linkClicks + r.linkClicks,
      results: acc.results + r.results,
      leads: acc.leads + r.leads,
    }),
    { spend: 0, impressions: 0, reach: 0, clicks: 0, linkClicks: 0, results: 0, leads: 0 },
  )
  return {
    level,
    externalId,
    day,
    ...s,
    spend: round2(s.spend),
    resultType: rows[0]?.resultType ?? null,
    frequency: s.reach > 0 ? Math.round((s.impressions / s.reach) * 1000) / 1000 : null,
  }
}
