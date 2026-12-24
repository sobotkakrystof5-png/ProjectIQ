import { z } from 'zod'
import { CONSULTATION_SLOT_MINUTES } from '@/lib/consultations/rules'
import { isIsoDate } from '@/lib/ws/time'

/**
 * Volno pro klienty člověka z týmu (R-214, TM08b, D-T14). Bez serveru: sdílí
 * formulář i akce. Den a časy jsou pražské; stejná pravidla drží databáze
 * (team.add_availability, migrace 206).
 */

export type TeamAvailability = {
  /** Id volna — u opakovaného stejné pro všechny výskyty. */
  id: string
  day: string
  startsAt: string
  endsAt: string
  slotMinutes: number
  repeatWeekly: boolean
  repeatUntil: string | null
}

const time = z.string().trim().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Čas napište třeba 9:00.')
const minutesOf = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export const availabilitySchema = z
  .object({
    day: z.string().refine(isIsoDate, 'Vyberte den.'),
    from: time,
    to: time,
    slotMinutes: z.coerce
      .number()
      .int()
      .refine((n) => (CONSULTATION_SLOT_MINUTES as readonly number[]).includes(n), 'Vyberte délku konzultace.'),
    repeat: z.boolean(),
    until: z
      .string()
      .nullable()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || isIsoDate(v), 'Vyberte poslední den.'),
  })
  .superRefine((v, ctx) => {
    const length = minutesOf(v.to) - minutesOf(v.from)
    if (length <= 0) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Konec musí být po začátku.' })
    else if (length < v.slotMinutes) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Do volna se nevejde ani jedna konzultace.' })
    if (v.until && (!v.repeat || v.until < v.day)) ctx.addIssue({ code: 'custom', path: ['until'], message: 'Poslední den musí být po prvním.' })
  })
export type AvailabilityInput = z.infer<typeof availabilitySchema>

export const removeAvailabilitySchema = z.object({
  id: z.string().uuid(),
  /** Jen tento den opakovaného volna; null = celé volno. */
  day: z.string().refine(isIsoDate).nullable(),
})

/** Snímek pro Zpět ze smazání; databáze ho znovu ověří (jen vlastní a do hodiny). */
export const availabilitySnapshotSchema = z.record(z.string(), z.unknown())

export function availabilityDbErrorText(code: string | undefined): string {
  if (code === 'P0001') return 'Zkontrolujte prosím den, čas a délku konzultace.'
  if (code === 'P0002') return 'Tohle volno jsme nenašli.'
  if (code === 'P0429') return 'Volna máte zapsaného hodně. Smažte prosím to staré.'
  if (code === '42501') return 'Přihlaste se prosím znovu.'
  return 'Něco se nepovedlo. Zkuste to prosím znovu.'
}

/** Výskyty po pražských dnech, v pořadí, jak přišly. */
export function groupByDay(items: TeamAvailability[]): { day: string; items: TeamAvailability[] }[] {
  const days: { day: string; items: TeamAvailability[] }[] = []
  for (const item of items) {
    const last = days[days.length - 1]
    if (last?.day === item.day) last.items.push(item)
    else days.push({ day: item.day, items: [item] })
  }
  return days
}
