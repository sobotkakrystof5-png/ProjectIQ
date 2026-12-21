import 'server-only'
import { randomUUID } from 'node:crypto'
import { adminDb, type AdminQuery } from '@/lib/admin/db'
import { isoToPragueDateAndTime } from '@/lib/prague-time'
import { cancelMeeting, restoreMeeting, type CancelledMeeting } from './service'

/**
 * „Zavolat později" ze schůzky: místo schůzky telefonát. Schůzka se zruší
 * stejně jako „Zrušit schůzku" (Google až po „Zpět", zpráva hostům jen na
 * přání) a kontakt v Hovorech dostane příští akci „Zavolat" na zvolený den
 * a čas. Kalendář kontakt z Hovorů s datem a časem kreslí jako telefonát
 * („Telefonát a akce z Hovorů"), takže je vidět, komu kdy volat.
 *
 * Schůzka bez kontaktu v Hovorech (starší, založená v kalendáři) dostane nový
 * kontakt z prvního hosta; „Zpět" ho zase smaže.
 */

export const CALL_LATER_ACTION = 'Zavolat'

/** Stav kontaktu, který kalendář ani Hovory neukazují: pro hovor se vrátí do práce. */
const HIDDEN_STATUSES = ['lost', 'waiting']

export type CallLaterResult = {
  /** Zrušená schůzka pro „Zpět" (`undoCallLater`). */
  cancelled: CancelledMeeting
  /** Kontakt v Hovorech vznikl teprve teď; „Zpět" ho smaže. */
  createdLeadId: string | null
  leadId: string
  startsAt: string
}

function firstGuest(c: CancelledMeeting) {
  return c.guests.find((g) => !g.removed_at && (g.phone || g.email || g.name)) ?? null
}

/** Název schůzky bez předpony „Schůzka:", ať v Hovorech stojí jméno firmy nebo člověka. */
function companyFromTitle(title: string): string {
  return title.replace(/^schůzka\s*[:·-]?\s*/i, '').trim() || title
}

export async function callLaterInstead(
  eventId: string,
  startsAt: string,
  options: { notify?: boolean } = {},
): Promise<CallLaterResult | null> {
  const cancelled = await cancelMeeting(eventId, { notify: options.notify === true })
  if (!cancelled) return null
  const { date, time } = isoToPragueDateAndTime(startsAt)

  const leadId = cancelled.lead?.id ?? randomUUID()
  const createdLeadId = cancelled.lead?.id ? null : leadId
  const query: AdminQuery = cancelled.lead?.id
    ? {
        text: `UPDATE client_leads
                  SET next_action = $2, next_action_type = 'call',
                      next_action_date = $3::date, next_action_time = $4::time,
                      lead_status = CASE WHEN lead_status = ANY($5::text[]) THEN 'warm' ELSE lead_status END,
                      reminder_day_before_sent = false, reminder_2h_before_sent = false, updated_at = now()
                WHERE id::text = $1::text`,
        params: [leadId, CALL_LATER_ACTION, date, time, HIDDEN_STATUSES],
      }
    : (() => {
        const g = firstGuest(cancelled)
        const contactId = g?.contact_id ?? cancelled.meeting?.contact_id ?? null
        return {
          text: `INSERT INTO client_leads (id, company_name, contact_name, phone, email, lead_status, next_action,
                                           next_action_type, next_action_date, next_action_time, contact_id)
                 VALUES ($1, $2, $3, $4, $5, 'warm', $6, 'call', $7::date, $8::time,
                         (SELECT id FROM contacts WHERE id::text = $9::text))`,
          params: [
            leadId,
            companyFromTitle(cancelled.title).slice(0, 200),
            g?.name ?? null,
            g?.phone ?? cancelled.meeting?.meeting_phone ?? null,
            g?.email ?? cancelled.meeting?.invite_to ?? null,
            CALL_LATER_ACTION,
            date,
            time,
            contactId,
          ],
        }
      })()

  try {
    await adminDb.batch([query])
  } catch (err) {
    // Hovor se nezapsal: schůzku vrátit, ať nezmizí obojí.
    await restoreMeeting(cancelled)
    throw err
  }
  return { cancelled, createdLeadId, leadId, startsAt }
}

/**
 * „Zpět": nově založený kontakt pryč, schůzka zpátky se stejným id, hosty
 * a Meetem; kontakt v Hovorech dostane stav, který měl před schůzkou zrušenou.
 */
export async function undoCallLater(cancelled: CancelledMeeting, createdLeadId: string | null): Promise<void> {
  const queries: AdminQuery[] = []
  if (createdLeadId) {
    queries.push({
      text: `DELETE FROM client_leads WHERE id::text = $1::text AND calendar_event_id IS NULL`,
      params: [createdLeadId],
    })
  } else if (cancelled.lead?.id && cancelled.lead.lead_status) {
    queries.push({
      text: `UPDATE client_leads SET lead_status = $2 WHERE id::text = $1::text`,
      params: [cancelled.lead.id, cancelled.lead.lead_status],
    })
  }
  if (queries.length > 0) await adminDb.batch(queries)
  await restoreMeeting(cancelled)
}
