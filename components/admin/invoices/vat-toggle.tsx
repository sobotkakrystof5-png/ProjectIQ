'use client'

import { cn } from '@/lib/utils'

/** Plátce / Neplátce DPH — dvě tlačítka, „nevíme" je stav bez stisknutého. */
export function VatToggle({
  label,
  value,
  disabled,
  onChoose,
}: {
  label: string
  value: boolean | null
  disabled?: boolean
  onChoose: (value: boolean) => void
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full border border-navy-100 bg-surface p-0.5">
      {[
        { v: true, label: 'Plátce DPH' },
        { v: false, label: 'Neplátce' },
      ].map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={value === option.v}
          disabled={disabled}
          onClick={() => onChoose(option.v)}
          className={cn(
            'h-11 rounded-full px-4 text-sm font-semibold transition-colors',
            value === option.v ? 'bg-navy-700 text-white' : 'text-quiet hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
