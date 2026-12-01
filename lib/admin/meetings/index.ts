/**
 * Schůzky s Google Meet (R-177). Vstup pro celý admin: `@/lib/admin/meetings`.
 *
 * - `service.ts` — jediná služba: založení, převod, Zpět, přesun, zrušení
 *   a obnova, hosté, „Poslat znovu", výpis.
 * - `guests.ts` — hosté schůzky a pozvánka hostovi.
 * - `legacy.ts` — staré cesty, dokud je SC02–SC05 nepřevedou.
 * - `consultation.ts` — konzultace z klientského prostoru jako schůzka (SC04, migrace 163).
 * - `recordings.ts` — nahrávka ZakazIQ Voice u schůzky (SC03).
 * - `schema.ts` — je v databázi migrace 162?
 */
export * from './legacy'
export * from './service'
export {
  GuestError,
  loadGuests,
  resendGuestInvite,
  resolveGuests,
  sendGuestInvite,
  type GuestRef,
  type MeetingGuest,
  type ResolvedGuest,
} from './guests'
export { guestsAvailable, voiceLinkAvailable } from './schema'
export * from './recordings'
export {
  adoptConsultationEvent,
  adoptLegacyConsultations,
  consultationSqlAvailable,
  purgeConsultationSnapshots,
} from './consultation'
