'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { blockPersonAction, pauseWaveAction, repliedAction, unscheduleWaveAction } from '@/app/mailing-actions'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'

const FAILED = { ok: false as const, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
type Res = { ok: true } | { ok: false; error: string }

/** Změna hned, vrátit jde z oznámení. */
function useChange() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const change = (run: () => Promise<Res>, done: string, undo?: () => Promise<Res>) =>
    start(async () => {
      const res = await run().catch(() => FAILED)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.refresh()
      toast.success(done, undo && {
        undo: () =>
          start(async () => {
            const back = await undo().catch(() => FAILED)
            if (!back.ok) toast.error(back.error)
            router.refresh()
          }),
      })
    })
  return { pending, change }
}

export function WaveControls({ id, status }: { id: string; status: string }) {
  const { pending, change } = useChange()
  if (status === 'scheduled') {
    return <Button variant="outline" disabled={pending} onClick={() => change(() => unscheduleWaveAction(id), 'Vlna je zase rozepsaná')}>Zrušit plán a upravit</Button>
  }
  if (status === 'sending') {
    return <Button variant="outline" disabled={pending} onClick={() => change(() => pauseWaveAction(id, true), 'Vlna je pozastavená', () => pauseWaveAction(id, false))}>Pozastavit</Button>
  }
  if (status === 'paused') {
    return <Button disabled={pending} onClick={() => change(() => pauseWaveAction(id, false), 'Vlna pokračuje', () => pauseWaveAction(id, true))}>Pokračovat</Button>
  }
  return null
}

export function RepliedButton({ id, replied }: { id: string; replied: boolean }) {
  const { pending, change } = useChange()
  return (
    <Button
      variant="ghost"
      disabled={pending}
      onClick={() => change(() => repliedAction(id, !replied), replied ? 'Odpověď je zrušená' : 'Zapsáno, že odpověděl', () => repliedAction(id, replied))}
    >
      {replied ? 'Zrušit odpověď' : 'Odpověděl'}
    </Button>
  )
}

export function BlockButton({ email, blocked }: { email: string; blocked: boolean }) {
  const { pending, change } = useChange()
  return (
    <Button
      variant="ghost"
      disabled={pending}
      onClick={() => change(() => blockPersonAction(email, !blocked), blocked ? 'E-maily zase může dostávat' : 'Další e-maily nedostane', () => blockPersonAction(email, blocked))}
    >
      {blocked ? 'Zase posílat' : 'Neposílat'}
    </Button>
  )
}
