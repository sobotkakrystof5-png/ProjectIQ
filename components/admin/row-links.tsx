'use client'

import { useRouter } from 'next/navigation'
import type { MouseEvent, ReactNode } from 'react'

/** Prvky, které mají vlastní akci — klik na ně řádek neotevírá. */
const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="button"], [data-no-row-link]'

/**
 * Tělo tabulky, ve kterém klik kamkoli do řádku otevře jeho detail.
 *
 * Dřív to dělal odkaz roztažený přes řádek (`::after` s `absolute inset-0`).
 * To stojí na tom, že prohlížeč bere `<tr>` nebo `<td>` jako ohraničení
 * absolutně umístěných prvků — a některé to nedělají: odkaz posledního řádku
 * se pak roztáhl přes celou tabulku a každý klik otevřel poslední fakturu.
 * Klik přes skript na polohování nezávisí. Pro klávesnici, čtečky a otevření
 * do nové karty zůstává v titulku řádku obyčejný odkaz.
 */
export function RowLinksBody({ children }: { children: ReactNode }) {
  const router = useRouter()

  function onClick(event: MouseEvent<HTMLTableSectionElement>) {
    if (event.button !== 0 || event.defaultPrevented) return
    const target = event.target as HTMLElement
    if (target.closest(INTERACTIVE)) return
    // Označený text se kopíruje, ne otevírá.
    if (window.getSelection()?.toString()) return
    const row = target.closest<HTMLTableRowElement>('tr[data-href]')
    const href = row?.dataset.href
    if (!href) return
    if (event.metaKey || event.ctrlKey) {
      window.open(href, '_blank', 'noopener')
      return
    }
    router.push(href)
  }

  return <tbody onClick={onClick}>{children}</tbody>
}
