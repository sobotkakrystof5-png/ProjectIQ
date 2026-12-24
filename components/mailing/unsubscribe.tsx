'use client'

import { useState, useTransition } from 'react'
import { unsubscribeMailingAction } from '@/app/m/[token]/odhlasit/actions'
import { Button } from '@/components/ui/button'

export function UnsubscribeMailing({ token, email, done }: { token: string; email: string; done: boolean }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>(done ? 'done' : 'idle')
  const [pending, start] = useTransition()
  if (state === 'done') return <p role="status" className="text-[15px] text-ink">Hotovo. Na {email} už vám žádný další nepošlu.</p>
  return (
    <>
      <p className="text-[15px] text-quiet">Na adresu {email} vám přestanou chodit e-maily s nabídkami a novinkami. Domluvené schůzky a faktury to neovlivní.</p>
      <div>
        <Button
          size="lg"
          disabled={pending}
          onClick={() => start(async () => setState((await unsubscribeMailingAction(token).catch(() => ({ ok: false }))).ok ? 'done' : 'failed'))}
        >
          {pending ? 'Odhlašuje se…' : 'Odhlásit se'}
        </Button>
      </div>
      {state === 'failed' && <p role="alert" className="text-[15px] text-danger">Odhlášení se nepovedlo. Zkuste to znovu, nebo odpovězte na e-mail.</p>}
    </>
  )
}
