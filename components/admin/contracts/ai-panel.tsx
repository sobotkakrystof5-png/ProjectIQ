'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Send, Sparkles } from 'lucide-react'
import { chatContractAction, fillContractAiAction } from '@/app/contract-ai-actions'
import { undoContractVersionAction } from '@/app/contract-actions'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'
import { cn } from '@/lib/ws/utils'

/**
 * AI u smlouvy (R-205, SM03). „Doplnit pomocí AI“ vyplní jen prázdné kolonky
 * z Pravidel a dat, chat upraví články podle pokynu. Každá změna je nová verze
 * se Zpět. S neuloženými změnami v okně AI nesahá na text.
 */

export type AiChatMessage = { id: string; role: 'user' | 'assistant'; text: string; versionId: string | null }

export function AiPanel({
  contractId,
  versionId,
  dirty,
  configured,
  initialChat,
}: {
  contractId: string
  versionId: string | null
  dirty: boolean
  configured: boolean
  initialChat: AiChatMessage[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState<'fill' | 'chat' | null>(null)
  const [message, setMessage] = useState('')
  const [chat, setChat] = useState<AiChatMessage[]>(initialChat)
  const listRef = useRef<HTMLOListElement>(null)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [chat.length])

  const undo = (newVersion: string, previous: string | null) => {
    void undoContractVersionAction(contractId, newVersion, previous).then((r) => {
      if (r.ok) toast.message('Změna od AI vrácená.')
      else toast.error(r.error)
      router.refresh()
    })
  }

  const fill = () => {
    setBusy('fill')
    start(async () => {
      const res = await fillContractAiAction(contractId)
      setBusy(null)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const notes = res.notes.length > 0 ? res.notes.join(' ') : undefined
      if (res.versionId) {
        const v = res.versionId
        toast.success(`AI doplnila: ${res.filled.map((f) => f.label).join(', ')}.`, {
          description: notes,
          undo: () => undo(v, res.previousVersionId),
          duration: 10000,
        })
        router.refresh()
      } else toast.message('Z Pravidel a dat AI nic dalšího nedoplní.', { description: notes, duration: 8000 })
    })
  }

  const send = () => {
    const text = message.trim()
    if (!text) return
    setBusy('chat')
    setChat((c) => [...c, { id: `local-${Date.now()}`, role: 'user', text, versionId: null }])
    setMessage('')
    start(async () => {
      const res = await chatContractAction(contractId, text, versionId)
      setBusy(null)
      if (!res.ok) {
        toast.error(res.error)
        setMessage(text)
        setChat((c) => c.slice(0, -1))
        return
      }
      setChat((c) => [...c, { id: `local-${Date.now()}-a`, role: 'assistant', text: res.reply, versionId: res.versionId }])
      if (res.versionId) {
        const v = res.versionId
        toast.success('Smlouva upravená podle pokynu.', { undo: () => undo(v, res.previousVersionId), duration: 10000 })
        router.refresh()
      }
    })
  }

  if (!configured) {
    return (
      <Card>
        <CardHead title="AI" hint="AI není nastavená (chybí klíč k modelu). Smlouvu upravíte ručně." />
      </Card>
    )
  }

  const locked = dirty || pending
  return (
    <Card>
      <CardHead
        title="AI"
        hint="Bere jen to, co stojí v Pravidlech, ve vzorech a v datech klienta. Co neví, nechá [DOPLNIT]."
        action={
          <Button variant="outline" onClick={fill} disabled={locked}>
            <Sparkles size={16} strokeWidth={1.5} aria-hidden />
            {busy === 'fill' ? 'Doplňuji…' : 'Doplnit pomocí AI'}
          </Button>
        }
      />
      {dirty && <p className="mb-3 text-sm text-quiet">Nejdřív uložte nebo zahoďte rozepsané změny.</p>}
      {chat.length > 0 && (
        <ol ref={listRef} className="mb-4 flex max-h-80 flex-col gap-2 overflow-y-auto" aria-label="Konverzace s AI">
          {chat.map((m) => (
            <li
              key={m.id}
              className={cn(
                'max-w-[90%] whitespace-pre-wrap rounded-chip px-3 py-2 text-sm',
                m.role === 'user' ? 'self-end bg-navy-700 text-white' : 'self-start bg-navy-50 text-ink',
              )}
            >
              {m.text}
              {m.versionId && <span className="mt-1 block text-xs opacity-75">Uloženo jako nová verze.</span>}
            </li>
          ))}
          {busy === 'chat' && <li className="self-start rounded-chip bg-navy-50 px-3 py-2 text-sm text-quiet">Píšu…</li>}
        </ol>
      )}
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <label htmlFor="contract-ai-message" className="text-sm font-medium text-ink">
          Co změnit
        </label>
        <textarea
          id="contract-ai-message"
          rows={3}
          maxLength={4000}
          className={cn(inputClass, 'h-auto min-h-[88px] py-2.5')}
          placeholder="Třeba: přidej článek o hostingu, zkrať záruku na text z Pravidel, napiš to jednodušeji."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              send()
            }
          }}
        />
        <Button type="submit" variant="outline" disabled={locked || !message.trim()} className="self-end">
          <Send size={16} strokeWidth={1.5} aria-hidden />
          {busy === 'chat' ? 'Upravuji…' : 'Poslat'}
        </Button>
      </form>
    </Card>
  )
}
