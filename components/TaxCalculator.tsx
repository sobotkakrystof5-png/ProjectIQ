'use client'

import { useMemo, useState } from 'react'
import { Calculator, RotateCcw, AlertTriangle, Info, FileCheck2 } from 'lucide-react'
import { calculateTax } from '@/lib/tax'
import {
  TAX_BASIS_NOTE,
  TAX_YEAR,
  TAX_RETURN_INCOME_THRESHOLD,
  TAX_RETURN_EMPLOYEE_OTHER_INCOME,
} from '@/lib/tax-constants'
import TaxLimitWatch from './TaxLimitWatch'

function fmt(n: number) {
  return n.toLocaleString('cs-CZ', { maximumFractionDigits: 0 })
}

function Row({
  label,
  value,
  hint,
  strong,
  accent,
}: {
  label: string
  value: string
  hint?: string
  strong?: boolean
  accent?: 'green' | 'red' | 'amber'
}) {
  const color =
    accent === 'green'
      ? 'text-ink'
      : accent === 'red'
        ? 'text-danger'
        : accent === 'amber'
          ? 'text-signal-ink'
          : 'text-ink'

  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <p className={`text-sm ${strong ? 'font-semibold text-ink' : 'text-quiet'}`}>
          {label}
        </p>
        {hint && <p className="text-xs text-quiet mt-0.5 leading-snug">{hint}</p>}
      </div>
      <p className={`text-sm tabular-nums whitespace-nowrap ${strong ? 'font-bold' : 'font-medium'} ${color}`}>
        {value}
      </p>
    </div>
  )
}

/**
 * Daňová kalkulačka nad přiznanou linií příjmů.
 *
 * `defaultIncome` chodí z ledgeru (součet přiznaných příjmů za rok podle
 * data zaplacení). Jde přepsat — na „co kdyby" se ptá člověk pořád, a
 * ledger kvůli tomu nemá cenu měnit.
 */
