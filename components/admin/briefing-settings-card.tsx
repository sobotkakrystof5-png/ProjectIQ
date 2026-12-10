'use client'

import { useState, useTransition } from 'react'
import { Card, CardHead } from '@/components/admin/card'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { setBriefingSetting } from '@/app/briefing-actions'

/**
 * Ranní přehled e-mailem (R-190, D-RP7). Výchozí zapnuto; vypnutí platí hned,
 * bez nasazení. Přehled na Dnes zůstává i s vypnutým e-mailem.
 */
export function BriefingSettingsCard({ morning }: { morning: boolean }) {
  const [on, setOn] = useState(morning)
  const [pending, start] = useTransition()

  const change = (next: boolean) => {
    setOn(next)
    start(async () => {
      const res = await setBriefingSetting('morning', next)
      if (!res.success) {
        setOn(!next)
        toast.error(res.error)
        return
      }
      toast.success(next ? 'Ranní přehled vám přijde zítra v 7:00.' : 'Ranní přehled e-mailem je vypnutý.', {
        undo: () => change(!next),
      })
    })
  }

  return (
    <Card id="ranni-prehled">
      <CardHead
        title="Ranní přehled"
        hint="Každý den v 7:00 vám přijde e-mail se schůzkami, komu volat, nabídkami a penězi. Když není co dělat, nepřijde nic."
      />
      <div className="flex min-h-11 items-center justify-between gap-4">
        <label htmlFor="briefing-morning" className="text-sm text-ink">
          Posílat ranní přehled e-mailem
        </label>
        <Switch id="briefing-morning" checked={on} onCheckedChange={change} disabled={pending} />
      </div>
    </Card>
  )
}
