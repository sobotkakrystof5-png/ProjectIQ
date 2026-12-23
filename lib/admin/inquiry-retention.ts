import { adminDb } from '@/lib/admin/db'

/** Firma, pod kterou kontaktní formulář landing page ukládá dotaz do Hovorů (`app/(marketing)/actions.ts`). */
export const LANDING_INQUIRY_COMPANY = 'ZakazIQ – web'

/**
 * Retence dotazů z kontaktního formuláře landing page (R-065). Zásady ochrany
 * údajů slibují „po vyřízení nejdéle 3 roky od poslední komunikace", proto denní
 * úklid smaže řádek v Hovorech, na který 3 roky nikdo nesáhl a nemá u sebe ani
 * poznámku. Dotaz, ze kterého vznikl kontakt, zůstává: dál ho drží retence kontaktů.
 * Poznámky se smažou kaskádou, vazby z kalendáře a cold callingu se odpojí (SET NULL).
 */
export async function purgeLandingInquiries(): Promise<{ deleted: number }> {
  const [rows] = await adminDb.batch([
    {
      text: `DELETE FROM client_leads l
              WHERE l.company_name = $1
                AND l.contact_id IS NULL
                AND greatest(l.created_at, coalesce(l.updated_at, l.created_at)) < now() - interval '3 years'
                AND NOT EXISTS (
                  SELECT 1 FROM lead_notes n
                  WHERE n.lead_id = l.id AND n.created_at >= now() - interval '3 years'
                )
              RETURNING l.id`,
      params: [LANDING_INQUIRY_COMPANY],
    },
  ])
  return { deleted: rows.length }
}
