import Link from 'next/link'
import type { VatFilter, VatGroup, VatSplit } from '@/lib/admin/invoice-vat'
import { plural } from '@/lib/admin/phase-model'
import { formatMoney } from '@/lib/money-currency'
import { cn } from '@/lib/utils'

const VAT_TITLES: Record<VatGroup['key'], string> = {
  platci: 'Plátci DPH',
  neplatci: 'Neplátci DPH',
  nezjisteno: 'Zatím nevíme',
}

function money(list: VatGroup['money'], pick: (m: VatGroup['money'][number]) => number): string {
  const parts = list.filter((m) => pick(m) !== 0).map((m) => formatMoney(pick(m), m.currency))
  return parts.length ? parts.join(' · ') : formatMoney(0, list[0]?.currency ?? 'CZK')
}

/**
 * Klienti podle DPH (migrace 168): kolik jich je a kolik se u nich vydělalo.
 * Dlaždice jsou zároveň filtr evidence — druhé kliknutí ho zruší. Bez
 * stornovaných faktur; ostatní filtry (rok, stav, hledání) platí i tady.
 */
export function VatPanel({
  split,
  active,
  hrefFor,
  title = 'Klienti podle DPH',
  note,
}: {
  split: VatSplit
  active: VatFilter
  hrefFor: (filter: VatFilter) => string
  title?: string
  /** Věta pod dlaždicemi, např. že jde jen o přehled. */
  note?: string
}) {
  const groups = [split.groups.platci, split.groups.neplatci, split.groups.nezjisteno].filter(
    (group) => group.key !== 'nezjisteno' || group.invoices > 0 || active === 'nezjisteno',
  )
  return (
    <section aria-labelledby="dph-nadpis" className="flex flex-col gap-2">
      <h2 id="dph-nadpis" className="text-xs font-semibold uppercase tracking-wide text-quiet">
        {title}
      </h2>
      <div className={cn('grid gap-3', groups.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        {groups.map((group) => {
          const isActive = active === group.key
          return (
            <Link
              key={group.key}
              href={hrefFor(isActive ? 'vse' : group.key)}
              aria-current={isActive ? 'true' : undefined}
              className={cn(
                'block min-h-11 rounded-box border bg-surface px-4 py-3 transition-colors hover:border-navy-300',
                isActive ? 'border-navy-700 ring-1 ring-navy-700' : 'border-navy-100',
              )}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-[15px] font-semibold text-ink">{VAT_TITLES[group.key]}</span>
                <span className="font-num text-sm tabular-nums text-quiet">
                  {plural(group.clients, ['klient', 'klienti', 'klientů'])}
                </span>
              </span>
              <span className="mt-2 block text-xs text-quiet">Zaplaceno</span>
              <span className="block font-num text-[17px] font-semibold tabular-nums text-ink">
                {money(group.money, (m) => m.paid)}
              </span>
              <span className="mt-0.5 block text-xs text-quiet">
                Vyfakturováno {money(group.money, (m) => m.total)} · {plural(group.invoices, ['faktura', 'faktury', 'faktur'])}
              </span>
              {group.key === 'nezjisteno' && split.pendingRegistry > 0 && (
                <span className="mt-1 block text-xs text-quiet">Doplňuje se z rejstříku podle IČO.</span>
              )}
            </Link>
          )
        })}
      </div>
      {note && <p className="text-xs leading-snug text-quiet">{note}</p>}
    </section>
  )
}

