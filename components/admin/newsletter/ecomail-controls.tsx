'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { connectEcomailAction, disconnectEcomailAction, syncEcomailAction } from '@/app/newsletter-actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'

const FAILED = { ok: false as const, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }

export function SyncButton({ variant = 'outline' }: { variant?: 'primary' | 'outline' }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant={variant}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await syncEcomailAction().catch(() => FAILED)
          if (result.ok) toast.success(result.message)
          else toast.error(result.error)
          router.refresh()
        })
      }
    >
      <RefreshCw size={15} strokeWidth={1.5} aria-hidden="true" className={pending ? 'animate-spin motion-reduce:animate-none' : undefined} />
      {pending ? 'Načítá se…' : 'Načíst teď'}
    </Button>
  )
}

export function ConnectButton({ disabled }: { disabled: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          const result = await connectEcomailAction().catch(() => FAILED)
          if (result.ok) toast.success('Ecomail je připojený', { description: 'Odběratelé se tam právě předávají.' })
          else toast.error(result.error)
          router.refresh()
        })
      }
    >
      {pending ? 'Připojuje se…' : 'Připojit Ecomail'}
    </Button>
  )
}

export function DisconnectButton() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const disconnect = () =>
    start(async () => {
      const result = await disconnectEcomailAction().catch(() => FAILED)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setOpen(false)
      toast.success('Ecomail je odpojený')
      router.refresh()
    })
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>Odpojit</Button>
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base leading-tight">Odpojit Ecomail?</DialogTitle>
            <DialogDescription>
              Noví odběratelé ani odhlášení se do Ecomailu přestanou posílat. Kdo se odhlásí v e-mailu, toho tady neuvidíte. Data na obou místech zůstanou.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>Zrušit</Button>
            <Button variant="danger" onClick={disconnect} disabled={pending}>{pending ? 'Odpojuje se…' : 'Odpojit'}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
