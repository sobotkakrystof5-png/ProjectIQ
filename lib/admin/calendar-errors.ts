import { unstable_rethrow } from 'next/navigation'

/**
 * Chyby kalendáře, které má vidět člověk (kolize termínu, prázdný název…).
 *
 * Server action, která chybu vyhodí, v produkci do prohlížeče nepošle text,
 * jen „Minified React error #441". Akce volané z formulářů proto chybu vrací
 * (`CalendarResult`). Vnitřní funkce dál vyhazují `CalendarUserError`, aby
 * asistent a testy fungovaly beze změny; obal `toCalendarResult` ji převede.
 */
export class CalendarUserError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CalendarUserError'
  }
}

export type CalendarResult<T> = { ok: true; data: T } | { ok: false; error: string }

const GENERIC = 'Uložit se to nepodařilo. Zkuste to prosím znovu.'

export async function toCalendarResult<T>(run: () => Promise<T>, fallback = GENERIC): Promise<CalendarResult<T>> {
  try {
    return { ok: true, data: await run() }
  } catch (err) {
    // Přesměrování na /login z `requireAuth` musí projít dál.
    unstable_rethrow(err)
    if (err instanceof CalendarUserError) return { ok: false, error: err.message }
    // Neznámá chyba: do logu celá, člověku jen obecná věta (žádné texty z DB).
    console.error('[kalendář]', err)
    return { ok: false, error: fallback }
  }
}
