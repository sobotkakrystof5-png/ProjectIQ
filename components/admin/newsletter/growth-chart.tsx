import { monthLong, monthShort } from '@/lib/client-web/stats'
import type { MonthCount } from '@/lib/admin/newsletter/analytics'
import { cn } from '@/lib/utils'

/**
 * Noví odběratelé po měsících (R-217). Jedna řada, jedna barva, bez legendy
 * a bez knihovny; stejná kresba jako Poptávky z webu (R-129). Hodnota měsíce
 * se ukáže při najetí, čtečka dostane tabulku.
 */
export function GrowthChart({ months }: { months: MonthCount[] }) {
  const max = Math.max(...months.map((m) => m.count), 0)
  const height = 112
  if (max === 0) return <p className="text-sm text-quiet">Až se přihlásí první lidé, uvidíte tady, jak přibývají.</p>
  return (
    <figure>
      <div aria-hidden="true">
        <div className="relative">
          <div className="absolute inset-x-0 top-0 border-t border-dashed border-navy-100" />
          <span className="absolute -top-2 right-0 bg-surface pl-1 font-num text-[11px] leading-4 text-quiet">{max}</span>
          <div className="flex items-end gap-0.5" style={{ height }}>
            {months.map((m, i) => (
              <div key={m.month} className="group relative flex h-full min-w-0 flex-1 items-end">
                <div
                  className={cn('w-full', m.count === 0 ? 'rounded-sm bg-navy-100' : 'rounded-t-[4px] bg-navy-700 group-hover:bg-navy-800')}
                  style={{ height: m.count === 0 ? 2 : Math.max(4, Math.round((m.count / max) * (height - 8))) }}
                />
                <span
                  className={cn(
                    'pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-chip bg-navy-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100',
                    i < 3 ? 'left-0' : i > 8 ? 'right-0' : 'left-1/2 -translate-x-1/2',
                  )}
                >
                  {monthLong(m.month)}: <span className="font-num font-semibold">{m.count}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-1 flex gap-0.5 border-t border-navy-100 pt-1">
          {months.map((m, i) => (
            <span key={m.month} className={cn('min-w-0 flex-1 text-center text-[11px] leading-4', i === months.length - 1 ? 'font-semibold text-ink' : 'text-quiet')}>
              {monthShort(m.month)}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>Noví odběratelé po měsících</caption>
        <thead><tr><th scope="col">Měsíc</th><th scope="col">Noví odběratelé</th></tr></thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}><th scope="row">{monthLong(m.month)}</th><td>{m.count}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
