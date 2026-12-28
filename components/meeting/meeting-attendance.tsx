'use client'

import { useState, useTransition } from 'react'
import { Pixel, VizeonPage, vizeonButton } from '@/components/vizeon/brand'
import { respondAttendanceAction } from '@/app/schuzka/[token]/actions'
import type { PublicMeeting } from '@/lib/admin/attendance'
import { cn } from '@/lib/utils'

/**
 * Stránka schůzky pro klienta (Z7, R-174): termín, odkaz na Google Meet
 * a jedna ze dvou odpovědí. Hlavní akce je „Potvrdit účast"; „Potřebuji jiný
 * termín" otevře krátké pole na zprávu. Všechen text jen jako text.
 */

const PRAGUE = 'Europe/Prague'

function when(startsAt: string, endsAt: string): { day: string; time: string } {
  const s = new Date(startsAt)
  const e = new Date(endsAt)
  const day = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, weekday: 'long', day: 'numeric', month: 'long' }).format(s)
  const t = (d: Date) => new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, hour: 'numeric', minute: '2-digit' }).format(d)
  return { day: day.charAt(0).toUpperCase() + day.slice(1), time: `${t(s)}–${t(e)}` }
}

const ERRORS: Record<string, string> = {
  not_found: 'Tenhle odkaz už neplatí. Schůzka se nejspíš přesunula, nový odkaz najdete v posledním e-mailu.',
  past: 'Schůzka už proběhla.',
  limited: 'Moc pokusů za sebou. Zkuste to prosím za pár minut.',
  invalid: 'Zpráva je moc dlouhá. Zkraťte ji prosím na 500 znaků.',
  failed: 'Odpověď se nepodařilo uložit. Zkuste to prosím znovu.',
}

export function MeetingAttendance({ token, meeting }: { token: string; meeting: PublicMeeting }) {
  const [state, setState] = useState(meeting.attendance)
  const [note, setNote] = useState(meeting.note ?? '')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const { day, time } = when(meeting.startsAt, meeting.endsAt)

  const send = (choice: 'confirmed' | 'reschedule') => {
    setError(null)
    start(async () => {
      const res = await respondAttendanceAction(token, { choice, note: choice === 'reschedule' ? note : '' })
      if (res.ok) {
        setState(res.state)
        setAsking(false)
      } else {
        setError(ERRORS[res.error] ?? ERRORS.failed)
      }
    })
  }

  const status =
    state === 'confirmed'
      ? 'Děkuji, účast máte potvrzenou. Těším se na vás.'
      : state === 'reschedule' && !asking
        ? 'Díky, dám vám vědět s novým termínem. Ozvu se co nejdřív.'
        : null

  return (
    <VizeonPage>
      <p className="text-[16px] font-semibold">Schůzka s Kryštofem Sobotkou přes Google Meet</p>
      <h1 className="mt-2 font-vizeon text-[40px] font-medium leading-[1.05] tracking-[-0.01em] text-balance sm:text-[56px]">{day}</h1>
      <p className="mt-3 font-vizeon text-[28px] font-medium leading-tight tabular-nums">{time}</p>

      {meeting.past ? (
        <p className="mt-8 text-[18px] leading-[1.6]">Schůzka už proběhla. Děkuji.</p>
      ) : (
        <>
          <section className="mt-9 flex flex-col gap-5" aria-live="polite">
            {status && (
              <p role="status" className="flex gap-3.5 rounded-vz border border-vz-line bg-surface px-5 py-4 text-[17px] leading-[1.5]">
                <Pixel className="mt-[9px]" />
                {status}
              </p>
            )}

            {state !== 'confirmed' && !asking && (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
                <button type="button" className={vizeonButton.cta} disabled={pending} onClick={() => send('confirmed')}>
                  {pending ? 'Ukládám…' : 'Potvrdit účast'}
                </button>
                {state !== 'reschedule' && (
                  <button type="button" disabled={pending} onClick={() => setAsking(true)} className={cn(vizeonButton.link, 'self-center')}>
                    Potřebuji jiný termín
                  </button>
                )}
              </div>
            )}

            {state === 'confirmed' && !asking && (
              <button type="button" onClick={() => setAsking(true)} className={cn(vizeonButton.link, 'self-start')}>
                Nehodí se mi to, potřebuji jiný termín
              </button>
            )}

            {asking && (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  send('reschedule')
                }}
              >
                <label htmlFor="schuzka-zprava" className="text-[17px] font-semibold">
                  Kdy by se vám to hodilo? <span className="font-normal">(nepovinné)</span>
                </label>
                <textarea
                  id="schuzka-zprava"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  rows={4}
                  placeholder="Třeba: příští týden odpoledne"
                  className="w-full rounded-md border border-vz-field bg-surface px-3.5 py-3 text-[16px] leading-[1.5] placeholder:text-quiet focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
                />
                <p className="text-right text-[13px] tabular-nums">{note.length}/500</p>
                <div className="flex items-center gap-6">
                  <button type="submit" className={vizeonButton.cta} disabled={pending}>
                    {pending ? 'Odesílám…' : 'Poslat'}
                  </button>
                  <button type="button" disabled={pending} onClick={() => setAsking(false)} className={vizeonButton.link}>
                    Zpět
                  </button>
                </div>
              </form>
            )}

            {error && (
              <p role="alert" className="flex gap-3 text-[16px] leading-[1.5]">
                <Pixel className="mt-2 bg-danger" />
                {error}
              </p>
            )}
          </section>

          {meeting.meetUrl && (
            <p className="mt-9 flex flex-wrap items-center gap-x-4 border-t border-vz-line pt-4 text-[17px]">
              Ve správný čas stačí kliknout:
              <a href={meeting.meetUrl} target="_blank" rel="noopener noreferrer" className={cn(vizeonButton.link, 'text-[17px]')}>
                Připojit se ke schůzce
              </a>
            </p>
          )}
        </>
      )}
    </VizeonPage>
  )
}
