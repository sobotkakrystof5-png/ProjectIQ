'use client'

import { useId, useRef, useState, useTransition } from 'react'
import { Pixel, vizeonButton } from '@/components/vizeon/brand'
import { chooseOfferVariantAction } from '@/app/nabidka/[token]/actions'
import type { ClientOffer } from '@/lib/admin/offers/proposal-model'
import type { VariantKey } from '@/lib/admin/offers/pricing'
import { cn } from '@/lib/utils'

/**
 * Varianty nabídky a výběr jedním kliknutím (R-155), vzhled VIZEON (R-221).
 *
 * List se záložkami ukazuje, co varianta obsahuje, účtenka vedle něj rovnou
 * počítá, co klient zaplatí teď, co po spuštění a co měsíčně. Přepnutí záložky
 * nic nevybírá, k tomu je jediné tlačítko pod účtenkou. Dokud na webu nezačne
 * práce, jde volbu změnit. V náhledu pro Kryštofa je tlačítko vypnuté.
 */

const czk = (n: number) => `${n.toLocaleString('cs-CZ')} Kč`

const day = (iso: string) =>
  new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Prague' }).format(
    new Date(iso),
  )

const ERROR: Record<string, string> = {
  expired: 'Platnost nabídky skončila. Napište mi a ceny vám rád potvrdím znovu.',
  locked: 'Na vašem webu už pracuji, volbu proto změnit nejde. Napište mi, co potřebujete.',
  not_found: 'Nabídka se nenašla. Zkuste stránku načíst znovu.',
  limited: 'Moc pokusů za sebou. Zkuste to prosím za pár minut.',
  failed: 'Volbu se nepodařilo uložit. Zkuste to prosím znovu, nebo mi napište.',
}

type Chosen = { variant: VariantKey; management: boolean; at: string }

