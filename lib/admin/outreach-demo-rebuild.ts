import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { propagateContact } from '@/lib/admin/contact-sync'
import { safeHttpUrl } from '@/lib/security/html'
import { DEMO_REBUILD_STATUSES } from '@/lib/admin/outreach-demo-rebuild-model'

/**
 * „Postavit a poslat znovu" u firmy od AI asistenta (D-167 v Growth OS).
 *
 * Když klient v hovoru s ukázkou souhlasí, ale stavba se nepovede (typicky
 * nedal e-mail, Top-System.cz 10. 12. 2026), Kryštof doplní e-mail a klikne.
 * ZakazIQ pošle do Growth OS `POST /api/zakaziq-rebuild` (stejný klíč a server
 * jako ukázka k nabídce, R-160) a Growth OS spustí celou stavbu znovu: web,
 * nasazení, e-mail klientovi, zápis. Výsledek přijde zpátky synchronizací.
 *
 * Do Growth OS jde jen id firmy a e-mail. Firma se tu hned přepne na „Ukázka
 * se staví", ať tlačítko nesvádí k druhému kliknutí; další snímek z Growth OS
 * stav srovná (`source_updated_at` se proto nemění). E-mail se doplní i ke
 * kontaktu, když ho nemá (R-141).
 */

export type RebuildInput = { outreachId: string; email: string }

export type RebuildOutcome =
  | { ok: true; to: string }
  | {
      ok: false
      error: 'not_connected' | 'not_found' | 'has_demo' | 'not_accepted' | 'do_not_call' | 'no_consent' | 'limit' | 'dispatch_failed'
    }

/** Kód odpovědi Growth OS, `null` = nedovoláno. */
export type DispatchRebuild = (body: { external_id: string; email: string }) => Promise<number | null>

/** Adresa vstupu: stejný server jako ukázka k nabídce (`GROWTH_OS_DEMO_URL`), jiná cesta. */
export function rebuildEndpoint(): string | null {
  const raw = process.env.GROWTH_OS_DEMO_URL?.trim()
  if (!raw) return null
  const base = safeHttpUrl(raw)
  if (base === null || !base.startsWith('https://')) return null
  return new URL('/api/zakaziq-rebuild', base).toString()
}

export function rebuildConfigured(): boolean {
  return rebuildEndpoint() !== null && (process.env.GROWTH_OS_DEMO_KEY?.trim() ?? '').length >= 32
}

/** Pošle žádost do Growth OS. Přesměrování se nesleduje, z odpovědi se čte jen kód. */
export const dispatchRebuild: DispatchRebuild = async (body) => {
  const url = rebuildEndpoint()
  const key = process.env.GROWTH_OS_DEMO_KEY?.trim()
  if (!url || !key) return null
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    })
    return res.status
  } catch {
    return null
  }
}

type Row = {
  external_id: string
  company_name: string
  phone: string | null
  status: string
  demo_url: string | null
  do_not_call: boolean
}

export async function requestDemoRebuild(
  input: RebuildInput,
  dispatch: DispatchRebuild = dispatchRebuild,
  configured: () => boolean = rebuildConfigured,
): Promise<RebuildOutcome> {
  if (!configured()) return { ok: false, error: 'not_connected' }
  const rows = await adminDb<Row>`
    SELECT external_id, company_name, phone, status, demo_url, do_not_call
      FROM outreach_leads WHERE id = ${input.outreachId} LIMIT 1`
  const row = rows[0]
  if (!row) return { ok: false, error: 'not_found' }
  if (row.demo_url) return { ok: false, error: 'has_demo' }
  if (row.do_not_call) return { ok: false, error: 'do_not_call' }
  if (!(DEMO_REBUILD_STATUSES as readonly string[]).includes(row.status)) return { ok: false, error: 'not_accepted' }

  const email = input.email.trim().toLowerCase()
  const code = await dispatch({ external_id: row.external_id, email })
  if (code === null || code >= 500) return { ok: false, error: 'dispatch_failed' }
  if (code === 404) return { ok: false, error: 'no_consent' }
  if (code === 409) return { ok: false, error: 'do_not_call' }
  if (code === 429) return { ok: false, error: 'limit' }
  if (code < 200 || code >= 300) return { ok: false, error: 'dispatch_failed' }

  // Stavba běží: firma hned „Ukázka se staví" a e-mail, ať ho detail ukáže.
  await adminDb`
    UPDATE outreach_leads
       SET status = 'demo_building', email = coalesce(nullif(btrim(email), ''), ${email}), updated_at = now()
     WHERE id = ${input.outreachId}`

  // E-mail ke kontaktu, když ho nemá (vyplněný se nepřepisuje, R-141). Chyba stavbu nevrací.
  try {
    const contactId = await ensureContact({ name: row.company_name, company: row.company_name, phone: row.phone, email, source: 'outreach' })
    if (contactId) await propagateContact(contactId, { email: null, phone: null })
  } catch (err) {
    console.error('[AI asistent] E-mail ke kontaktu se nezapsal:', (err as Error).message.slice(0, 120))
  }
  return { ok: true, to: email }
}
