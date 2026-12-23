'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { inviteTeamMemberAction, undoTeamInviteAction } from '@/app/team-actions'

/**
 * Pozvat člověka do týmu (R-214, D-T9). E-mail odejde až po vypršení Zpět
 * (fronta odkladu). Bez klíče Resendu se ukáže odkaz ke zkopírování.
 */
export function TeamInviteForm() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [manualUrl, setManualUrl] = useState<string | null>(null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setManualUrl(null)
    startTransition(async () => {
      const res = await inviteTeamMemberAction({ name, email })
      if (!res.ok) {
        setError(res.error)
        return
      }
      const sentTo = email.trim()
      setName('')
      setEmail('')
      router.refresh()
      if (res.url) setManualUrl(res.url)
      toast.success(res.emailScheduled ? 'Pozvánka je na cestě' : 'Pozvánka je připravená', {
        description: res.emailScheduled
          ? `E-mail pro ${sentTo} odejde za pár vteřin.`
          : 'E-mail teď poslat nejde. Odkaz níž pošlete člověku sami.',
        duration: 10_000,
        undo: async () => {
          const back = await undoTeamInviteAction(res.inviteId, res.created)
          if (!back.ok) toast.error(back.error)
          setManualUrl(null)
          router.refresh()
        },
      })
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Jméno a příjmení
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" required />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          E-mail
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={320}
            autoComplete="off"
            inputMode="email"
            required
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Zvu…' : 'Pozvat do týmu'}
        </Button>
        <p className="text-xs text-quiet">Odkaz platí 7 dní a funguje jen pro tenhle e-mail.</p>
      </div>
      {manualUrl && (
        <div className="flex flex-col gap-2 rounded-chip border border-navy-100 bg-navy-50 p-3">
          <span className="text-sm text-ink">Odkaz pro pozvaného (nikomu jinému ho neposílejte):</span>
          <span className="break-all font-mono text-xs text-navy-700">{manualUrl}</span>
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(manualUrl).then(
                  () => toast.success('Odkaz je zkopírovaný'),
                  () => toast.error('Odkaz se nepodařilo zkopírovat. Označte ho a zkopírujte ručně.'),
                )
              }}
            >
              Zkopírovat odkaz
            </Button>
          </div>
        </div>
      )}
    </form>
  )
}
