'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Paperclip, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { acceptTeamTask, planTeamTask, startTeamTask } from '@/app/tym/ukoly/actions'
import { CHAT_MAX_FILES } from '@/lib/chat/types'
import { addDays } from '@/lib/ws/time'
import { formatTaskDay, memberActions, type TaskStatus } from '@/lib/team/tasks-model'
import { cn } from '@/lib/utils'

/**
 * Akce úkolu pro člověka z týmu (R-214, TM04): jedna hlavní akce podle stavu
 * (Přijmout → Začít → Odevzdat), vedle ní plán na den. Odevzdání otevře
 * formulář: co jsem udělal (povinně), jak, odkazy a soubory.
 */

const areaClass = cn(inputClass, 'h-auto min-h-28 py-2.5 leading-relaxed')

export function TeamTaskActions({ taskId, status, plannedOn, today }: { taskId: string; status: TaskStatus; plannedOn: string | null; today: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [submitting, setSubmitting] = useState(false)
  const [day, setDay] = useState(plannedOn ?? today)
  const actions = memberActions(status)
  if (actions.length === 0) return null

  const call = (run: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) =>
    startTransition(async () => {
      const res = await run()
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(done)
      router.refresh()
    })

  const primary = actions[0]
  const plan = (next: string | null) =>
    call(
      () => planTeamTask(taskId, next),
      next ? (next === today ? 'Naplánováno na dnes' : `Naplánováno na ${formatTaskDay(next)}`) : 'Plán je zrušený',
    )

  return (
    <div className="flex flex-col gap-4">
      {!submitting && (
        <div className="flex flex-wrap items-center gap-2">
          {primary === 'accept' && (
            <Button disabled={pending} onClick={() => call(() => acceptTeamTask(taskId), 'Úkol je přijatý')}>
              Přijmout úkol
            </Button>
          )}
          {primary === 'start' && (
            <Button disabled={pending} onClick={() => call(() => startTeamTask(taskId), 'Pracujete na úkolu')}>
              Začít pracovat
            </Button>
          )}
          {primary === 'submit' && (
            <Button disabled={pending} onClick={() => setSubmitting(true)}>
              Odevzdat
            </Button>
          )}
          {primary !== 'submit' && actions.includes('submit') && (
            <Button variant="outline" disabled={pending} onClick={() => setSubmitting(true)}>
              Odevzdat
            </Button>
          )}
        </div>
      )}

      {submitting && <SubmitForm taskId={taskId} onCancel={() => setSubmitting(false)} />}

      {!submitting && actions.includes('plan') && (
        <div className="rounded-chip border border-navy-100 bg-navy-50/50 p-3">
          <p className="text-sm font-medium text-ink">Kdy na tom budete pracovat?</p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <Button variant="outline" disabled={pending || plannedOn === today} onClick={() => plan(today)}>
              Dnes
            </Button>
            <Button variant="outline" disabled={pending || plannedOn === addDays(today, 1)} onClick={() => plan(addDays(today, 1))}>
              Zítra
            </Button>
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                plan(day)
              }}
            >
              <label className="flex flex-col gap-1 text-xs text-quiet">
                Jiný den
                <input
                  type="date"
                  className={cn(inputClass, 'w-44')}
                  value={day}
                  min={today}
                  max={addDays(today, 366)}
                  onChange={(e) => setDay(e.target.value)}
                  required
                />
              </label>
              <Button type="submit" variant="outline" disabled={pending || !day || day === plannedOn}>
                Naplánovat
              </Button>
            </form>
            {plannedOn && (
              <Button variant="ghost" disabled={pending} onClick={() => plan(null)}>
                Zrušit plán
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function SubmitForm({ taskId, onCancel }: { taskId: string; onCancel: () => void }) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [what, setWhat] = useState('')
  const [how, setHow] = useState('')
  const [links, setLinks] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!what.trim()) {
      setError('Napište, co jste udělali.')
      return
    }
    setSending(true)
    const form = new FormData()
    form.set('taskId', taskId)
    form.set('what', what)
    form.set('how', how)
    form.set('links', links)
    for (const f of files) form.append('soubor', f)
    try {
      const res = await fetch('/api/tym/ukoly/odevzdat', { method: 'POST', body: form })
      const data = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null
      if (!res.ok || !data?.success) {
        setError(data?.error ?? 'Odevzdání se nepovedlo. Zkuste to prosím znovu.')
        return
      }
      toast.success('Odevzdáno', { description: 'Kryštof dostal upozornění. Až úkol zkontroluje, dáme vám vědět.' })
      onCancel()
      router.refresh()
    } catch {
      setError('Odevzdání se nepovedlo. Zkontrolujte připojení a zkuste to znovu.')
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-box border border-navy-100 bg-surface p-4 md:p-5" noValidate>
      <h2 className="text-base font-semibold text-ink">Odevzdat úkol</h2>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Co jste udělali
        <textarea
          className={areaClass}
          value={what}
          onChange={(e) => setWhat(e.target.value)}
          maxLength={4000}
          required
          aria-invalid={error !== null && !what.trim()}
          placeholder="Třeba: Přidal jsem sekci Reference se třemi recenzemi."
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Jak a kde (nepovinné)
        <textarea
          className={areaClass}
          value={how}
          onChange={(e) => setHow(e.target.value)}
          maxLength={4000}
          placeholder="Na které stránce, v jaké části webu, co bylo potřeba vyřešit."
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Odkazy (nepovinné, každý na nový řádek)
        <textarea
          className={cn(areaClass, 'min-h-20 font-num text-sm')}
          value={links}
          onChange={(e) => setLinks(e.target.value)}
          maxLength={5000}
          inputMode="url"
          placeholder="https://"
        />
      </label>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-ink">Soubory (nepovinné)</span>
        {files.length > 0 && (
          <ul className="flex flex-col gap-1">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex min-h-11 items-center gap-2 rounded-chip border border-navy-100 px-3 text-sm">
                <Paperclip size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <button
                  type="button"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-quiet hover:bg-navy-50"
                  aria-label={`Odebrat ${f.name}`}
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                >
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={fileRef}
          type="file"
          className="sr-only"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          multiple
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? [])
            setFiles([...files, ...picked].slice(0, CHAT_MAX_FILES))
            e.target.value = ''
          }}
        />
        {files.length < CHAT_MAX_FILES && (
          <div>
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
              <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />
              Přidat soubor
            </Button>
          </div>
        )}
        <p className="text-xs text-quiet">Obrázek nebo PDF, nejvýš {CHAT_MAX_FILES} souborů a dohromady 4 MB.</p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={sending}>
          {sending ? 'Odevzdávám…' : 'Odevzdat Kryštofovi'}
        </Button>
        <Button type="button" variant="ghost" disabled={sending} onClick={onCancel}>
          Zpět
        </Button>
      </div>
    </form>
  )
}
