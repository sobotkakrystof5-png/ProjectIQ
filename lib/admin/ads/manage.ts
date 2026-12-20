import 'server-only'
import { z } from 'zod'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { addDays, pragueToday } from '@/lib/ws/time'
import { REVIEW_AFTER_DAYS } from './journal'
import { OUTCOMES } from './review'
import { adsSettingsSchema, type AdsSettings } from './settings'

/**
 * Úpravy deníku, poznatků, upozornění a nastavení Reklam (R-205, RK03).
 * Každá funkce ověří vstup Zodem a vrátí výsledek, nikdy nevyhodí chybu do UI.
 * Co jde vrátit, vrací i to, co bylo předtím (pro „Zpět").
 */

export type ManageResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string }

const MISSING = 'Reklamy čekají na nastavení databáze (migrace 188).'
const EXT = /^[A-Za-z0-9_-]{1,64}$/
const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => v.trim())
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null)

async function guard<T extends object>(what: string, fn: () => Promise<ManageResult<T>>): Promise<ManageResult<T>> {
  try {
    return await fn()
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    console.error(`[reklamy] ${what} selhalo`, err)
    return { ok: false, error: 'Nepodařilo se to uložit. Zkuste to znovu.' }
  }
}

// ─── Deník ──────────────────────────────────────────────────────────────────

export const manualChangeSchema = z
  .object({
    accountId: z.string().uuid(),
    level: z.enum(['account', 'campaign', 'adset', 'ad']),
    externalId: z.string().regex(EXT).nullable().optional(),
    kind: z.enum(['status', 'budget', 'bid', 'optimization', 'targeting', 'creative', 'other']),
    description: z.string().trim().min(1).max(300),
    why: text(1000),
    expected: text(1000),
  })
  .refine((v) => (v.level === 'account') === !v.externalId, { message: 'Položka nesedí na úroveň.' })

/** Ruční záznam: změna, kterou synchronizace nepozná (třeba nová cena na webu). */
export async function addManualChange(input: unknown, now: Date = new Date()): Promise<ManageResult<{ id: string }>> {
  const parsed = manualChangeSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Napište, co se změnilo.' }
  const v = parsed.data
  return guard<{ id: string }>('ruční záznam do deníku', async () => {
    if (v.level !== 'account') {
      const table = v.level === 'campaign' ? 'ads_campaigns' : v.level === 'adset' ? 'ads_adsets' : 'ads_ads'
      const found = await adminDb.batch([
        { text: `SELECT 1 FROM ${table} WHERE account_id = $1::uuid AND external_id = $2`, params: [v.accountId, v.externalId] },
      ])
      if (found[0].length === 0) return { ok: false, error: 'Tahle položka v účtu není. Obnovte stránku.' }
    }
    const due = addDays(pragueToday(now), REVIEW_AFTER_DAYS)
    const rows = await adminDb`
      INSERT INTO ads_changes (account_id, level, external_id, kind, after, source, why, expected, detected_at, review_due)
      SELECT a.id, ${v.level}, ${v.level === 'account' ? null : v.externalId}, ${v.kind},
             jsonb_build_object('popis', ${v.description}::text), 'manual', ${v.why}, ${v.expected}, ${now.toISOString()}::timestamptz, ${due}::date
      FROM ads_accounts a WHERE a.id = ${v.accountId}::uuid AND a.active
      RETURNING id::text`
    if (rows.length === 0) return { ok: false, error: 'Účet už není připojený. Obnovte stránku.' }
    return { ok: true, id: String(rows[0].id) }
  })
}

export const changeNotesSchema = z.object({ id: z.string().uuid(), why: text(1000), expected: text(1000) })

/** Proč a Co čekám u záznamu. */
export async function updateChangeNotes(input: unknown): Promise<ManageResult> {
  const parsed = changeNotesSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Text je moc dlouhý (nejvýš 1000 znaků).' }
  const v = parsed.data
  return guard('poznámka k záznamu', async () => {
    const rows = await adminDb`UPDATE ads_changes SET why = ${v.why}, expected = ${v.expected} WHERE id = ${v.id}::uuid RETURNING 1`
    return rows.length ? { ok: true } : { ok: false, error: 'Záznam už neexistuje. Obnovte stránku.' }
  })
}

export const outcomeSchema = z.object({
  id: z.string().uuid(),
  outcome: z.enum(OUTCOMES as [string, ...string[]]),
  note: text(1000),
})

/** Potvrdit výsledek změny (návrh spočítá deník, člověk ho potvrdí nebo opraví). */
export async function confirmOutcome(input: unknown): Promise<ManageResult> {
  const parsed = outcomeSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Vyberte, jak změna dopadla.' }
  const v = parsed.data
  return guard('potvrzení výsledku', async () => {
    const rows = await adminDb`UPDATE ads_changes SET outcome = ${v.outcome}, outcome_note = ${v.note}, reviewed_at = now()
                               WHERE id = ${v.id}::uuid RETURNING 1`
    return rows.length ? { ok: true } : { ok: false, error: 'Záznam už neexistuje. Obnovte stránku.' }
  })
}

