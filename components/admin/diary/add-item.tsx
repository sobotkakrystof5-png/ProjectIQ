'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { addDiaryItemsAction, deleteDiaryItemAction } from '@/app/diary-actions'
import { DIARY_PRIORITY_MAX } from '@/lib/admin/diary/model'
import { plural } from '@/lib/ws/plural'
import { cn } from '@/lib/utils'

/**
 * Nový úkol řádkem (R-189). Enter přidá, Shift+Enter nový řádek; vložený
 * seznam nebo diktát (ZakazIQ Voice vkládá do pole) udělá z každého řádku
 * úkol. Hvězdička = priority dne.
 */
export function DiaryAddItem({ day, placeholder, autoFocus }: { day: string; placeholder: string; autoFocus?: boolean }) {
  const router = useRouter()
  const ref = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [priority, setPriority] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const submit = () => {
    if (!text.trim() || pending) return
    setError(null)
    startTransition(async () => {
      const res = await addDiaryItemsAction({ day, text, isPriority: priority })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setText('')
      if (ref.current) ref.current.style.height = ''
      ref.current?.focus()
      router.refresh()
      const added = res.items
      if (res.demoted > 0) {
        toast.message(`Priority jsou nejvýš ${DIARY_PRIORITY_MAX} na den`, {
          description: `${plural(res.demoted, ['úkol je', 'úkoly jsou', 'úkolů je'])} bez hvězdičky.`,
        })
      }
      if (added.length > 1) {
        toast.success(`Přidáno ${plural(added.length, ['úkol', 'úkoly', 'úkolů'])}`, {
          undo: async () => {
            for (const item of added) {
              const back = await deleteDiaryItemAction(item.id)
              if (!back.ok) toast.error(back.error)
            }
            router.refresh()
          },
        })
      }
    })
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div
        className={cn(
          'flex items-end gap-1 rounded-chip border bg-surface p-1 transition-colors duration-200 ease-zq focus-within:border-navy-500 focus-within:ring-2 focus-within:ring-ring/30',
          error ? 'border-danger' : 'border-input',
        )}
      >
        <button
          type="button"
          aria-pressed={priority}
          aria-label={priority ? 'Přidat jako obyčejný úkol' : 'Přidat jako prioritu'}
          onClick={() => setPriority((p) => !p)}
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-navy-50 dark:hover:bg-navy-800',
            priority ? 'text-navy-700 dark:text-navy-200' : 'text-navy-300',
          )}
        >
          <Star size={18} strokeWidth={1.5} fill={priority ? 'currentColor' : 'none'} aria-hidden />
        </button>
        <textarea
          ref={ref}
          rows={1}
          value={text}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-invalid={error ? true : undefined}
          maxLength={20_000}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
            e.target.style.height = ''
            e.target.style.height = `${Math.min(e.target.scrollHeight, 240)}px`
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          className="min-h-11 flex-1 resize-none bg-transparent px-1 py-2.5 text-[15px] leading-snug text-ink placeholder:text-quiet focus-visible:outline-none"
        />
        <Button type="button" size="icon" variant="primary" onClick={submit} disabled={pending || !text.trim()} aria-label="Přidat úkol">
          <Plus size={18} strokeWidth={1.75} aria-hidden />
        </Button>
      </div>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
