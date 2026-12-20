'use server'

import { revalidatePath } from 'next/cache'
import { requireAuth } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { DEMO_ACCOUNT_EXT, DemoAdsSource, demoAllowed } from '@/lib/admin/ads/demo-source'
import { syncAdsAccount } from '@/lib/admin/ads/sync'
import {
  assignLeadToCampaign,
  removeManualAttribution,
  restoreManualAttribution,
  undoAssign,
  type AttributionResult,
  type RemoveResult,
} from '@/lib/admin/ads/attributions'

// Reklamy (R-205, RK01): ukázková data a ruční synchronizace. Aplikace v Metě nic nemění (D-R4).

export type AdsActionResult = { ok: true; message: string } | { ok: false; error: string }

const PATH = '/dashboard/reklamy'
const MISSING = 'Reklamy čekají na nastavení databáze (migrace 188).'
/** Ukázkový účet dostane čtyři měsíce historie, aby šlo zkusit i 90 dní. */
const DEMO_DAYS = 120

export async function loadDemoAdsAction(): Promise<AdsActionResult> {
  await requireAuth()
  if (!demoAllowed()) return { ok: false, error: 'Ukázková data jdou načíst jen mimo ostrý provoz.' }
  const result = await syncAdsAccount(new DemoAdsSource(), DEMO_ACCOUNT_EXT, { days: DEMO_DAYS, isDemo: true })
  if (!result.ok) return result
  revalidatePath(PATH)
  return { ok: true, message: `Načteno: ${result.campaigns} kampaně, ${result.adsets} sad a ${result.ads} reklam.` }
}

export async function deleteDemoAdsAction(): Promise<AdsActionResult> {
  await requireAuth()
  try {
    // Přiřazení k ukázkovým kampaním jdou pryč s nimi (jinak by zůstala viset bez účtu).
    const [, rows] = await adminDb.batch([
      { text: `DELETE FROM ads_attributions WHERE account_id IN (SELECT id FROM ads_accounts WHERE is_demo)`, params: [] },
      { text: `DELETE FROM ads_accounts WHERE is_demo RETURNING id`, params: [] },
    ])
    revalidatePath(PATH)
    return { ok: true, message: rows.length ? 'Ukázková data jsou smazaná.' : 'Ukázková data už tu nejsou.' }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    console.error('[reklamy] smazání ukázkových dat selhalo', err)
    return { ok: false, error: 'Ukázková data se nepodařilo smazat. Zkuste to znovu.' }
  }
}

/** Synchronizovat teď: zatím jen ukázkový účet; účty Mety přibudou s Marketing API (RK05). */
export async function syncAdsNowAction(): Promise<AdsActionResult> {
  await requireAuth()
  let accounts: { external_id: string; is_demo: boolean }[]
  try {
    accounts = await adminDb<{ external_id: string; is_demo: boolean }>`SELECT external_id, is_demo FROM ads_accounts WHERE active`
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
  const demo = accounts.filter((a) => a.is_demo)
  if (demo.length === 0) return { ok: false, error: 'Není co synchronizovat.' }
  if (!demoAllowed()) return { ok: false, error: 'Ukázková data se v ostrém provozu nesynchronizují.' }
  for (const a of demo) {
    const result = await syncAdsAccount(new DemoAdsSource(), a.external_id, { isDemo: true })
    if (!result.ok) return result
  }
  revalidatePath(PATH)
  return { ok: true, message: 'Čísla jsou aktuální.' }
}

// ─── Ruční přiřazení leadu ke kampani (RK02) ─────────────────────────────────

export async function assignLeadAction(input: unknown): Promise<AttributionResult> {
  await requireAuth()
  const r = await assignLeadToCampaign(input)
  if (r.ok) revalidatePath(PATH)
  return r
}

export async function undoAssignLeadAction(id: unknown): Promise<AttributionResult> {
  await requireAuth()
  const r = await undoAssign(id)
  if (r.ok) revalidatePath(PATH)
  return r
}

export async function removeAttributionAction(id: unknown): Promise<RemoveResult> {
  await requireAuth()
  const r = await removeManualAttribution(id)
  if (r.ok) revalidatePath(PATH)
  return r
}

export async function restoreAttributionAction(snapshot: unknown): Promise<AttributionResult> {
  await requireAuth()
  const r = await restoreManualAttribution(snapshot)
  if (r.ok) revalidatePath(PATH)
  return r
}
