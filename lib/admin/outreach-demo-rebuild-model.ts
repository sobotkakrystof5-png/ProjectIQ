/**
 * Kdy u firmy od AI asistenta nabídnout „Postavit a poslat znovu" (D-167 v Growth OS).
 * Čistá funkce: platí v detailu firmy i v testech.
 */

/** Stavy, kdy klient řekl ano a ukázka ještě nevznikla. */
export const DEMO_REBUILD_STATUSES = ['accepted', 'meeting_booked', 'demo_building'] as const

/**
 * Stavba v Growth OS trvá obvykle 5 až 10 minut, nejdéle 60 (limit workflow).
 * Co do té doby nemá ukázku, se nepovedlo.
 */
export const DEMO_STUCK_MINUTES = 75

export type DemoRebuildNeed = 'no_email' | 'stuck' | null

export function demoRebuildNeed(
  lead: { status: string; demoUrl: string | null; email: string | null; doNotCall: boolean; changedAt: string | null },
  now: Date,
): DemoRebuildNeed {
  if (lead.demoUrl || lead.doNotCall) return null
  if (!(DEMO_REBUILD_STATUSES as readonly string[]).includes(lead.status)) return null
  // Bez e-mailu stavba v Growth OS hned skončí: tlačítko patří tam hned.
  if (!lead.email?.trim()) return 'no_email'
  const changed = lead.changedAt ? new Date(lead.changedAt).getTime() : 0
  return now.getTime() - changed > DEMO_STUCK_MINUTES * 60_000 ? 'stuck' : null
}
