'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { restoreMemberStatusAction, setMemberEnabledAction, setMemberNdaAction } from '@/app/team-actions'
import type { TeamStatus } from '@/lib/admin/team/model'

/** Vypnout / zapnout člověka. Platí hned (D-T11), Zpět vrátí původní stav. */
export function MemberEnableButton({ memberId, name, status }: { memberId: string; name: string; status: TeamStatus }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const enable = status === 'disabled'

  const run = () =>
    startTransition(async () => {
      const res = await setMemberEnabledAction(memberId, enable)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.refresh()
      toast.success(enable ? `${name} je zpátky v týmu` : `${name} je vypnutý`, {
        description: enable ? undefined : 'Do týmu se už nedostane. Jeho práce zůstává.',
        undo: async () => {
          const back = await restoreMemberStatusAction(memberId, res.previous)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })

  return (
    <Button variant={enable ? 'outline' : 'ghost'} onClick={run} disabled={pending}>
      {enable ? 'Zapnout' : 'Vypnout'}
    </Button>
  )
}

/** Den podpisu NDA (D-T16). Systém nic nevynucuje, jen připomíná, když chybí. */
export function MemberNdaField({ memberId, ndaOn }: { memberId: string; ndaOn: string | null }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(ndaOn ?? '')

  const save = (on: string | null) =>
    startTransition(async () => {
      const res = await setMemberNdaAction({ id: memberId, on })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setOpen(false)
      router.refresh()
      toast.success(on ? 'NDA je zapsaná' : 'NDA je odebraná')
    })

  if (!open) {
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        {ndaOn ? 'Upravit NDA' : 'Zapsat NDA'}
      </Button>
    )
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save(value || null)
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Podepsaná dne
        <Input type="date" value={value} onChange={(e) => setValue(e.target.value)} className="w-44" />
      </label>
      <Button type="submit" disabled={pending || !value}>
        Uložit
      </Button>
      {ndaOn && (
        <Button type="button" variant="ghost" disabled={pending} onClick={() => save(null)}>
          Odebrat
        </Button>
      )}
      <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
        Zrušit
      </Button>
    </form>
  )
}
