import { addIsoDays, pragueDayOf } from '@/lib/prague-time'
import { startOfWeekIso } from '@/lib/admin/calendar-window'

/**
 * Schůzky › Nadcházející (R-177, SC03): Dnes, Tento týden (do neděle), Později
 * podle pražského dne. Čistá funkce, testuje se bez databáze.
 */
export function groupUpcoming<T extends { startsAt: string }>(
  meetings: T[],
  today: string,
): { label: 'Dnes' | 'Tento týden' | 'Později'; meetings: T[] }[] {
  const weekEnd = addIsoDays(startOfWeekIso(today), 6)
  const groups: { label: 'Dnes' | 'Tento týden' | 'Později'; meetings: T[] }[] = [
    { label: 'Dnes', meetings: [] },
    { label: 'Tento týden', meetings: [] },
    { label: 'Později', meetings: [] },
  ]
  for (const m of meetings) {
    const day = pragueDayOf(m.startsAt)
    groups[day <= today ? 0 : day <= weekEnd ? 1 : 2].meetings.push(m)
  }
  return groups
}
