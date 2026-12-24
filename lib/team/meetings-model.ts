import { z } from 'zod'
import { isIsoDate } from '@/lib/ws/time'

/**
 * Schůzka s klientem z Google účtu člověka z týmu (R-214, TM08). Bez serveru:
 * sdílí formulář i akce. Den a čas jsou pražské.
 */

export type TeamMeeting = {
  id: string
  projectId: string | null
  projectName: string | null
  title: string
  note: string | null
  guest: string | null
  startsAt: string
  endsAt: string
  meetUrl: string | null
}

const time = z.string().trim().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Čas napište třeba 14:30.')

export const MEETING_LENGTHS = [15, 30, 45, 60, 90, 120] as const

export const meetingSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid({ message: 'Vyberte zakázku.' }),
  title: z.string().trim().min(2, 'Napište, o čem schůzka bude.').max(120, 'Název je moc dlouhý.'),
  day: z.string().refine(isIsoDate, 'Vyberte den.'),
  time,
  minutes: z.coerce.number().int().min(15, 'Schůzka trvá aspoň 15 minut.').max(720, 'Nejvýš 12 hodin.'),
  note: z
    .string()
    .trim()
    .max(1000, 'Poznámka je moc dlouhá.')
    .transform((v) => (v === '' ? null : v)),
  guest: z
    .string()
    .trim()
    .max(254)
    .transform((v) => (v === '' ? null : v.toLowerCase()))
    .refine((v) => v === null || /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(v), 'E-mail klienta nevypadá správně.'),
})
export type MeetingInput = z.infer<typeof meetingSchema>

export const moveMeetingSchema = z.object({
  id: z.string().uuid(),
  day: z.string().refine(isIsoDate, 'Vyberte den.'),
  time,
  minutes: z.coerce.number().int().min(15).max(720),
})

export function meetingDbErrorText(code: string | undefined, message: string | undefined): string {
  if (code === 'P0002') return 'Tuhle zakázku už nemáte na starost, nebo schůzka nebyla nalezena.'
  if (code === 'P0409' && message === 'no_google') return 'Nejdřív si v Profilu propojte Google účet.'
  if (code === '23P01') return 'V tom čase už máte jinou schůzku.'
  if (code === 'P0429') return 'Zakládáte hodně schůzek za sebou. Zkuste to prosím za chvíli.'
  if (code === 'P0001') return 'Zkontrolujte prosím den, čas a délku.'
  if (code === '42501') return 'Přihlaste se prosím znovu.'
  return 'Něco se nepovedlo. Zkuste to prosím znovu.'
}