export default function TaxCalculator({
  defaultIncome,
  year = TAX_YEAR,
}: {
  defaultIncome: number
  year?: number
}) {
  const [raw, setRaw] = useState<string>(String(Math.max(0, Math.round(defaultIncome))))

  const income = Math.max(0, Number(raw.replace(/\s/g, '')) || 0)
  const edited = income !== Math.max(0, Math.round(defaultIncome))

  const r = useMemo(() => calculateTax({ income, year }), [income, year])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-navy-50 rounded-chip flex items-center justify-center">
            <Calculator size={15} className="text-navy-600" strokeWidth={1.5} />
          </div>
          <div>
            <h3 className="text-base font-semibold text-ink">Daně a odvody</h3>
            <p className="text-xs text-quiet">
              Rok {year} · vedlejší činnost (student) · 60% paušál · neplátce DPH
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="tax-income" className="text-xs text-quiet whitespace-nowrap">
            Přiznaný příjem
          </label>
          <div className="relative">
            <input
              id="tax-income"
              type="number"
              min="0"
              step="1000"
              inputMode="numeric"
              value={raw}
              onChange={e => setRaw(e.target.value)}
              className="w-36 text-sm border border-navy-100 rounded-md px-2 py-1.5 pr-8 text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-navy-500"
            />
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-quiet pointer-events-none">
              Kč
            </span>
          </div>
          {edited && (
            <button
              type="button"
              onClick={() => setRaw(String(Math.max(0, Math.round(defaultIncome))))}
              title="Vrátit částku z ledgeru"
              className="p-1.5 rounded-md text-quiet hover:text-ink hover:bg-muted transition-colors"
            >
              <RotateCcw size={14} strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>

      {edited && (
        <p className="rounded-chip border border-dashed border-signal-line bg-signal-bg px-3 py-2 text-xs text-signal-ink">
          Počítáš s ručně zadanou částkou, ne s příjmem z ledgeru ({fmt(Math.round(defaultIncome))} Kč).
        </p>
      )}

      {r.overLumpSumCap && (
        <p className="flex items-start gap-2 rounded-chip border border-dashed border-signal-line bg-signal-bg px-3 py-2 text-xs text-signal-ink">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" strokeWidth={1.5} />
          <span>
            Příjem přesáhl 2 000 000 Kč — 60% paušál už nelze uplatnit a vzniká povinná registrace
            k DPH. Čísla níže jsou jen orientační, výdaje bude potřeba uplatnit skutečné.
          </span>
        </p>
      )}

      {/* Podmínky, ze kterých výpočet vychází — ať je jasné, proč vychází zrovna tohle. */}
      <ul className="grid grid-cols-2 gap-2 text-xs xl:grid-cols-4">
        <li className="rounded-chip border border-navy-100 bg-surface px-3 py-2">
          <p className="font-semibold text-ink">Vedlejší činnost</p>
          <p className="mt-0.5 leading-snug text-quiet">Sociální až nad rozhodnou částkou, bez záloh</p>
        </li>
        <li className="rounded-chip border border-navy-100 bg-surface px-3 py-2">
          <p className="font-semibold text-ink">Paušál 60/40</p>
          <p className="mt-0.5 leading-snug text-quiet">60 % příjmů jsou výdaje, daní se 40 %</p>
        </li>
        <li className="rounded-chip border border-navy-100 bg-surface px-3 py-2">
          <p className="font-semibold text-ink">Student</p>
          <p className="mt-0.5 leading-snug text-quiet">Zdravotní za tebe platí stát, ty jen z čistého základu</p>
        </li>
        <li className="rounded-chip border border-navy-100 bg-surface px-3 py-2">
          <p className="font-semibold text-ink">Přiznání od {fmt(TAX_RETURN_INCOME_THRESHOLD)} Kč</p>
          <p className="mt-0.5 leading-snug text-quiet">Do té částky příjmů za rok se daň nepřiznává</p>
        </li>
      </ul>

      {r.taxReturnRequired ? (
        <p className="flex items-start gap-2 rounded-chip border border-navy-100 bg-navy-50/60 px-3 py-2 text-xs text-quiet">
          <FileCheck2 size={14} className="mt-0.5 shrink-0 text-navy-600" strokeWidth={1.5} />
          <span>
            Příjem přesáhl {fmt(TAX_RETURN_INCOME_THRESHOLD)} Kč, takže za rok {year} <strong className="text-ink">podáváš
            daňové přiznání</strong>. Spolu s ním přehledy pro ČSSZ a zdravotní pojišťovnu.
          </span>
        </p>
      ) : (
        <p className="flex items-start gap-2 rounded-chip border border-navy-100 bg-navy-50/60 px-3 py-2 text-xs text-quiet">
          <FileCheck2 size={14} className="mt-0.5 shrink-0 text-navy-600" strokeWidth={1.5} />
          <span>
            Do {fmt(TAX_RETURN_INCOME_THRESHOLD)} Kč příjmů za rok <strong className="text-ink">daňové přiznání
            nepodáváš</strong> a daň z příjmu neplatíš. Přehled pro ČSSZ (bez přiznání do 31. 7.) a pro zdravotní
            pojišťovnu ale podáváš i tak. Do hranice se počítají všechny zdanitelné příjmy za rok; když jsi zároveň
            zaměstnanec s podepsaným prohlášením, platí pro ostatní příjmy hranice {fmt(TAX_RETURN_EMPLOYEE_OTHER_INCOME)} Kč.
          </span>
        </p>
      )}

      {!r.ratesMatchYear && (
        <p className="flex items-start gap-2 rounded-chip border border-navy-100 bg-navy-50/60 px-3 py-2 text-xs text-quiet">
          <Info size={14} className="shrink-0 mt-0.5" strokeWidth={1.5} />
          <span>
            Pro rok {year} nejsou v aplikaci vlastní sazby — počítá se sazbami roku {r.ratesYear}.
          </span>
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="bg-surface border border-navy-100 rounded-chip p-4 shadow-sm">
          <p className="text-xs text-quiet font-medium uppercase tracking-wide mb-1.5">
            Odvody celkem
          </p>
          <p className="font-num text-2xl font-bold leading-none tabular-nums text-danger">
            {fmt(r.totalLevies)} Kč
          </p>
          <p className="text-xs text-quiet mt-1">
            efektivní zdanění {(r.effectiveRate * 100).toFixed(1).replace('.', ',')} %
          </p>
        </div>
        <div className="bg-surface border border-navy-100 rounded-chip p-4 shadow-sm">
          <p className="text-xs text-quiet font-medium uppercase tracking-wide mb-1.5">
            Zbyde ti
          </p>
          <p className="font-num text-2xl font-bold leading-none tabular-nums text-ink">
            {fmt(r.net)} Kč
          </p>
          <p className="text-xs text-quiet mt-1">příjem po odvodech</p>
        </div>
        <div className="bg-navy-50 border border-navy-100 rounded-chip p-4 shadow-sm">
          <p className="text-xs text-navy-700 font-medium uppercase tracking-wide mb-1.5">
            Měsíční rezerva
          </p>
          <p className="text-2xl font-bold text-navy-700 leading-none tabular-nums">
            {fmt(r.monthlyReserve)} Kč
          </p>
          <p className="text-xs text-navy-600/80 mt-1">abys na odvody měl odloženo</p>
        </div>
      </div>

      <div className="bg-surface border border-navy-100 rounded-chip overflow-hidden divide-y divide-navy-100">
        <Row
          label="Příjem"
          value={`${fmt(r.income)} Kč`}
          hint="Přiznané příjmy podle data zaplacení"
        />
        <Row
          label="Výdajový paušál 60 %"
          value={`− ${fmt(r.expenses)} Kč`}
          hint={r.overLumpSumCap ? 'Zastropováno na 1 200 000 Kč' : undefined}
        />
        <Row label="Daňový základ" value={`${fmt(r.taxBase)} Kč`} strong />
        <Row label="Daň před slevou" value={`${fmt(r.taxBeforeCredit)} Kč`} />
        <Row
          label="Sleva na poplatníka"
          value={`− ${fmt(r.creditUsed)} Kč`}
          hint={
            !r.taxReturnRequired
              ? `Do ${fmt(TAX_RETURN_INCOME_THRESHOLD)} Kč příjmů se přiznání nepodává — daň nevzniká`
              : r.tax === 0 && r.taxBeforeCredit > 0
                ? 'Sleva pokryje celou daň — na dani neplatíš nic'
                : undefined
          }
          accent="green"
        />
        <Row label="Daň z příjmu" value={`${fmt(r.tax)} Kč`} strong accent={r.tax > 0 ? 'red' : 'green'} />
        <Row
          label="Sociální pojištění"
          value={`${fmt(r.social)} Kč`}
          hint={
            r.socialApplies
              ? 'Základ přesáhl rozhodnou částku — platí se z celého vyměřovacího základu'
              : 'Vedlejší činnost pod rozhodnou částkou — neplatí se'
          }
          accent={r.social > 0 ? 'red' : 'green'}
        />
        <Row
          label="Zdravotní pojištění"
          value={`${fmt(r.health)} Kč`}
          hint="Student — bez minimálního základu a bez záloh"
          accent={r.health > 0 ? 'red' : undefined}
        />
        <Row label="Odvody celkem" value={`${fmt(r.totalLevies)} Kč`} strong accent="red" />
        <Row label="Čistý zisk" value={`${fmt(r.net)} Kč`} strong accent="green" />
      </div>

      <TaxLimitWatch income={income} />

      <p className="text-xs text-quiet leading-relaxed">{TAX_BASIS_NOTE}</p>
    </div>
  )
}
