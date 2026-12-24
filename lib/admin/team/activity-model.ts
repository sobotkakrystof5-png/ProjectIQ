// Druhy událostí v proudu Co se děje (R-214, TM06). Bez server-only, ať je
// smí použít i filtr v prohlížeči.

export const ACTIVITY_KINDS = ['work', 'delivery', 'message', 'review', 'call'] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  work: 'Zápis práce',
  delivery: 'Odevzdaný úkol',
  message: 'Zpráva klientovi',
  review: 'Hotová práce ke schválení',
  call: 'Hovor s klientem',
}