export function OfferChoice({
  token,
  offer,
  deposits,
  vatPayer,
  preview,
}: {
  token: string | null
  offer: ClientOffer
  /** Záloha v korunách pro každou variantu, spočítaná stejně jako zálohová faktura. */
  deposits: Record<VariantKey, number>
  vatPayer: boolean
  preview: boolean
}) {
  const [pending, start] = useTransition()
  const [chosen, setChosen] = useState<Chosen | null>(offer.chosen)
  const [shown, setShown] = useState<VariantKey>(offer.chosen?.variant ?? offer.recommended)
  const [management, setManagement] = useState(offer.chosen ? offer.chosen.management : true)
  const [error, setError] = useState<string | null>(null)
  const tabs = useRef<Partial<Record<VariantKey, HTMLButtonElement | null>>>({})
  const uid = useId()

  const closed = offer.expired || offer.locked
  const disabled = preview || token === null || closed
  const variant = offer.variants.find((v) => v.key === shown) ?? offer.variants[0]
  if (!variant) return null

  const sameVariant = chosen?.variant === variant.key
  const settled = sameVariant && chosen?.management === management
  const chosenVariant = offer.variants.find((v) => v.key === chosen?.variant)
  const deposit = deposits[variant.key]

  const choose = () => {
    if (disabled || token === null) return
    setError(null)
    start(async () => {
      const res = await chooseOfferVariantAction(token, variant.key, management)
      if (res.ok) setChosen({ variant: variant.key, management, at: new Date().toISOString() })
      else setError(ERROR[res.error] ?? ERROR.failed)
    })
  }

  // Šipky mezi záložkami, jak to lidé na klávesnici a čtečky čekají.
  const onKey = (e: React.KeyboardEvent, index: number) => {
    const last = offer.variants.length - 1
    const next =
      e.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : e.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null
    if (next === null) return
    e.preventDefault()
    const key = offer.variants[next].key
    setShown(key)
    tabs.current[key]?.focus()
  }

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-14">
      <div className="min-w-0 overflow-hidden rounded-vz-lg border border-vz-line bg-surface">
        <div role="tablist" aria-label="Varianty nabídky" className="grid grid-cols-3" data-print="hide">
          {offer.variants.map((v, i) => {
            const active = v.key === variant.key
            return (
              <button
                key={v.key}
                ref={(el) => {
                  tabs.current[v.key] = el
                }}
                type="button"
                role="tab"
                id={`${uid}-${v.key}-tab`}
                aria-controls={`${uid}-${v.key}`}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setShown(v.key)}
                onKeyDown={(e) => onKey(e, i)}
                className={cn(
                  'relative flex min-w-0 flex-col items-start gap-1 border-b border-vz-line px-3 pb-4 pt-4 text-left -outline-offset-4 sm:px-7 sm:pb-5 sm:pt-6',
                  i > 0 && 'border-l',
                  active ? 'bg-surface' : 'bg-ground hover:bg-surface',
                )}
              >
                <span className="text-[15px] font-semibold leading-tight sm:font-vizeon sm:text-[28px] sm:font-medium">{v.name}</span>
                <span className="whitespace-nowrap text-[14px] tabular-nums sm:text-[17px] sm:font-semibold">{czk(v.price)}</span>
                <span className="mt-0.5 flex min-h-5 items-center gap-1.5 text-[13px] leading-tight">
                  {v.key === chosen?.variant ? (
                    <>
                      <Pixel className="bg-ink" />
                      Vybráno
                    </>
                  ) : (
                    v.key === offer.recommended && (
                      <>
                        <Pixel />
                        Doporučuji
                      </>
                    )
                  )}
                </span>
                {active && <span aria-hidden className="absolute inset-x-0 -bottom-px h-[3px] bg-vz-orange" />}
              </button>
            )
          })}
        </div>

        {offer.variants.map((v, i) => {
          const previous = offer.variants[i - 1]
          return (
            <div
              key={v.key}
              role="tabpanel"
              id={`${uid}-${v.key}`}
              aria-labelledby={`${uid}-${v.key}-tab`}
              hidden={v.key !== variant.key}
              data-print="show"
              className="px-5 pb-3 pt-7 sm:px-10 sm:pt-9"
            >
              <h3 className="font-vizeon text-[24px] font-medium leading-tight sm:text-[28px]">
                Co dostanete
                <span className="hidden print:inline">
                  {' '}
                  ve variantě {v.name} za {czk(v.price)}
                </span>
              </h3>
              <ul className="mt-4">
                {v.includes.map((item) => (
                  <li key={item} className="flex gap-3.5 border-t border-vz-line py-3.5 text-[17px] leading-[1.5]">
                    <Pixel className="mt-[9px]" />
                    <div className="min-w-0 flex-1">
                      {/^Všechno z/i.test(item) && previous ? <Inherited label={item} items={previous.includes} /> : item}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}

        <div className="border-t border-vz-line bg-ground px-5 py-6 sm:px-10 sm:py-8">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h3 className="font-vizeon text-[24px] font-medium leading-tight">Správa webu</h3>
            <p className="text-[17px] font-semibold tabular-nums">{czk(offer.managementMonthly)} měsíčně</p>
          </div>
          <ul className="mt-3 flex flex-col gap-1.5 text-[15px] leading-[1.55]">
            {offer.management.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {!closed && (
            <label
              data-print="hide"
              className={cn(
                'mt-5 flex min-h-12 cursor-pointer items-center gap-3 rounded-vz border px-4 text-[16px] font-medium sm:inline-flex sm:pr-6',
                management ? 'border-ink bg-vz-tint' : 'border-vz-field bg-surface',
              )}
            >
              <input
                type="checkbox"
                checked={management}
                disabled={preview || token === null || pending}
                onChange={(e) => setManagement(e.target.checked)}
                className="h-[14px] w-[14px] shrink-0 appearance-none border-[1.5px] border-ink bg-surface checked:bg-vz-orange"
              />
              Chci i správu webu
            </label>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:sticky lg:top-10">
        <div className="relative">
          <div className="vz-receipt vz-tilt bg-surface px-6 pt-7 sm:px-8" aria-live="polite">
            <p className="flex items-center gap-2.5 font-vizeon text-[24px] font-medium leading-tight">
              <Pixel />
              {variant.name}
            </p>
            <dl className="mt-4 border-t border-dashed border-vz-field text-[15px]">
              {offer.depositPercent > 0 && offer.depositPercent < 100 ? (
                <>
                  <Row label="Předem" value={czk(deposit)} />
                  <Row label="Po spuštění webu" value={czk(variant.price - deposit)} />
                </>
              ) : (
                <Row label={offer.depositPercent >= 100 ? 'Předem' : 'Po spuštění webu'} value={czk(variant.price)} />
              )}
              <Row label="Správa webu" value={management ? `${czk(offer.managementMonthly)} měsíčně` : 'bez správy'} last />
            </dl>
            <div className="flex items-baseline justify-between gap-3 border-t border-dashed border-vz-field pt-4">
              <span className="text-[15px] font-semibold">Web celkem</span>
              <span className="whitespace-nowrap font-vizeon text-[34px] font-medium leading-none tracking-[-0.01em] sm:text-[38px]">
                {czk(variant.price)}
              </span>
            </div>
            <p className="mt-4 text-[14px] leading-[1.5]">
              {vatPayer ? 'K cenám se připočítá DPH.' : 'Ceny jsou konečné, nejsem plátce DPH.'}
              {offer.validUntil && !closed && (
                <>
                  {' '}
                  <span className="whitespace-nowrap">Platí do {day(offer.validUntil)}.</span>
                </>
              )}
            </p>
          </div>
          {settled && chosen && (
            <div
              aria-hidden
              className="vz-stamp pointer-events-none absolute -right-1 -top-5 rounded-[4px] border-2 border-vz-on-cta bg-surface/90 px-3 py-1.5 text-center text-vz-on-cta lg:-right-4"
            >
              <span className="block text-[17px] font-bold leading-tight">Vybráno</span>
              <span className="block text-[13px] tabular-nums leading-tight">{day(chosen.at)}</span>
            </div>
          )}
        </div>

        {!closed && !settled && (
          <div data-print="hide" className="flex flex-col gap-3">
            <button type="button" className={cn(vizeonButton.cta, 'w-full text-[16px]')} disabled={disabled || pending} onClick={choose}>
              {pending ? 'Ukládám volbu…' : sameVariant ? 'Uložit změnu správy' : chosen ? 'Změnit na tuhle variantu' : 'Beru tuhle variantu'}
            </button>
            {!chosen && (
              <p className="text-[14px] leading-[1.5]">
                {offer.autoDeposit
                  ? 'Do 24 hodin vám pošlu zálohovou fakturu a domluvíme další postup.'
                  : 'Ozvu se vám do 24 hodin a domluvíme další postup.'}
              </p>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="flex gap-3 text-[15px] leading-[1.5]">
            <Pixel className="mt-2 bg-danger" />
            {error}
          </p>
        )}

        {chosenVariant && chosen && (
          <div role="status" className="border-t border-vz-line pt-5">
            <p className="font-vizeon text-[22px] font-medium leading-[1.25]">
              Děkuji, vybrali jste variantu {chosenVariant.name}
              {chosen.management ? ' se správou webu.' : '.'}
            </p>
            {!offer.locked && (
              <p className="mt-2 text-[15px] leading-[1.55]">
                {offer.autoDeposit
                  ? 'Do 24 hodin vám pošlu zálohovou fakturu a domluvíme další postup.'
                  : 'Ozvu se vám do 24 hodin a domluvíme další postup.'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** „Všechno ze Základu“ jde rozbalit, ať klient nemusí přepínat záložky a pamatovat si je. */
function Inherited({ label, items }: { label: string; items: string[] }) {
  return (
    <details className="group">
      <summary className="-my-3.5 flex min-h-12 cursor-pointer list-none items-start py-3.5 justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="font-semibold">{label}</span>
        <span aria-hidden className="relative mt-[5px] h-4 w-4 shrink-0 border border-ink">
          <span className="absolute left-[3px] right-[3px] top-1/2 h-[1.5px] -translate-y-1/2 bg-ink" />
          <span className="absolute bottom-[3px] left-1/2 top-[3px] w-[1.5px] -translate-x-1/2 bg-ink group-open:hidden" />
        </span>
      </summary>
      <ul className="mt-5 flex flex-col gap-1.5 text-[15px] leading-[1.55]">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  )
}

function Row({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  return (
    <div className={cn('flex items-baseline gap-2 py-3', !last && 'border-b border-vz-line')}>
      <dt className="font-semibold">{label}</dt>
      <span aria-hidden className="min-w-4 flex-1 translate-y-[-3px] border-b border-dotted border-vz-field" />
      <dd className="whitespace-nowrap tabular-nums">{value}</dd>
    </div>
  )
}
