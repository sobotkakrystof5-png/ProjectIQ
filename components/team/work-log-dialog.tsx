'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Paperclip, PenLine, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { loadOpenWorkItems, loadWorkOptions, undoTeamWorkLog, type WorkOptions } from '@/app/tym/prace/actions'
import { formatMinutes } from '@/lib/process/time'
import { addDays } from '@/lib/ws/time'
import { WORK_LOG_MAX_DAYS_BACK, WORK_LOG_MAX_FILES, type TeamTimer } from '@/lib/team/work-model'
import { cn } from '@/lib/utils'

/**
 * Zapsat práci (R-214, TM05): co, jak, kde, odkaz, obrázek a čas, vazba na
 * zakázku, úkol a položku Procesu. Ve stopkovém režimu jen popis (zakázku,
 * úkol, položku a čas mají stopky). „Poslat klientovi ke schválení" pošle
 * položku nejdřív Kryštofovi (D-T3). Po uložení toast se Zpět (15 minut).
 */

const areaClass = cn(inputClass, 'h-auto min-h-24 py-2.5 leading-relaxed')
const WHAT_MISSING = 'Napište, co jste udělali.'

type Defaults = { projectId?: string | null; taskId?: string | null; itemId?: string | null }

export function WorkLogButton({
  today,
  timer,
  defaults,
  label = 'Zapsat práci',
  variant = 'primary',
  className,
  onDone,
}: {
  today: string
  /** Se stopkami: formulář je zastaví a zapíše. */
  timer?: TeamTimer | null
  defaults?: Defaults
  label?: string
  variant?: 'primary' | 'outline' | 'inverse' | 'ghost'
  className?: string
  onDone?: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant={variant} className={className} onClick={() => setOpen(true)}>
        <PenLine size={16} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </Button>
      <DialogContent className="max-w-xl">
        {open && (
          <WorkLogForm
            today={today}
            timer={timer ?? null}
            defaults={defaults}
            onClose={() => {
              setOpen(false)
              onDone?.()
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function WorkLogForm({ today, timer, defaults, onClose }: { today: string; timer: TeamTimer | null; defaults?: Defaults; onClose: () => void }) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [options, setOptions] = useState<WorkOptions | null>(null)
  const [projectId, setProjectId] = useState(defaults?.projectId ?? '')
  const [taskId, setTaskId] = useState(defaults?.taskId ?? '')
  const [itemId, setItemId] = useState(defaults?.itemId ?? '')
  const [items, setItems] = useState<{ id: string; body: string; waiting: boolean }[]>([])
  const [day, setDay] = useState(today)
  const [what, setWhat] = useState('')
  const [how, setHow] = useState('')
  const [place, setPlace] = useState('')
  const [link, setLink] = useState('')
  const [minutes, setMinutes] = useState('')
  const [review, setReview] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (timer) return
    let alive = true
    void loadWorkOptions().then((res) => {
      if (!alive) return
      if (res.ok) setOptions({ projects: res.projects, tasks: res.tasks })
      else setError(res.error)
    })
    return () => {
      alive = false
    }
  }, [timer])

  const itemProject = timer ? timer.projectId : projectId
  useEffect(() => {
    if (!itemProject) {
      setItems([])
      return
    }
    let alive = true
    void loadOpenWorkItems(itemProject).then((res) => {
      if (alive && res.ok) setItems(res.items)
    })
    return () => {
      alive = false
    }
  }, [itemProject])

  const tasks = (options?.tasks ?? []).filter((t) => !projectId || t.projectId === projectId || t.projectId === null)
  const reviewItemId = timer ? timer.workItemId : itemId
  const reviewItem = items.find((i) => i.id === reviewItemId)
  const canReview = Boolean(reviewItem && !reviewItem.waiting)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (what.trim().length < 3) {
      setError(WHAT_MISSING)
      return
    }
    if (!timer && !projectId && !taskId) {
      setError('Vyberte zakázku nebo úkol.')
      return
    }
    setSending(true)
    const form = new FormData()
    if (timer) form.set('stopky', '1')
    else {
      form.set('projectId', projectId)
      form.set('taskId', taskId)
      form.set('itemId', itemId)
      form.set('day', day)
      form.set('minutes', minutes)
    }
    form.set('what', what)
    form.set('how', how)
    form.set('place', place)
    form.set('link', link)
    form.set('review', review && canReview ? '1' : '0')
    for (const f of files) form.append('soubor', f)
    try {
      const res = await fetch('/api/tym/prace', { method: 'POST', body: form })
      const data = (await res.json().catch(() => null)) as { success?: boolean; error?: string; logId?: string; minutes?: number | null } | null
      if (!res.ok || !data?.success || !data.logId) {
        setError(data?.error ?? 'Zápis se nepovedl. Zkuste to prosím znovu.')
        return
      }
      const logId = data.logId
      const spent = typeof data.minutes === 'number' && data.minutes > 0 ? ` (${formatMinutes(data.minutes)})` : ''
      toast.success(review && canReview ? `Zapsáno a posláno Kryštofovi${spent}` : `Práce je zapsaná${spent}`, {
        description: review && canReview ? 'Klient to uvidí, až to Kryštof schválí.' : undefined,
        undo: async () => {
          const back = await undoTeamWorkLog(logId)
          if (!back.ok) toast.error(back.error)
          else toast.success('Zápis je vrácený')
          router.refresh()
        },
      })
      onClose()
      router.refresh()
    } catch {
      setError('Zápis se nepovedl. Zkontrolujte připojení a zkuste to znovu.')
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>{timer ? 'Zastavit stopky a zapsat' : 'Zapsat práci'}</DialogTitle>
        <DialogDescription>
          {timer
            ? `${timer.projectName}${timer.taskTitle ? ` · ${timer.taskTitle}` : ''}. Čas se spočítá sám.`
            : 'Co jste na webu udělali. Kryštof to uvidí ve svém přehledu.'}
        </DialogDescription>
      </DialogHeader>

      {!timer && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Zakázka
            <select
              className={inputClass}
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value)
                setItemId('')
                setReview(false)
                if (taskId && !options?.tasks.some((t) => t.id === taskId && (t.projectId === e.target.value || t.projectId === null))) setTaskId('')
              }}
              disabled={!options}
            >
              <option value="">{options ? 'Bez zakázky' : 'Načítám…'}</option>
              {options?.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Úkol (nepovinné)
            <select className={inputClass} value={taskId} onChange={(e) => setTaskId(e.target.value)} disabled={!options}>
              <option value="">Bez úkolu</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {!timer && projectId && items.length > 0 && (
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Položka z Procesu (nepovinné)
          <select
            className={inputClass}
            value={itemId}
            onChange={(e) => {
              setItemId(e.target.value)
              if (!e.target.value) setReview(false)
            }}
          >
            <option value="">Bez položky</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.body.length > 90 ? `${i.body.slice(0, 89)}…` : i.body}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Co jste udělali
        <textarea
          className={areaClass}
          value={what}
          onChange={(e) => setWhat(e.target.value)}
          maxLength={2000}
          required
          aria-invalid={error === WHAT_MISSING}
          placeholder="Třeba: Přidal jsem sekci Reference se třemi recenzemi."
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Jak (nepovinné)
        <textarea
          className={cn(areaClass, 'min-h-20')}
          value={how}
          onChange={(e) => setHow(e.target.value)}
          maxLength={2000}
          placeholder="Co bylo potřeba vyřešit, čím jste to udělali."
        />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Kde na webu (nepovinné)
          <input
            className={inputClass}
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            maxLength={300}
            placeholder="Úvodní stránka, patička…"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Odkaz (nepovinné)
          <input
            className={cn(inputClass, 'font-num text-sm')}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            maxLength={500}
            inputMode="url"
            placeholder="https://"
          />
        </label>
      </div>

      {!timer && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Den
            <input
              type="date"
              className={inputClass}
              value={day}
              min={addDays(today, -WORK_LOG_MAX_DAYS_BACK)}
              max={today}
              onChange={(e) => setDay(e.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Čas (nepovinné)
            <input
              className={cn(inputClass, 'font-num')}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              maxLength={20}
              placeholder="45 min nebo 1:30"
            />
          </label>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-ink">Obrázek (nepovinné)</span>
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
            setFiles([...files, ...picked].slice(0, WORK_LOG_MAX_FILES))
            e.target.value = ''
          }}
        />
        {files.length < WORK_LOG_MAX_FILES && (
          <div>
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
              <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />
              Přidat obrázek
            </Button>
          </div>
        )}
        <p className="text-xs text-quiet">Snímek obrazovky nebo PDF, nejvýš {WORK_LOG_MAX_FILES} souborů a dohromady 4 MB.</p>
      </div>

      {reviewItem && (
        <label className={cn('flex min-h-11 items-start gap-3 rounded-chip border border-navy-100 p-3 text-sm', !canReview && 'opacity-60')}>
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-navy-700"
            checked={review && canReview}
            disabled={!canReview}
            onChange={(e) => setReview(e.target.checked)}
          />
          <span>
            <span className="font-medium text-ink">Hotovo, poslat klientovi ke schválení</span>
            <span className="block text-quiet">
              {canReview
                ? 'Nejdřív to uvidí Kryštof. Klientovi to pošle, až to schválí.'
                : 'Tahle položka už čeká na Kryštofa.'}
            </span>
          </span>
        </label>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" disabled={sending} onClick={onClose}>
          Zavřít
        </Button>
        <Button type="submit" disabled={sending}>
          {sending ? 'Ukládám…' : timer ? 'Zastavit a zapsat' : 'Zapsat'}
        </Button>
      </div>
    </form>
  )
}
