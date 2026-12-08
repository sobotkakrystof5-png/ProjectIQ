import { EMAIL_SIGNATURE } from '@/lib/message-templates'
import { PORTFOLIO_EMAIL_SUBJECT } from '@/lib/portfolio-email'
import { dayPeriodAdjective } from '@/lib/admin/cold/model'

/**
 * E-mail s portfoliem po hovoru z cold callingu (R-187). Nepovinný: přednost má
 * schůzka, portfolio je možnost pro ty, kdo chtějí nejdřív vidět práci.
 *
 * Čistý soubor bez databáze: okno v prohlížeči i serverová akce skládají tentýž text.
 * Odkazy jsou stejné jako v šabloně Portfolio z Hovorů (`lib/portfolio-email.ts`);
 * nic dalšího se nevymýšlí (B10). Odkaz je na konci řádku bez tečky, ať ho pošta
 * nepřilepí do adresy.
 */

export const COLD_PORTFOLIO_SUBJECT = PORTFOLIO_EMAIL_SUBJECT
const PORTFOLIO_URL = 'https://www.vizeon.cz/'
const LAST_WORK_URL = 'https://www.u-cerhu.cz/'

const TZ = 'Europe/Prague'

/** Pražský čas zaokrouhlený na čtvrthodinu: „14:30", a minuty od půlnoci pro denní dobu. */
export function aroundTime(now: Date): { label: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  const minutes = h * 60 + m
  const rounded = (Math.round(minutes / 15) * 15) % (24 * 60)
  return { label: `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`, minutes }
}

/** Věta o domluvě: „Domluvili jsme se, že …" s tečkou na konci; prázdná domluva = žádná věta. */
function agreedSentence(agreed: string): string | null {
  const text = agreed.trim().replace(/\s+/g, ' ')
  if (text === '') return null
  const body = text.charAt(0).toLowerCase() + text.slice(1)
  const withDot = /[.!?]$/.test(body) ? body : `${body}.`
  if (/^že\b/i.test(body)) return `Domluvili jsme se, ${withDot}`
  if (/^na /i.test(body)) return `Domluvili jsme se ${withDot}`
  return `Domluvili jsme se: ${withDot}`
}

export function coldPortfolioBody(params: { now: Date; agreed: string }): string {
  const { label, minutes } = aroundTime(params.now)
  const first = [`děkuji za náš dnešní ${dayPeriodAdjective(minutes)} hovor kolem ${label}.`, agreedSentence(params.agreed)]
    .filter((p): p is string => p !== null)
    .join(' ')
  return [
    'Dobrý den,',
    first,
    `Posílám vám ukázky své práce a také to, jak jsem pomohl svým klientům: ${PORTFOLIO_URL}`,
    `Moje poslední hotová práce: ${LAST_WORK_URL}`,
    'Kdybyste měli otázku, stačí odpovědět na tenhle e-mail nebo zavolat.',
    EMAIL_SIGNATURE,
  ].join('\n\n')
}
