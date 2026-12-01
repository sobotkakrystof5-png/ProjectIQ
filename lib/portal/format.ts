// Formát peněz v klientském prostoru (KP13, KP16) je od Z4 (H2) společný s adminem
// v `lib/money-currency.ts`: celé částky bez haléřů, jinak dvě desetinná místa.
// Bez serverových importů, smí i do klienta.

export { formatMoney } from '@/lib/money-currency'

/** 1 věc, 2 věci, 5 věcí. */
export function countLabel(n: number, forms: readonly [one: string, few: string, many: string]): string {
  const word = n === 1 ? forms[0] : n >= 2 && n <= 4 ? forms[1] : forms[2]
  return `${n} ${word}`
}
