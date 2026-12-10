'use client'

import { useState, useTransition } from 'react'
import { Card, CardHead } from '@/components/admin/card'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { setBriefingSetting } from '@/app/briefing-actions'

type Key = 'morning' | 'prep'

const MESSAGES: Record<Key, { on: string; off: string }> = {
  morning: { on: 'Ranní přehled vám přijde zítra v 7:00.', off: 'Ranní přehled e-mailem je vypnutý.' },
  prep: { on: 'Podklady vám přijdou hodinu před další schůzkou.', off: 'Podklady před schůzkou e-mailem jsou vypnuté.' },
}

/**
 * E-maily jen pro Kryštofa (R-190 D-RP7, R-191 D-RP5): ranní přehled v 7:00
 * a podklady hodinu před schůzkou. Výchozí zapnuto; vypnutí platí hned, bez
 * nasazení. Přehled na Dnes a podklady v panelu zůstávají i s vypnutým e-mailem.
 */
export function BriefingSettingsCard({ morning, prep }: { morning: boolean; prep: boolean }) {
  const [on, setOn] = useState<Record<Key, boolean>>({ morning, prep })
  const [pending, start] = useTransition()

  const change = (key: Key, next: boolean) => {
    setOn((prev) => ({ ...prev, [key]: next }))
    start(async () => {
      const res = await setBriefingSetting(key, next)
      if (!res.success) {
        setOn((prev) => ({ ...prev, [key]: !next }))
        toast.error(res.error)
        return
      }
      toast.success(next ? MESSAGES[key].on : MESSAGES[key].off, { undo: () => change(key, !next) })
    })
  }

  return (
    <Card id="ranni-prehled">
      <CardHead
        title="Ranní přehled a podklady"
        hint="V 7:00 e-mail se schůzkami, komu volat, nabídkami a penězi; když není co dělat, nepřijde nic. Hodinu před schůzkou s kontaktem odkaz na podklady."
      />
      <div className="flex min-h-11 items-center justify-between gap-4">
        <label htmlFor="briefing-morning" className="text-sm text-ink">
          Posílat ranní přehled e-mailem
        </label>
        <Switch id="briefing-morning" checked={on.morning} onCheckedChange={(v) => change('morning', v)} disabled={pending} />
      </div>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <label htmlFor="briefing-prep" className="text-sm text-ink">
          Posílat podklady hodinu před schůzkou
        </label>
        <Switch id="briefing-prep" checked={on.prep} onCheckedChange={(v) => change('prep', v)} disabled={pending} />
      </div>
    </Card>
  )
}
