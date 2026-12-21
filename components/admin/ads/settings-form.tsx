'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Card, CardHead } from '@/components/admin/card'
import { toast } from '@/components/ui/toast'
import { saveAdsSettingsAction } from '@/app/ads-actions'
import { ALERT_RULES, type AdsAlertRule, type AdsSettings } from '@/lib/admin/ads/settings'

/**
 * Nastavení Reklam (R-206, plán 5.7), část pro RK03: cíle a vypínače
 * upozornění. Bez cílů některá upozornění nemají s čím porovnávat, proto
 * u nich stojí, co chybí. Účty přibudou s Marketing API (RK05), kontext
 * pro AI s rozbory (RK04).
 */

type GoalKey = 'monthlyBudget' | 'maxCpl' | 'targetCostPerClient' | 'avgDealValue'

const GOALS: { key: GoalKey; label: string; hint: string }[] = [
  { key: 'monthlyBudget', label: 'Měsíční rozpočet', hint: 'Kolik chcete za měsíc utratit. Upozorním na 90 % a 100 %.' },
  { key: 'maxCpl', label: 'Nejvyšší cena za lead', hint: 'Dražší lead se už nevyplatí. Hlídá drahé leady a kampaně bez výsledku.' },
  { key: 'targetCostPerClient', label: 'Cílová cena za klienta', hint: 'Kolik smí stát jeden nový klient.' },
  { key: 'avgDealValue', label: 'Průměrná hodnota zakázky', hint: 'Pro odhad návratnosti, když ještě nejsou zaplacené faktury.' },
]

const toInput = (v: number | null) => (v === null ? '' : String(v).replace('.', ','))
const fromInput = (v: string): number | null => {
  const n = Number(v.replace(/\s/g, '').replace(',', '.'))
  return v.trim() === '' || !Number.isFinite(n) ? null : n
}

export function AdsSettingsForm({ settings, currency }: { settings: AdsSettings; currency: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [goals, setGoals] = useState<Record<GoalKey, string>>({
    monthlyBudget: toInput(settings.monthlyBudget),
    maxCpl: toInput(settings.maxCpl),
    targetCostPerClient: toInput(settings.targetCostPerClient),
    avgDealValue: toInput(settings.avgDealValue),
  })
  const [disabled, setDisabled] = useState<Set<AdsAlertRule>>(new Set(settings.disabledAlerts))
  const baseId = useId()

  const invalid = GOALS.filter((g) => goals[g.key].trim() !== '' && (fromInput(goals[g.key]) === null || (fromInput(goals[g.key]) ?? 0) <= 0))
  const has = (key: GoalKey) => (fromInput(goals[key]) ?? 0) > 0

  const save = () =>
    start(async () => {
      const r = await saveAdsSettingsAction({
        monthlyBudget: fromInput(goals.monthlyBudget),
        maxCpl: fromInput(goals.maxCpl),
        targetCostPerClient: fromInput(goals.targetCostPerClient),
        avgDealValue: fromInput(goals.avgDealValue),
        disabledAlerts: [...disabled],
      })
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      router.refresh()
      toast.success('Nastavení je uložené', { description: 'Upozornění se přepočítají při další synchronizaci.' })
    })

  return (
    <form
      className="grid gap-6 lg:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (invalid.length === 0) save()
      }}
    >
      <Card className="min-w-0">
        <CardHead title="Cíle" hint={`Částky v měně účtu (${currency}). Prázdné pole = bez cíle.`} />
        <div className="space-y-5">
          {GOALS.map((g) => {
            const id = `${baseId}-${g.key}`
            const bad = invalid.some((x) => x.key === g.key)
            return (
              <div key={g.key} className="space-y-1.5">
                <label htmlFor={id} className="text-sm font-medium text-ink">
                  {g.label}
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={goals[g.key]}
                    aria-invalid={bad}
                    aria-describedby={`${id}-hint`}
                    onChange={(e) => setGoals((prev) => ({ ...prev, [g.key]: e.target.value }))}
                    className="max-w-[12rem] font-num"
                  />
                  <span className="text-sm text-quiet">{currency}</span>
                </div>
                <p id={`${id}-hint`} className={bad ? 'text-sm text-danger' : 'text-sm text-quiet'}>
                  {bad ? 'Zadejte kladné číslo, třeba 350.' : g.hint}
                </p>
              </div>
            )
          })}
        </div>
      </Card>

      <Card className="min-w-0">
        <CardHead title="Upozornění" hint="Co hlídat. Vypnuté pravidlo se v odznaku ani na Dnes neukáže." />
        <ul className="-my-2 divide-y divide-navy-100">
          {ALERT_RULES.filter((r) => r.rule !== 'budget_100').map((r) => {
            const id = `${baseId}-${r.rule}`
            const missing = (r.needs === 'maxCpl' && !has('maxCpl')) || (r.needs === 'monthlyBudget' && !has('monthlyBudget'))
            return (
              <li key={r.rule} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <label htmlFor={id} className="text-sm font-medium text-ink">
                    {r.label}
                  </label>
                  <p className="text-sm text-quiet">{r.when}</p>
                  {missing && !disabled.has(r.rule) && (
                    <p className="text-sm text-signal-ink">Potřebuje {r.needs === 'maxCpl' ? 'nejvyšší cenu za lead' : 'měsíční rozpočet'}.</p>
                  )}
                </div>
                <Switch
                  id={id}
                  className="mt-1"
                  checked={!disabled.has(r.rule)}
                  onCheckedChange={(on) =>
                    setDisabled((prev) => {
                      const next = new Set(prev)
                      if (on) next.delete(r.rule)
                      else next.add(r.rule)
                      return next
                    })
                  }
                />
              </li>
            )
          })}
        </ul>
      </Card>

      <div className="lg:col-span-2">
        <Button type="submit" disabled={pending || invalid.length > 0}>
          {pending ? 'Ukládám…' : 'Uložit nastavení'}
        </Button>
      </div>
    </form>
  )
}