/** Zpět u potvrzení: záznam zase čeká na vyhodnocení. */
export async function undoOutcome(id: unknown): Promise<ManageResult> {
  const parsed = z.string().uuid().safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Záznam nejde najít.' }
  return guard('vrácení výsledku', async () => {
    await adminDb`UPDATE ads_changes SET outcome = NULL, outcome_note = NULL, reviewed_at = NULL WHERE id = ${parsed.data}::uuid`
    return { ok: true }
  })
}

// ─── Poznatky ───────────────────────────────────────────────────────────────

export const learningSchema = z.object({
  accountId: z.string().uuid().nullable().optional(),
  text: z.string().trim().min(1).max(500),
  evidence: text(1000),
  changeId: z.string().uuid().nullable().optional(),
})

/** Nový poznatek; ze záznamu deníku se k němu připojí. */
export async function createLearning(input: unknown): Promise<ManageResult<{ id: string }>> {
  const parsed = learningSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Napište poznatek (nejvýš 500 znaků).' }
  const v = parsed.data
  return guard<{ id: string }>('nový poznatek', async () => {
    const [ins] = await adminDb.batch([
      {
        text: `WITH l AS (
                 INSERT INTO ads_learnings (account_id, text, evidence) VALUES ($1::uuid, $2, $3) RETURNING id
               ), ch AS (
                 UPDATE ads_changes SET learning_id = (SELECT id FROM l) WHERE $4::uuid IS NOT NULL AND id = $4::uuid
               )
               SELECT id::text FROM l`,
        params: [v.accountId ?? null, v.text, v.evidence, v.changeId ?? null],
      },
    ])
    return { ok: true, id: String(ins[0].id) }
  })
}

export const learningUpdateSchema = z.object({
  id: z.string().uuid(),
  text: z.string().trim().min(1).max(500).optional(),
  confidence: z.enum(['once', 'repeated']).optional(),
  active: z.boolean().optional(),
})

/** Úprava poznatku: text, „potvrdilo se víckrát", archiv a jeho vrácení. */
export async function updateLearning(input: unknown): Promise<ManageResult> {
  const parsed = learningUpdateSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Poznatek musí mít text (nejvýš 500 znaků).' }
  const v = parsed.data
  return guard('úprava poznatku', async () => {
    const rows = await adminDb`
      UPDATE ads_learnings SET text = coalesce(${v.text ?? null}, text),
                               confidence = coalesce(${v.confidence ?? null}, confidence),
                               active = coalesce(${v.active ?? null}::boolean, active)
      WHERE id = ${v.id}::uuid RETURNING 1`
    return rows.length ? { ok: true } : { ok: false, error: 'Poznatek už neexistuje. Obnovte stránku.' }
  })
}

// ─── Upozornění ─────────────────────────────────────────────────────────────

/** Skrýt upozornění (7 dní se stejné neozve); `restore` ho vrátí. */
export async function setAlertDismissed(id: unknown, dismissed: boolean): Promise<ManageResult> {
  const parsed = z.string().uuid().safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Upozornění nejde najít.' }
  return guard('skrytí upozornění', async () => {
    const rows = dismissed
      ? await adminDb`UPDATE ads_alerts SET status = 'dismissed', resolved_at = now() WHERE id = ${parsed.data}::uuid AND status = 'open' RETURNING 1`
      : await adminDb`UPDATE ads_alerts SET status = 'open', resolved_at = NULL WHERE id = ${parsed.data}::uuid AND status = 'dismissed' RETURNING 1`
    return rows.length ? { ok: true } : { ok: false, error: 'Upozornění se mezitím změnilo. Obnovte stránku.' }
  })
}

// ─── Nastavení ──────────────────────────────────────────────────────────────

/** Uložit cíle a vypínače upozornění; ostatní klíče `ads_settings` (kontext pro AI, RK04) zůstanou. */
export async function saveAdsSettings(input: unknown): Promise<ManageResult<{ settings: AdsSettings }>> {
  const parsed = adsSettingsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Částky musí být kladná čísla.' }
  const settings = parsed.data as AdsSettings
  return guard<{ settings: AdsSettings }>('nastavení reklam', async () => {
    await adminDb`
      INSERT INTO admin_settings (id, ads_settings) VALUES (true, ${JSON.stringify(settings)}::jsonb)
      ON CONFLICT (id) DO UPDATE SET ads_settings = admin_settings.ads_settings || EXCLUDED.ads_settings`
    return { ok: true, settings }
  })
}
