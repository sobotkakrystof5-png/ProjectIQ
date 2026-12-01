/**
 * Značka účasti klienta na schůzce v kalendáři (Z7, R-174). Čistá funkce,
 * běží i v prohlížeči (`SmartCalendar`).
 *
 * „Nepotvrdil" se ukazuje jen u nadcházející schůzky, kterou klient už dostal
 * (pozvánka odešla) — dokud pozvánka čeká, klient nemá na co odpovědět.
 */

export type AttendanceState = 'pending' | 'confirmed' | 'reschedule'
export type AttendanceMark = 'confirmed' | 'reschedule' | 'unconfirmed'

export const ATTENDANCE_MARK_LABELS: Record<AttendanceMark, string> = {
  confirmed: 'Potvrdil účast',
  reschedule: 'Chce jiný termín',
  unconfirmed: 'Nepotvrdil účast',
}

export type AttendanceMarkInput = {
  attendance: string | null | undefined
  inviteStatus: string | null | undefined
  endsAt: string
}

export function attendanceMarkOf(input: AttendanceMarkInput, now: Date = new Date()): AttendanceMark | null {
  if (input.attendance === 'confirmed') return 'confirmed'
  if (input.attendance === 'reschedule') return 'reschedule'
  if (input.attendance !== 'pending') return null
  if (input.inviteStatus !== 'sent') return null
  if (new Date(input.endsAt).getTime() <= now.getTime()) return null
  return 'unconfirmed'
}

const PRAGUE = 'Europe/Prague'

/** Věta do detailu události: „Potvrdil účast 30. 11. v 14:02." */
export function attendanceNote(mark: AttendanceMark, at: string | null | undefined): string {
  if (mark === 'unconfirmed') return 'Klient zatím účast nepotvrdil.'
  const when = at
    ? new Intl.DateTimeFormat('cs-CZ', {
        timeZone: PRAGUE,
        day: 'numeric',
        month: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(at))
    : null
  const base = mark === 'confirmed' ? 'Klient potvrdil účast' : 'Klient potřebuje jiný termín'
  return when ? `${base} (${when}).` : `${base}.`
}
