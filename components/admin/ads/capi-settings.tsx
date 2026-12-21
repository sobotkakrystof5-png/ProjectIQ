'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardHead } from '@/components/admin/card'
import { toast } from '@/components/ui/toast'
import { setCapiEnabledAction } from '@/app/ads-actions'
import type { CapiStatus } from '@/lib/admin/ads/capi'
import { formatDateTime } from '@/lib/utils'

/**
 * Reklamy › Nastavení › Výsledky zpátky do Mety (R-206, RK07, Conversions API).
 * Vypnuté, dokud ho Kryštof nezapne a nepotvrdí, že předávání Metě uvádí
 * ochrana osobních údajů na jeho webu. Bez přístupu na serveru jen vysvětlí,
 * co chybí.
 */
export function AdsCapiSettings({ status }: { status: CapiStatus }) {
  const router = useRouter()
  const checkId = useId()
  const [pending, start] = useTransition()
  const [confirmed, setConfirmed] = useState(false)
  const on = status.setting.enabled

  const toggle = (enabled: boolean) =>
    start(async () => {
      const r = await setCapiEnabledAction(enabled ? { enabled: true, privacyConfirmed: confirmed } : { enabled: false })
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      setConfirmed(false)
      toast.success(r.message)
      router.refresh()
    })

  return (
    <Card className="min-w-0">
      <CardHead
        title="Výsledky zpátky do Mety"
        hint="Meta se dozví, kdo z reklam si domluvil schůzku a kdo zaplatil. Reklamy pak hledají lidi, kteří se stanou klienty, ne jen ty, kdo kliknou."
      />
      <div className="space-y-3 text-sm">
        <p className="text-quiet">
          Posílá se jen u vašich vlastních účtů, jen e-mail a telefon v nečitelné podobě (otisk) a jen za posledních 7 dní. Nic z toho se
          v aplikaci neukládá.
        </p>
        {!status.configured ? (
          <p className="rounded-chip border border-dashed border-navy-200 px-4 py-3 text-ink">
            Na serveru chybí přístup ke Conversions API (datová sada Mety a její token). Postup je v plánu Reklam, oddíl Ruční kroky RK07.
          </p>
        ) : on ? (
          <>
            <p className="text-ink">
              Zapnuto{status.setting.since ? ` od ${formatDateTime(status.setting.since)}` : ''}. Za 7 dní odešlo{' '}
              <span className="font-num">{status.sent7d}</span> {status.sent7d === 1 ? 'událost' : status.sent7d >= 2 && status.sent7d <= 4 ? 'události' : 'událostí'}
              {status.lastSentAt ? `, naposledy ${formatDateTime(status.lastSentAt)}` : ''}.
            </p>
            {status.lastError && (
              <p role="alert" className="text-danger">
                Poslední odeslání se nepovedlo: {status.lastError}
              </p>
            )}
            <Button variant="outline" disabled={pending} onClick={() => toggle(false)}>
              {pending ? 'Vypínám…' : 'Vypnout'}
            </Button>
          </>
        ) : (
          <>
            <label htmlFor={checkId} className="flex min-h-11 items-start gap-3 text-ink">
              <input
                id={checkId}
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-1 size-5 shrink-0 accent-navy-700"
              />
              <span>Ochrana osobních údajů na mém webu uvádí, že výsledky z reklam předávám Metě.</span>
            </label>
            <Button disabled={pending || !confirmed} onClick={() => toggle(true)}>
              {pending ? 'Zapínám…' : 'Zapnout'}
            </Button>
          </>
        )}
      </div>
    </Card>
  )
}
