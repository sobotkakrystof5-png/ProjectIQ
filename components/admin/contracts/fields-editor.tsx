'use client'

import { inputClass } from '@/components/ui/input'
import { cn } from '@/lib/ws/utils'
import { FIELD_VALUE_MAX, type ContractFieldDef, type FieldValues } from '@/lib/admin/contracts/model'

/**
 * Kolonky smlouvy (R-205). Povinná prázdná kolonka má čárkovaný okraj teplé
 * barvy (jako `[DOPLNIT]` v náhledu), kolonka z Pravidel nese štítek
 * „z Pravidel“ — doplní ji AI, nebo vy.
 */

export function FieldsEditor({
  defs,
  values,
  onChange,
  disabled,
  onFocusField,
}: {
  defs: readonly ContractFieldDef[]
  values: FieldValues
  onChange: (key: string, value: string) => void
  disabled?: boolean
  onFocusField?: (key: string) => void
}) {
  if (defs.length === 0) return <p className="text-sm text-quiet">Tahle smlouva nemá kolonky. Text pište rovnou do článků.</p>
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {defs.map((d) => {
        const value = values[d.key] ?? ''
        const empty = !value.trim()
        const id = `field-${d.key}`
        const gap = empty && d.required
        const common = {
          id,
          value,
          disabled,
          maxLength: FIELD_VALUE_MAX,
          onFocus: () => onFocusField?.(d.key),
          onChange: (e: { target: { value: string } }) => onChange(d.key, e.target.value),
          'aria-describedby': d.hint ? `${id}-hint` : undefined,
          className: cn(inputClass, gap && 'border-dashed border-signal-line bg-signal-bg/60'),
        }
        return (
          <div key={d.key} className={cn('flex min-w-0 flex-col gap-1.5', d.type === 'longtext' && 'sm:col-span-2')}>
            <label htmlFor={id} className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-ink">
              {d.label}
              {d.required && <span className="sr-only">(povinné)</span>}
              {d.source === 'rules' && <span className="font-num text-[11px] font-normal uppercase tracking-[0.08em] text-quiet">z Pravidel</span>}
              {d.optional && <span className="text-xs font-normal text-quiet">nepovinné</span>}
            </label>
            {d.type === 'longtext' ? (
              <textarea {...common} rows={Math.min(8, Math.max(3, value.split('\n').length + 1))} className={cn(common.className, 'h-auto py-2.5 leading-relaxed')} />
            ) : (
              <input
                {...common}
                type={d.type === 'date' ? 'date' : 'text'}
                inputMode={d.type === 'money' || d.type === 'number' || d.type === 'percent' ? 'decimal' : undefined}
              />
            )}
            {d.hint && (
              <p id={`${id}-hint`} className="text-xs text-quiet">
                {d.hint}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}
