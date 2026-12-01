'use client'

import { useState, useTransition } from 'react'
import { CalendarClock, CircleCheck, Loader2, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { respondAttendanceAction } from '@/app/schuzka/[token]/actions'
import type { PublicMeeting } from '@/lib/admin/attendance'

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

  return (
    <main className="min-h-screen bg-ground px-4 py-10 sm:py-16">
      <div className="mx-auto flex max-w-lg flex-col gap-6">
        <p className="text-lg font-semibold tracking-[0.06em] text-ink">VIZEON</p>

        <section className="rounded-box border border-navy-100 bg-surface p-5 sm:p-6">
          <p className="text-sm text-quiet">Schůzka s Kryštofem Sobotkou přes Google Meet</p>
          <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[30px]">{day}</h1>
          <p className="mt-1 font-num text-lg text-ink">{time}</p>
          {!meeting.past && meeting.meetUrl && (
            <a
              href={meeting.meetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-navy-700 underline underline-offset-4"
            >
              <Video size={18} strokeWidth={1.75} aria-hidden />
              Odkaz na připojení
            </a>
          )}
        </section>

        {meeting.past ? (
          <p className="text-[15px] text-quiet">Schůzka už proběhla. Děkuji.</p>
        ) : (
          <section className="flex flex-col gap-4" aria-live="polite">
            {state === 'confirmed' && (
              <div role="status" className="flex items-start gap-3 rounded-box border border-navy-100 bg-navy-50 px-5 py-4">
                <CircleCheck size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-navy-700" aria-hidden />
                <p className="text-[15px] text-ink">Děkuji, účast máte potvrzenou. Těším se na vás.</p>
              </div>
            )}
            {state === 'reschedule' && !asking && (
              <div role="status" className="flex items-start gap-3 rounded-box border border-navy-100 bg-navy-50 px-5 py-4">
                <CalendarClock size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-navy-700" aria-hidden />
                <p className="text-[15px] text-ink">Díky, dám vám vědět s novým termínem. Ozvu se co nejdřív.</p>
              </div>
            )}

            {state !== 'confirmed' && !asking && (
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button size="lg" disabled={pending} onClick={() => send('confirmed')}>
                  {pending ? <Loader2 className="animate-spin" size={18} aria-hidden /> : <CircleCheck size={18} aria-hidden />}
                  Potvrdit účast
                </Button>
                {state !== 'reschedule' && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setAsking(true)}
                    className="inline-flex h-12 items-center justify-center rounded-full px-5 text-[15px] font-semibold text-navy-700 hover:bg-navy-50 disabled:opacity-50"
                  >
                    Potřebuji jiný termín
                  </button>
                )}
              </div>
            )}

            {state === 'confirmed' && !asking && (
              <button
                type="button"
                onClick={() => setAsking(true)}
                className="self-start text-sm font-medium text-navy-700 underline underline-offset-4 min-h-11"
              >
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
                <label htmlFor="schuzka-zprava" className="text-[15px] font-medium text-ink">
                  Kdy by se vám to hodilo? (nepovinné)
                </label>
                <textarea
                  id="schuzka-zprava"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  rows={4}
                  placeholder="Třeba: příští týden odpoledne"
                  className="w-full rounded-box border border-navy-200 bg-surface px-4 py-3 text-[15px] text-ink placeholder:text-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-700"
                />
                <p className="text-right font-num text-xs text-quiet">{note.length}/500</p>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Button type="submit" size="lg" disabled={pending}>
                    {pending && <Loader2 className="animate-spin" size={18} aria-hidden />}
                    Poslat
                  </Button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setAsking(false)}
                    className="inline-flex h-12 items-center justify-center rounded-full px-5 text-[15px] font-semibold text-ink hover:bg-navy-50"
                  >
                    Zpět
                  </button>
                </div>
              </form>
            )}

            {error && (
              <p role="alert" className="text-[15px] text-danger">
                {error}
              </p>
            )}
          </section>
        )}

        <p className="text-sm text-quiet">
          Kryštof Sobotka, VIZEON ·{' '}
          <a href="mailto:krystof@vizeon.cz" className="underline underline-offset-4">
            krystof@vizeon.cz
          </a>
        </p>
      </div>
    </main>
  )
}
