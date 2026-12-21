/**
 * Zdroj dat pro Reklamy (R-206, D-R5, plán oddíl 12). Synchronizace zná jen
 * tohle rozhraní: do RK05 ji plní ukázkový zdroj, pak Marketing API Mety.
 * Rozhraní se při výměně zdroje nemění.
 *
 * Peníze jsou v hlavních jednotkách měny účtu (Kč, ne haléře).
 */

import type { AdsCreative, AdsLevel } from './model'

export interface SourceAccount {
  externalId: string
  name: string
  currency: string
  timezone: string
}

export interface SourceCampaign {
  externalId: string
  name: string
  objective: string | null
  status: string | null
  effectiveStatus: string | null
  dailyBudget: number | null
  lifetimeBudget: number | null
  bidStrategy: string | null
  startAt: string | null
  stopAt: string | null
  createdAt: string | null
}

export interface SourceAdset {
  externalId: string
  campaignExternalId: string
  name: string
  status: string | null
  effectiveStatus: string | null
  optimizationGoal: string | null
  dailyBudget: number | null
  lifetimeBudget: number | null
  targeting: Record<string, unknown>
  startAt: string | null
  stopAt: string | null
}

export interface SourceAd {
  externalId: string
  adsetExternalId: string
  name: string
  status: string | null
  effectiveStatus: string | null
  creative: AdsCreative
}

export interface SourceDailyRow {
  level: AdsLevel
  externalId: string
  /** YYYY-MM-DD v časové zóně účtu. */
  day: string
  spend: number
  impressions: number
  reach: number
  clicks: number
  linkClicks: number
  results: number
  resultType: string | null
  leads: number
  frequency: number | null
}

/** Účet, ke kterému má zdroj přístup (Nastavení › Účty, RK05). */
export interface SourceAccountListing extends SourceAccount {
  /** Stav účtu u Mety v lidské řeči nebo `null`, když je aktivní. */
  problem: string | null
  businessName: string | null
}

export interface SourceStructure {
  campaigns: SourceCampaign[]
  adsets: SourceAdset[]
  ads: SourceAd[]
}

export interface AdsSource {
  /** Krátký název zdroje do chybových hlášek a logu. */
  readonly kind: 'demo' | 'meta'
  getAccount(accountExternalId: string): Promise<SourceAccount>
  fetchStructure(accountExternalId: string): Promise<SourceStructure>
  /** Denní čísla všech tří úrovní za dny od–do (včetně). */
  fetchInsights(accountExternalId: string, from: string, to: string): Promise<SourceDailyRow[]>
  /**
   * Frekvence reklam za posledních 7 dní (únava kreativy, plán 5.3). Přes dny
   * se sečíst nedá, proto ji zdroj vrací zvlášť. Ukázkový zdroj ji nezná.
   */
  fetchRecentFrequency?(accountExternalId: string): Promise<Record<string, number>>
  /** Leady reklamy z formulářů Mety od času (jen Meta, RK06; potřebuje `leads_retrieval`). */
  fetchAdLeads?(adId: string, sinceUnix: number): Promise<import('./meta-source').MetaLead[]>
  /** Účty, ke kterým má zdroj přístup (jen Meta). */
  listAccounts?(): Promise<SourceAccountListing[]>
}
