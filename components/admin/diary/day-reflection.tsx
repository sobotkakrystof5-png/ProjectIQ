'use client'

import { useEffect, useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/components/ui/toast'
import { saveDiaryDayAction } from '@/app/diary-actions'
import { DIARY_NOTES_MAX, DIARY_RATING_LABELS, DIARY_RATING_TEXT_MAX, type DiaryDay } from '@/lib/admin/diary/model'
import { cn } from '@/lib/utils'

/**
 * Poznámky a hodnocení dne (R-189). Text se uloží, když pole opustíte,
 * známka hned po klepnutí (druhé klepnutí na tutéž ji zruší).
 */

type Field = 'notes' | 'ratingGood' | 'ratingBad'

const TEXTAREA =
  'w-full resize-y rounded-chip border border-input bg-surface px-3 py-2.5 text-[15px] leading-snug text-ink placeholder:text-quiet focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

export function DiaryReflection({
  day,
  showRating,
  showNotes = true,
  ratingQuestion = 'Jak se den povedl?',
}: {
  day: DiaryDay
  showRating: boolean
  showNotes?: boolean
  ratingQuestion?: string
}) {
  const router = useRouter()
  const id = useId()
  const [, startTransition] = useTransition()
  const [values, setValues] = useState<Record<Field, string>>({
    notes: day.notes ?? '',
    ratingGood: day.ratingGood ?? '',
    ratingBad: day.ratingBad ?? '',
  })
  const [rating, setRating] = useState<number | null>(day.rating)
  const [saved, setSaved] = useState<Field | 'rating' | null>(null)

  useEffect(() => {
    setValues({ notes: day.notes ?? '', ratingGood: day.ratingGood ?? '', ratingBad: day.ratingBad ?? '' })
    setRating(day.rating)
  }, [day])

  const save = (patch: Partial<Record<Field, string | null>> & { rating?: number | null }, what: Field | 'rating') =>
    startTransition(async () => {
      const res = await saveDiaryDayAction(day.day, patch)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setSaved(what)
      router.refresh()
    })

  const blur = (field: Field) => {
    const current = values[field].trim()
    const before = (day[field] ?? '').trim()
    if (current !== before) save({ [field]: current || null }, field)
  }

  const field = (key: Field, label: string, max: number, placeholder: string, rows: number) => (
    <label className="flex flex-col gap-1.5" htmlFor={`${id}-${key}`}>
      <span className="flex items-baseline justify-between gap-2 text-sm font-semibold text-ink">
        {label}
        {saved === key && <span className="text-xs font-normal text-quiet">Uloženo</span>}
      </span>
      <textarea
        id={`${id}-${key}`}
        rows={rows}
        maxLength={max}
        value={values[key]}
        placeholder={placeholder}
        onChange={(e) => {
          setValues((v) => ({ ...v, [key]: e.target.value }))
          if (saved === key) setSaved(null)
        }}
        onBlur={() => blur(key)}
        className={TEXTAREA}
      />
    </label>
  )

  return (
    <div className="flex flex-col gap-4">
      {showRating && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 flex w-full items-baseline justify-between gap-2 text-sm font-semibold text-ink">
            {ratingQuestion}
            {saved === 'rating' && <span className="text-xs font-normal text-quiet">Uloženo</span>}
          </legend>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={rating === n}
                title={DIARY_RATING_LABELS[n]}
                onClick={() => {
                  const next = rating === n ? null : n
                  setRating(next)
                  save({ rating: next }, 'rating')
                }}
                className={cn(
                  'flex h-11 min-w-11 items-center justify-center rounded-full border px-3 font-num text-[15px] font-semibold transition-colors duration-200 ease-zq',
                  rating === n
                    ? 'border-navy-700 bg-navy-700 text-white'
                    : 'border-navy-100 bg-surface text-quiet hover:border-navy-300',
                )}
              >
                {n}
                <span className="sr-only"> – {DIARY_RATING_LABELS[n]}</span>
              </button>
            ))}
          </div>
          {rating && <p className="text-sm text-quiet">{DIARY_RATING_LABELS[rating]}</p>}
        </fieldset>
      )}
      {showRating && (
        <div className="grid gap-4 sm:grid-cols-2">
          {field('ratingGood', 'Co se povedlo', DIARY_RATING_TEXT_MAX, 'Třeba dvě domluvené schůzky', 2)}
          {field('ratingBad', 'Co ne', DIARY_RATING_TEXT_MAX, 'Co příště udělat jinak', 2)}
        </div>
      )}
      {showNotes && field('notes', 'Poznámky a postřehy', DIARY_NOTES_MAX, 'Nápady, co vás napadlo, co si zapamatovat', 4)}
    </div>
  )
}
