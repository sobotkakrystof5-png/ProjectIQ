'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input, inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { createTeamTaskAction, undoCreateTeamTaskAction } from '@/app/team-actions'
import type { TaskTargets } from '@/lib/admin/team/tasks'
import { pragueToday } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Zadat úkol člověku z týmu (R-214, TM04): komu, zakázka nebo bez ní (D-T15),
 * co, zadání a termín. Upozornění člověku odejde až po vypršení Zpět.
 * Ze zakázky jsou člověk i zakázka dané (`fixed`).
 */
export function TeamTaskForm({
  targets,
  fixed,
  onDone,
}: {
  targets: TaskTargets
  fixed?: { memberId: string; projectId: string }
  onDone?: () => void
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [memberId, setMemberId] = useState(fixed?.memberId ?? (targets.members.length === 1 ? targets.members[0].id : ''))
  const [projectId, setProjectId] = useState(fixed?.projectId ?? '')
  const [title, setTitle] = useState('')
  const [brief, setBrief] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [error, setError] = useState<string | null>(null)
  const today = pragueToday()

  // Zakázku jde vybrat jen z těch, které má vybraný člověk přidělené.
  const projects = useMemo(() => targets.projects.filter((p) => p.memberId === memberId), [targets.projects, memberId])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!memberId) return setError('Vyberte, komu úkol je.')
    if (!title.trim()) return setError('Napište, co je potřeba udělat.')
    startTransition(async () => {
      const res = await createTeamTaskAction({
        memberId,
        projectId: projectId || null,
        title,
        brief,
        dueOn: dueOn || null,
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setTitle('')
      setBrief('')
      setDueOn('')
      if (!fixed) setProjectId('')
      router.refresh()
      onDone?.()
      toast.success(`Úkol pro ${res.memberName} je zadaný`, {
        description: 'Upozornění mu odejde za pár vteřin.',
        duration: 10_000,
        undo: async () => {
          const back = await undoCreateTeamTaskAction(res.taskId, res.eventId)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      {!fixed && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Komu
            <select
              className={inputClass}
              value={memberId}
              onChange={(e) => {
                setMemberId(e.target.value)
                setProjectId('')
              }}
              required
            >
              <option value="">Vyberte člověka</option>
              {targets.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.invited ? ' (pozvánku ještě nepřijal)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Zakázka
            <select className={inputClass} value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={!memberId}>
              <option value="">Bez zakázky</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Co je potřeba udělat
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required placeholder="Třeba: Přidat sekci Reference" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Zadání (nepovinné)
        <textarea
          className={cn(inputClass, 'h-auto min-h-24 py-2.5 leading-relaxed')}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          maxLength={4000}
          placeholder="Co přesně, kde a podle čeho. Odkazy na podklady."
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink sm:max-w-xs">
        Termín (nepovinný)
        <input type="date" className={inputClass} value={dueOn} min={today} onChange={(e) => setDueOn(e.target.value)} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Zadávám…' : 'Zadat úkol'}
        </Button>
      </div>
    </form>
  )
}
