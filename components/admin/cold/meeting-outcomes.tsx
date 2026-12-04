import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { coldMeetingsToConfirmQuery, mapColdMeetingsToConfirm } from '@/lib/admin/cold/handoff'
import { MeetingOutcomeCard } from '@/components/admin/cold/meeting-outcome-card'

/** Karta Proběhla? nad volacím režimem (CC03). Bez schůzek po termínu se nevykreslí. */
export async function ColdMeetingOutcomes({ nowIso }: { nowIso: string }) {
  let rows
  try {
    ;[rows] = await adminDb.batch([coldMeetingsToConfirmQuery(new Date(nowIso))])
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
  const items = mapColdMeetingsToConfirm(rows)
  return items.length > 0 ? <MeetingOutcomeCard items={items} nowIso={nowIso} /> : null
}
