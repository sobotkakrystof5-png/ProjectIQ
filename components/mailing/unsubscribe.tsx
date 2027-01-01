'use client'

import { useState, useTransition } from 'react'
import { unsubscribeMailingAction } from '@/app/m/[token]/odhlasit/actions'
import { Pixel, vizeonButton } from '@/components/vizeon/brand'

export function UnsubscribeMailing({ token, email, done }: { token: string; email: string; done: boolean }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>(done ? 'done' : 'idle')
  const [pending, start] = useTransition()
  if (state === 'done') return <p role="status" className="text-[18px] leading-[1.6]">Hotovo. Na {email} už vám žádný další nepošlu.</p>
  return (
    <>
      <p className="text-[18px] leading-[1.6] [overflow-wrap:anywhere]">Na adresu {email} vám přestanou chodit e-maily s nabídkami a novinkami. Domluvené schůzky a faktury to neovlivní.</p>
      <div>
        <button
          type="button"
          className={vizeonButton.cta}
          disabled={pending}
          onClick={() => start(async () => setState((await unsubscribeMailingAction(token).catch(() => ({ ok: false }))).ok ? 'done' : 'failed'))}
        >
          {pending ? 'Odhlašuje se…' : 'Odhlásit se'}
        </button>
      </div>
      {state === 'failed' && (
        <p role="alert" className="flex gap-3 text-[16px] leading-[1.5]">
          <Pixel className="mt-2 bg-danger" />
          Odhlášení se nepovedlo. Zkuste to znovu, nebo odpovězte na e-mail.
        </p>
      )}
    </>
  )
}
