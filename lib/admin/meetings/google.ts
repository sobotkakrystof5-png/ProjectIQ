import 'server-only'
import { deleteGoogleEvent, moveGoogleEvent } from '@/lib/admin/google/calendar'

/**
 * Google Kalendář pro místa mimo službu schůzek (R-177, SC05). Meet zakládá,
 * převádí, posouvá a ruší jen `service.ts`; tady je jen to, co musí sáhnout
 * do Googlu jinde a nic nezakládá:
 *
 * - smazání v Googlu po odkladu na „Zpět" (fronta `admin_deferred`),
 * - výmaz kontaktu na žádost (GDPR),
 * - přesun a zrušení konzultace, kterou klient změnil ve svém prostoru,
 *   a která ještě nemá hosty (rezervace z doby před SC04).
 *
 * Hlídací test `admin-schuzky-guard` pouští `createMeetEvent`,
 * `moveGoogleEvent` a `deleteGoogleEvent` jen ze složky schůzek a z Googlu.
 */

/** Smaže událost v Google Kalendáři. Chybu vyhodí, ať ji fronta zkusí znovu. */
export function deleteMeetingInGoogle(googleEventId: string): Promise<void> {
  return deleteGoogleEvent(googleEventId)
}

/** Posune událost v Google Kalendáři. Chybu vyhodí, volající ji jen zapíše. */
export function moveMeetingInGoogle(googleEventId: string, input: { startsAt: string; endsAt: string }): Promise<void> {
  return moveGoogleEvent(googleEventId, input)
}
