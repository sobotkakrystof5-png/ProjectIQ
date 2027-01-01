'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { recordGoogleReviewClick, saveSurveyScore, submitSurvey } from '@/app/portal-actions'
import { npsGroup, SURVEY_AREAS, type PublishMode, type SurveyAreaKey } from '@/lib/admin/survey-model'
import { SURVEY_QUESTION } from '@/lib/admin/survey-email'
import { Arrow, Pixel, vizeonButton } from '@/components/vizeon/brand'
import { cn } from '@/lib/utils'

/**
 * Dotazník spokojenosti na jednu minutu (R-119).
 *
 * 1. „Doporučili byste mě?" 0–10 — jediná povinná otázka. Uloží se hned po
 *    výběru (a hned po otevření, když klient klikl na číslo v e-mailu).
 * 2. Čtyři nepovinné oblasti v pěti stupních (čtverečky z loga VIZEON, R-221).
 * 3. Text podle známky: 9–10 reference a souhlas, 7–8 co by udělalo desítku,
 *    0–6 co udělat jinak.
 *
 * Všechny volby jsou nativní přepínače (`type="radio"`), takže fungují
 * šipkami na klávesnici i se čtečkou obrazovky.
 */

type Props = {
  token: string
  /** Známka z odkazu v e-mailu, nebo už uložená. */
  initialScore: number | null
  /** Klient přišel kliknutím na číslo v e-mailu — známku hned uložit. */
  saveInitialScore: boolean
  googleReviewUrl: string | null
}

type Ratings = Partial<Record<SurveyAreaKey, number>>
type SaveState = 'idle' | 'saving' | 'saved' | 'error'
type Done = 'promoter' | 'passive' | 'detractor' | 'already'

const PUBLISH_OPTIONS: { value: PublishMode; label: string }[] = [
  { value: 'named', label: 'Ano, se jménem a firmou' },
  { value: 'anonymous', label: 'Ano, ale bez jména' },
  { value: 'private', label: 'Ne, nezveřejňovat' },
]

const FIELD = cn(
  'w-full rounded-md border border-vz-field bg-surface px-3.5 py-3 text-[16px] leading-[1.5] text-ink',
  'placeholder:text-quiet focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink',
)

