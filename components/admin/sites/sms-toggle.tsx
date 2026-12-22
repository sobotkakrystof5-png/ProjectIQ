'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/components/ui/toast'
import { setSiteSmsAction } from '@/app/sites-actions'

/** SMS při výpadku u webu (R-211): nejvýš jedna za den. Upozornění ve zvonku chodí vždy. */
export function SmsToggle({ siteId, on }: { siteId: string; on: boolean }) {
  const router = useRouter()
  const [checked, setChecked] = useState(on)
  const [pending, startTransition] = useTransition()
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
      <input
        type="checkbox"
        checked={checked}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked
          setChecked(next)
          startTransition(async () => {
            const res = await setSiteSmsAction(siteId, next)
            if (!res.ok) {
              setChecked(!next)
              toast.error(res.error)
              return
            }
            router.refresh()
          })
        }}
        className="mt-0.5 h-5 w-5 shrink-0 accent-navy-700"
      />
      <span>
        Při výpadku poslat SMS
        <span className="block text-quiet">Nejvýš jednu za den. Upozornění ve zvonku přijde vždy.</span>
      </span>
    </label>
  )
}
