import 'server-only'
import { z } from 'zod'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'

/**
 * Ruční přiřazení leadu ke kampani (R-205, plán oddíl 8, zdroj 3). Žije jen
 * v `ads_attributions`; poptávky, kontakty ani Hovory se nemění. Čas leadu
 * je čas vzniku poptávky nebo kontaktu, ne čas kliknutí, aby se lead počítal
 * do správného období. Ručně se přiřazuje jen kampaň (sadu a reklamu ví až
 * formulář Mety nebo UTM, RK06).
 */

export type AttributionResult = { ok: true; id: string } | { ok: false; error: string }

const EXT = /^[A-Za-z0-9_-]{1,64}$/

export const assignSchema = z.object({
  accountId: z.string().uuid(),
  campaignExt: z.string().regex(EXT),
  kind: z.enum(['project', 'contact']),
  targetId: z.string().uuid(),
})

export type AssignInput = z.infer<typeof assignSchema>

const MISSING = 'Reklamy čekají na nastavení databáze (migrace 188).'

export async function assignLeadToCampaign(input: unknown): Promise<AttributionResult> {
  const parsed = assignSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Vyberte kampaň a poptávku.' }
  const { accountId, campaignExt, kind, targetId } = parsed.data
  try {
    const campaign = await adminDb`SELECT 1 FROM ads_campaigns c JOIN ads_accounts a ON a.id = c.account_id
                                   WHERE a.id = ${accountId}::uuid AND a.active AND c.external_id = ${campaignExt}`
    if (campaign.length === 0) return { ok: false, error: 'Tahle kampaň v účtu není. Obnovte stránku.' }

    // Cíl: poptávka (projects) nebo kontakt; kontakt vždy jako kořen sloučených.
    const target =
      kind === 'project'
        ? await adminDb`SELECT p.id::text AS web_lead_id, coalesce(c.merged_into, c.id)::text AS contact_id, p.created_at
                        FROM projects p LEFT JOIN contacts c ON c.id = p.contact_id WHERE p.id = ${targetId}::uuid`
        : await adminDb`SELECT NULL::text AS web_lead_id, coalesce(c.merged_into, c.id)::text AS contact_id, c.created_at
                        FROM contacts c WHERE c.id = ${targetId}::uuid`
    const t = target[0]
    if (!t) return { ok: false, error: 'Poptávka už neexistuje. Obnovte stránku.' }
    const webLeadId = t.web_lead_id ? String(t.web_lead_id) : null
    const contactId = t.contact_id ? String(t.contact_id) : null

    // Už přiřazená (jinde nebo souběžně) se podruhé nepřiřadí.
    const taken = await adminDb`SELECT 1 FROM ads_attributions a
      WHERE (${webLeadId}::uuid IS NOT NULL AND a.web_lead_id = ${webLeadId}::uuid)
         OR (${contactId}::uuid IS NOT NULL AND a.contact_id IN (
              SELECT f.id FROM contacts f WHERE f.id = ${contactId}::uuid OR f.merged_into = ${contactId}::uuid))
      LIMIT 1`
    if (taken.length > 0) return { ok: false, error: 'Tahle poptávka už reklamu přiřazenou má.' }

    const rows = await adminDb`INSERT INTO ads_attributions (account_id, contact_id, web_lead_id, campaign_ext, source, captured_at)
      VALUES (${accountId}::uuid, ${contactId}::uuid, ${webLeadId}::uuid, ${campaignExt}, 'manual', ${t.created_at})
      RETURNING id::text`
    return { ok: true, id: String(rows[0].id) }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    console.error('[reklamy] ruční přiřazení selhalo', err)
    return { ok: false, error: 'Přiřazení se nepodařilo uložit. Zkuste to znovu.' }
  }
}

/** Snímek ručního přiřazení, aby šlo zrušení vrátit tlačítkem Zpět. */
export interface AttributionSnapshot {
  id: string
  accountId: string | null
  contactId: string | null
  webLeadId: string | null
  campaignExt: string | null
  capturedAt: string
}

export type RemoveResult = { ok: true; snapshot: AttributionSnapshot } | { ok: false; error: string }

/** Smaže jen ruční přiřazení (formulář Mety a UTM jsou fakta, ne volba). */
export async function removeManualAttribution(id: unknown): Promise<RemoveResult> {
  const parsed = z.string().uuid().safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Přiřazení nenalezeno.' }
  try {
    const rows = await adminDb`DELETE FROM ads_attributions WHERE id = ${parsed.data}::uuid AND source = 'manual'
      RETURNING id::text, account_id::text, contact_id::text, web_lead_id::text, campaign_ext, captured_at`
    const r = rows[0]
    if (!r) return { ok: false, error: 'Zrušit jde jen ručně přiřazený lead.' }
    return {
      ok: true,
      snapshot: {
        id: String(r.id),
        accountId: r.account_id ? String(r.account_id) : null,
        contactId: r.contact_id ? String(r.contact_id) : null,
        webLeadId: r.web_lead_id ? String(r.web_lead_id) : null,
        campaignExt: r.campaign_ext ? String(r.campaign_ext) : null,
        capturedAt: r.captured_at instanceof Date ? r.captured_at.toISOString() : String(r.captured_at),
      },
    }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    console.error('[reklamy] zrušení přiřazení selhalo', err)
    return { ok: false, error: 'Přiřazení se nepodařilo zrušit. Zkuste to znovu.' }
  }
}

const snapshotSchema = z.object({
  id: z.string().uuid(),
  accountId: z.string().uuid().nullable(),
  contactId: z.string().uuid().nullable(),
  webLeadId: z.string().uuid().nullable(),
  campaignExt: z.string().regex(EXT).nullable(),
  capturedAt: z.string().datetime({ offset: true }),
})

/** Zpět po zrušení: vrátí ruční přiřazení se stejným id. */
export async function restoreManualAttribution(snapshot: unknown): Promise<AttributionResult> {
  const parsed = snapshotSchema.safeParse(snapshot)
  if (!parsed.success || (!parsed.data.contactId && !parsed.data.webLeadId)) return { ok: false, error: 'Přiřazení nejde vrátit.' }
  const s = parsed.data
  try {
    const rows = await adminDb`INSERT INTO ads_attributions (id, account_id, contact_id, web_lead_id, campaign_ext, source, captured_at)
      SELECT ${s.id}::uuid, ${s.accountId}::uuid, c.id, ${s.webLeadId}::uuid, ${s.campaignExt}, 'manual', ${s.capturedAt}::timestamptz
      FROM (SELECT (SELECT id FROM contacts WHERE id = ${s.contactId}::uuid) AS id) c
      ON CONFLICT (id) DO NOTHING
      RETURNING id::text`
    return rows[0] ? { ok: true, id: String(rows[0].id) } : { ok: false, error: 'Přiřazení už zpátky je.' }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    console.error('[reklamy] vrácení přiřazení selhalo', err)
    return { ok: false, error: 'Přiřazení se nepodařilo vrátit. Zkuste to znovu.' }
  }
}

/** Zpět po ručním přiřazení: smaže ho. */
export async function undoAssign(id: unknown): Promise<AttributionResult> {
  const r = await removeManualAttribution(id)
  return r.ok ? { ok: true, id: r.snapshot.id } : r
}
