'use server'

import { revalidatePath } from 'next/cache'
import { requireAuth } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { DEMO_ACCOUNT_EXT, DemoAdsSource, demoAllowed } from '@/lib/admin/ads/demo-source'
import { syncAdsAccount } from '@/lib/admin/ads/sync'
import { syncMetaAccounts } from '@/lib/admin/ads/meta-sync'
import { connectMetaAccount, setAdsAccountActive, setAdsAccountOwner, type AdsAccountResult } from '@/lib/admin/ads/accounts'
import { setAdsAccountClient, saveClientReportNote, publishClientReport, unpublishClientReport, type ClientAccountResult, type ClientReportResult } from '@/lib/admin/ads/client-reports'
import { setCapiEnabled, type CapiToggleResult } from '@/lib/admin/ads/capi'
import { demoJournalQuery } from '@/lib/admin/ads/journal-store'
import { refreshAdsAlerts } from '@/lib/admin/ads/alerts-store'
import {
  assignLeadToCampaign,
  removeManualAttribution,
  restoreManualAttribution,
  undoAssign,
  type AttributionResult,
  type RemoveResult,
} from '@/lib/admin/ads/attributions'
import {
  addManualChange,
  confirmOutcome,
  createLearning,
  saveAdsSettings,
  setAlertDismissed,
  undoOutcome,
  updateChangeNotes,
  updateLearning,
  type ManageResult,
} from '@/lib/admin/ads/manage'

// Reklamy (R-205): ukázková data, synchronizace a účty Mety (RK05). Aplikace v Metě nic nemění (D-R4).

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
  // Ukázkový deník (RK03), ať je vidět vyhodnocení po týdnu; selhání ukázku nezastaví.
  await adminDb
    .batch([demoJournalQuery(result.accountId, new Date())])
    .then(() => refreshAdsAlerts(result.accountId))
    .catch((err) => console.error('[reklamy] ukázkový deník se nepodařilo založit', err))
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

/** Synchronizovat teď: účty Mety (RK05) a mimo produkci i ukázkový účet. */
export async function syncAdsNowAction(): Promise<AdsActionResult> {
  await requireAuth()
  let accounts: { external_id: string; is_demo: boolean }[]
  try {
    accounts = await adminDb<{ external_id: string; is_demo: boolean }>`SELECT external_id, is_demo FROM ads_accounts WHERE active`
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
  const demo = demoAllowed() ? accounts.filter((a) => a.is_demo) : []
  const real = accounts.some((a) => !a.is_demo)
  if (demo.length === 0 && !real) return { ok: false, error: 'Není co synchronizovat.' }
  for (const a of demo) {
    const result = await syncAdsAccount(new DemoAdsSource(), a.external_id, { isDemo: true })
    if (!result.ok) return result
  }
  if (real) {
    const summary = await syncMetaAccounts({ force: true })
    revalidatePath(PATH)
    if (summary.skipped === 'not_configured') return { ok: false, error: 'Připojení k Metě není nastavené (chybí token na serveru).' }
    if (summary.skipped === 'busy') return { ok: true, message: 'Synchronizace právě proběhla. Čísla jsou aktuální.' }
    if (summary.authError) return { ok: false, error: 'Přístup k Metě neplatí nebo vypršel. Je potřeba nový token (Reklamy › Nastavení).' }
    if (summary.failed > 0) return { ok: false, error: 'Některý účet se nepodařilo načíst. Zkuste to za chvíli znovu.' }
  }
  revalidatePath(PATH)
  return { ok: true, message: 'Čísla jsou aktuální.' }
}

// ─── Účty Mety (RK05) ────────────────────────────────────────────────────────

export async function connectAdsAccountAction(input: unknown): Promise<AdsAccountResult> {
  await requireAuth()
  const r = await connectMetaAccount(input)
  revalidatePath(PATH)
  return r
}

export async function disconnectAdsAccountAction(id: unknown): Promise<AdsAccountResult> {
  await requireAuth()
  const r = await setAdsAccountActive(id, false)
  if (r.ok) revalidatePath(PATH)
  return r
}

export async function reconnectAdsAccountAction(id: unknown): Promise<AdsAccountResult> {
  await requireAuth()
  const r = await setAdsAccountActive(id, true)
  if (r.ok) revalidatePath(PATH)
  return r
}

export async function setAdsAccountOwnerAction(input: unknown): Promise<AdsAccountResult> {
  await requireAuth()
  const r = await setAdsAccountOwner(input)
  if (r.ok) revalidatePath(PATH)
  return r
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

// ─── Deník, poznatky, upozornění a nastavení (RK03) ──────────────────────────

async function run<T extends object>(fn: () => Promise<ManageResult<T>>): Promise<ManageResult<T>> {
  await requireAuth()
  const r = await fn()
  if (r.ok) {
    revalidatePath(PATH)
    revalidatePath('/dashboard')
  }
  return r
}

export const addManualChangeAction = async (input: unknown) => run(() => addManualChange(input))
export const updateChangeNotesAction = async (input: unknown) => run(() => updateChangeNotes(input))
export const confirmOutcomeAction = async (input: unknown) => run(() => confirmOutcome(input))
export const undoOutcomeAction = async (id: unknown) => run(() => undoOutcome(id))
export const createLearningAction = async (input: unknown) => run(() => createLearning(input))
export const updateLearningAction = async (input: unknown) => run(() => updateLearning(input))
export const dismissAlertAction = async (id: unknown) => run(() => setAlertDismissed(id, true))
export const restoreAlertAction = async (id: unknown) => run(() => setAlertDismissed(id, false))
export const saveAdsSettingsAction = async (input: unknown) => run(() => saveAdsSettings(input))

// ─── Klienti a Conversions API (RK07) ────────────────────────────────────────

/** Účet klienta k zakázce (nebo bez zakázky). */
export async function setAdsAccountClientAction(input: unknown): Promise<ClientAccountResult> {
  await requireAuth()
  const r = await setAdsAccountClient(input)
  if (r.ok) revalidatePath(PATH)
  return r
}

export async function saveClientReportNoteAction(input: unknown): Promise<ClientReportResult> {
  await requireAuth()
  const r = await saveClientReportNote(input)
  if (r.ok) revalidatePath(PATH)
  return r
}

/** Zveřejní zprávu v klientském prostoru; Zpět = `unpublishClientReportAction`. */
export async function publishClientReportAction(input: unknown): Promise<ClientReportResult> {
  await requireAuth()
  const r = await publishClientReport(input)
  if (r.ok) {
    revalidatePath(PATH)
    revalidatePath('/dashboard')
  }
  return r
}

export async function unpublishClientReportAction(id: unknown): Promise<ClientReportResult> {
  await requireAuth()
  const r = await unpublishClientReport(id)
  if (r.ok) {
    revalidatePath(PATH)
    revalidatePath('/dashboard')
  }
  return r
}

export async function setCapiEnabledAction(input: unknown): Promise<CapiToggleResult> {
  await requireAuth()
  const r = await setCapiEnabled(input)
  if (r.ok) revalidatePath(PATH)
  return r
}