function StarRow({
  area,
  value,
  onChange,
  disabled,
}: {
  area: (typeof SURVEY_AREAS)[number]
  value: number | undefined
  onChange: (v: number) => void
  disabled: boolean
}) {
  return (
    <fieldset className="flex flex-col gap-1 border-t border-vz-line py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <legend className="sr-only">{area.label}</legend>
      <div aria-hidden className="min-w-0">
        <p className="text-[16px] font-semibold text-ink">{area.label}</p>
        <p className="text-[14px] text-ink">{area.hint}</p>
      </div>
      <div className="-ml-1.5 flex items-center sm:ml-0">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="group relative flex h-11 w-9 cursor-pointer items-center justify-center">
            <input
              type="radio"
              name={area.key}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              disabled={disabled}
              className="peer sr-only"
              aria-label={`${area.label}: ${n} z 5`}
            />
            <span
              className={cn(
                'h-6 w-6 border-[1.5px] transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink',
                value !== undefined && value >= n ? 'border-ink bg-vz-orange' : 'border-vz-field bg-surface group-hover:border-ink',
              )}
            />
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function ThankYou({
  done,
  googleReviewUrl,
  onGoogleReview,
  copied,
}: {
  done: Done
  googleReviewUrl: string | null
  onGoogleReview: () => void
  copied: boolean
}) {
  const content = {
    promoter: {
      title: 'Moc vám děkuji!',
      text: googleReviewUrl
        ? 'Pomohla by mi i krátká recenze na Googlu. Lidé, kteří mě ještě neznají, se podle ní rozhodují.'
        : 'Vážím si toho, že jste si na to našli chvilku.',
    },
    passive: { title: 'Děkuji za odpověď', text: 'S vašimi poznámkami budu pracovat.' },
    detractor: { title: 'Děkuji za upřímnost', text: 'Ozvu se vám, ať to můžeme spolu probrat.' },
    already: { title: 'Dotazník už je odeslaný', text: 'Děkuji za vaše odpovědi i za spolupráci.' },
  }[done]

  return (
    <div role="status" className="flex flex-col items-start gap-3">
      <h2 className="font-vizeon text-[28px] font-medium leading-tight text-ink">{content.title}</h2>
      <p className="text-[17px] leading-[1.6] text-ink">{content.text}</p>
      {done === 'promoter' && googleReviewUrl && (
        <div className="mt-3 flex flex-col items-start gap-2">
          <button
            type="button"
            onClick={onGoogleReview}
            className={vizeonButton.cta}
          >
            Napsat recenzi na Googlu
            <Arrow />
          </button>
          {copied && <p className="text-[14px] text-ink">Váš text jsem zkopíroval, na Googlu ho stačí vložit.</p>}
        </div>
      )}
    </div>
  )
}

export function SurveyForm({ token, initialScore, saveInitialScore, googleReviewUrl }: Props) {
  const [score, setScore] = useState<number | null>(initialScore)
  const [saveState, setSaveState] = useState<SaveState>(
    initialScore !== null && !saveInitialScore ? 'saved' : 'idle',
  )
  const [ratings, setRatings] = useState<Ratings>({})
  const [improve, setImprove] = useState('')
  const [reference, setReference] = useState('')
  const [publishMode, setPublishMode] = useState<PublishMode | null>(null)
  const [role, setRole] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [copied, setCopied] = useState(false)
  const [isPending, startTransition] = useTransition()
  const lastSaved = useRef<number | null>(null)
  const autoSaved = useRef(false)

  function persistScore(value: number) {
    setSaveState('saving')
    setError(null)
    lastSaved.current = value
    void saveSurveyScore(token, value).then((res) => {
      // Mezitím klient klikl na jiné číslo — výsledek staršího uložení neplatí.
      if (lastSaved.current !== value) return
      if (res.success) {
        setSaveState('saved')
      } else if (res.completed) {
        setDone('already')
      } else {
        setSaveState('error')
        setError(res.error)
      }
    })
  }

  // Klient klikl na číslo v e-mailu: známka se uloží hned, i kdyby dál nic
  // nevyplnil. Ukládá to až prohlížeč, ne otevření odkazu — robot, který
  // odkazy v e-mailech projíždí, tak známku nevyrobí.
  useEffect(() => {
    if (!saveInitialScore || initialScore === null || autoSaved.current) return
    autoSaved.current = true
    persistScore(initialScore)
    // Jen při prvním vykreslení.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function chooseScore(value: number) {
    setScore(value)
    persistScore(value)
  }

  const group = score === null ? null : npsGroup(score)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (score === null) {
      setError('Vyberte prosím číslo od 0 do 10.')
      return
    }
    setError(null)
    startTransition(async () => {
      const res = await submitSurvey(token, {
        nps: score,
        ...ratings,
        improve_text: group !== 'promoter' && improve.trim() ? improve : undefined,
        reference_text: group === 'promoter' && reference.trim() ? reference : undefined,
        publish_mode: group === 'promoter' ? (publishMode ?? 'private') : 'private',
        reviewer_role: group === 'promoter' && publishMode === 'named' && role.trim() ? role : undefined,
      })
      if (res.success) setDone(group ?? 'passive')
      else if (res.completed) setDone('already')
      else setError(res.error)
    })
  }

  function openGoogleReview() {
    if (!googleReviewUrl) return
    // Text reference se zkopíruje, ať ho klient na Googlu jen vloží.
    if (reference.trim() && navigator.clipboard) {
      navigator.clipboard.writeText(reference.trim()).then(
        () => setCopied(true),
        () => setCopied(false),
      )
    }
    void recordGoogleReviewClick(token)
    window.open(googleReviewUrl, '_blank', 'noopener,noreferrer')
  }

  if (done) {
    return <ThankYou done={done} googleReviewUrl={googleReviewUrl} onGoogleReview={openGoogleReview} copied={copied} />
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-10">
      <fieldset className="space-y-3">
        <legend className="mb-4 font-vizeon text-[24px] font-medium leading-[1.25] text-ink">{SURVEY_QUESTION}</legend>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-11">
          {Array.from({ length: 11 }, (_, n) => (
            <label key={n} className="relative">
              <input
                type="radio"
                name="nps"
                value={n}
                checked={score === n}
                onChange={() => chooseScore(n)}
                disabled={isPending}
                className="peer sr-only"
                aria-label={`${n} z 10`}
              />
              <span
                className={cn(
                  'flex h-12 cursor-pointer items-center justify-center rounded-md border text-[17px] font-semibold tabular-nums transition-colors',
                  'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink',
                  score === n
                    ? 'border-ink bg-vz-orange text-ink'
                    : 'border-vz-field bg-surface text-ink hover:border-ink',
                )}
              >
                {n}
              </span>
            </label>
          ))}
        </div>
        <div className="flex justify-between text-[14px] text-ink">
          <span>0 = určitě ne</span>
          <span>10 = určitě ano</span>
        </div>
        <p className="min-h-6 text-[14px] text-ink" aria-live="polite">
          {saveState === 'saving' && (
            <span>Ukládám známku…</span>
          )}
          {saveState === 'saved' && (
            <span className="inline-flex items-center gap-2">
              <Pixel /> Známka je uložená. Zbytek je dobrovolný.
            </span>
          )}
        </p>
      </fieldset>

      {score !== null && (
        <>
          <div>
            <p className="mb-4 font-vizeon text-[24px] font-medium leading-[1.25] text-ink">
              Jak to šlo? <span className="font-sans text-[15px] font-normal">(nepovinné)</span>
            </p>
            {SURVEY_AREAS.map((area) => (
              <StarRow
                key={area.key}
                area={area}
                value={ratings[area.key]}
                onChange={(v) => setRatings((prev) => ({ ...prev, [area.key]: v }))}
                disabled={isPending}
              />
            ))}
          </div>

          {group === 'promoter' ? (
            <div className="space-y-8">
              <div>
                <label htmlFor="survey-reference" className="mb-1 block text-[16px] font-semibold text-ink">
                  Co byste řekli někomu, kdo váhá? <span className="font-normal">(nepovinné)</span>
                </label>
                <p className="mb-2.5 text-[14px] leading-[1.5] text-ink">
                  Třeba co jste řešili předtím, co se změnilo a komu byste mě doporučili.
                </p>
                <textarea
                  id="survey-reference"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  maxLength={3000}
                  rows={4}
                  disabled={isPending}
                  className={cn(FIELD, 'resize-none')}
                />
              </div>

              <fieldset>
                <legend className="mb-2 text-[16px] font-semibold text-ink">
                  Můžu vaše hodnocení použít jako referenci na webu vizeon.cz?
                </legend>
                {PUBLISH_OPTIONS.map((option) => (
                  <label key={option.value} className={cn('mb-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-vz border px-4 text-[16px] text-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink', publishMode === option.value ? 'border-ink bg-vz-tint' : 'border-vz-field bg-surface')}>
                    <input
                      type="radio"
                      name="publish_mode"
                      value={option.value}
                      checked={publishMode === option.value}
                      onChange={() => setPublishMode(option.value)}
                      disabled={isPending}
                      className="h-[14px] w-[14px] shrink-0 appearance-none border-[1.5px] border-ink bg-surface outline-none checked:bg-vz-orange"
                    />
                    {option.label}
                  </label>
                ))}
                <p className="mt-1 text-[14px] text-ink">Když nic nevyberete, nic nezveřejním.</p>
              </fieldset>

              {publishMode === 'named' && (
                <div>
                  <label htmlFor="survey-role" className="mb-1 block text-[16px] font-semibold text-ink">
                    Firma nebo pozice <span className="font-normal">(nepovinné)</span>
                  </label>
                  <input
                    id="survey-role"
                    type="text"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    maxLength={120}
                    disabled={isPending}
                    placeholder="Např. majitelka kadeřnictví"
                    className={cn(FIELD, 'min-h-11')}
                  />
                </div>
              )}
            </div>
          ) : (
            <div>
              <label htmlFor="survey-improve" className="mb-2 block text-[16px] font-semibold text-ink">
                {group === 'passive' ? 'Co by z toho udělalo desítku?' : 'Co jsem měl udělat jinak?'}{' '}
                <span className="font-normal">(nepovinné)</span>
              </label>
              <textarea
                id="survey-improve"
                value={improve}
                onChange={(e) => setImprove(e.target.value)}
                maxLength={2000}
                rows={4}
                disabled={isPending}
                className={cn(FIELD, 'resize-none')}
              />
              {group === 'detractor' && (
                <p className="mt-2 text-[14px] text-ink">Ozvu se vám, ať to můžeme dát do pořádku.</p>
              )}
            </div>
          )}
        </>
      )}

      {error && (
        <p role="alert" className="flex gap-3 text-[16px] font-medium text-ink">
          <Pixel className="mt-2 bg-danger" />
          {error}
        </p>
      )}

      {score !== null && (
        <button
          type="submit"
          disabled={isPending}
          className={cn(vizeonButton.cta, 'w-full sm:w-auto sm:min-w-44')}
        >
          {isPending ? 'Odesílám…' : 'Odeslat'}
        </button>
      )}
    </form>
  )
}
