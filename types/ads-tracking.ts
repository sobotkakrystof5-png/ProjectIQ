import { z } from 'zod'

// Značky z odkazu reklamy (R-205, RK06, plán oddíl 8): web je přečte z adresy,
// na kterou člověk z reklamy přišel, a pošle je s poptávkou beze změny. Všechny
// jsou nepovinné, takže starší formuláře bez nich fungují dál.
//
// Odkazy reklam v Ads Manageru mají v „Parametrech adresy URL" (url_tags):
//   utm_source=meta&utm_medium=paid&utm_campaign={{campaign.id}}&utm_content={{ad.id}}
export const adsTrackingFields = {
  utm_source: z.string().max(200).nullish(),
  utm_medium: z.string().max(200).nullish(),
  utm_campaign: z.string().max(200).nullish(),
  utm_content: z.string().max(200).nullish(),
  utm_term: z.string().max(200).nullish(),
  fbclid: z.string().max(500).nullish(),
}

export type AdsTrackingInput = {
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  utm_content?: string | null
  utm_term?: string | null
  fbclid?: string | null
}
