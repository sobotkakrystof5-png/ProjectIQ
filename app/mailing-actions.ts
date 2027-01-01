'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { SEGMENT_KEYS, unknownVariables } from '@/lib/admin/mailing/model'
import { composeFor } from '@/lib/admin/mailing/send'
import { audience, deleteDraft, getWave, pauseWave, saveWave, scheduleWave, setManualBlock, setReplied, unscheduleWave } from '@/lib/admin/mailing/store'
import { sendVizeonMail } from '@/lib/admin/vizeon-mail'
import { adminEmail } from '@/lib/lead-origins'
import { parsePragueDatetimeLocalToISO } from '@/lib/prague-time'

// E-mailové vlny (R-216): text, náhled, naplánování, pozastavení a označení odpovědi.

type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

const PATH = '/dashboard/mailing'
const GONE = 'Tahle vlna se mezitím změnila. Obnovte prosím stránku.'
/** Náhled a zkušební e-mail, když vlna zatím nemá komu jít. */
const consentToday = () => ({ basis: 'consent' as const, givenAt: new Date().toISOString() })
/** Odklad u „Odeslat teď": spouštěč běží každou minutu, takže zbývá čas na Zpět. */
const NOW_DELAY_MS = 90_000

const waveSchema = z.object({
  name: z.string().trim().min(1, 'Napište název vlny.').max(120, 'Název je moc dlouhý.'),
  subject: z.string().trim().min(1, 'Napište předmět e-mailu.').max(150, 'Předmět je moc dlouhý.').regex(/^[^\r\n]*$/, 'Předmět musí být na jednom řádku.'),
  body: z.string().trim().min(1, 'Napište text e-mailu.').max(10_000, 'Text je moc dlouhý.'),
  segments: z.array(z.enum(SEGMENT_KEYS as [string, ...string[]])).max(SEGMENT_KEYS.length),
  parentId: z.uuid().nullable(),
  dailyLimit: z.number().int().min(1, 'Denní strop je 1 až 200 e-mailů.').max(200, 'Denní strop je 1 až 200 e-mailů.'),
})
export type WaveFormInput = z.infer<typeof waveSchema>

function failed(err: unknown, what: string): { ok: false; error: string } {
  console.error(`[mailing] ${what}:`, (err as { code?: string })?.code ?? 'unknown')
  return { ok: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
}

function parseWave(raw: unknown): Result<{ wave: WaveFormInput }> {
  const parsed = waveSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím formulář.' }
  const unknown = unknownVariables(`${parsed.data.subject}\n${parsed.data.body}`)
  if (unknown.length > 0) return { ok: false, error: `Neznám ${unknown.join(', ')}. Použít jde {firma} a {ukazka}.` }
  if (!parsed.data.parentId && parsed.data.segments.length === 0) return { ok: false, error: 'Vyberte, komu má e-mail jít.' }
  return { ok: true, wave: parsed.data }
}

export async function saveWaveAction(id: string | null, raw: unknown): Promise<Result<{ id: string }>> {
  await requireAuth()
  if (id !== null && !z.uuid().safeParse(id).success) return { ok: false, error: GONE }
  const input = parseWave(raw)
  if (!input.ok) return input
  try {
    const saved = await saveWave(id, input.wave)
    revalidatePath(PATH, 'layout')
    return saved ? { ok: true, id: saved } : { ok: false, error: GONE }
  } catch (err) {
    return failed(err, 'uložení')
  }
}

export type WavePreview = { count: number; to: string | null; subject: string; text: string }

export async function previewWaveAction(raw: unknown): Promise<Result<{ preview: WavePreview }>> {
  await requireAuth()
  const input = parseWave(raw)
  if (!input.ok) return input
  try {
    const { count, sample } = await audience(input.wave)
    const mail = composeFor(input.wave, { company: sample?.company ?? null, demoUrl: sample?.demoUrl ?? null, consent: sample?.consent ?? consentToday(), token: 'nahled' })
    return { ok: true, preview: { count, to: sample?.email ?? null, subject: mail.subject, text: mail.text } }
  } catch (err) {
    return failed(err, 'náhled')
  }
}

/** Zkušební e-mail jen na adresu admina. Odkazy v něm vedou na neexistující zprávu, takže se nic neměří. */
export async function testWaveAction(raw: unknown): Promise<Result<{ to: string }>> {
  await requireAuth()
  const input = parseWave(raw)
  if (!input.ok) return input
  const to = adminEmail()
  if (!to) return { ok: false, error: 'Chybí adresa admina.' }
  try {
    const { sample } = await audience(input.wave)
    const { subject, text, html } = composeFor(input.wave, { company: sample?.company ?? 'Vaše firma', demoUrl: sample?.demoUrl ?? 'https://navrhy.vizeon.cz', consent: sample?.consent ?? consentToday(), token: 'zkouska' })
    const res = await sendVizeonMail({ to, subject: `[Zkouška] ${subject}`, text, html, from: process.env.VIZEON_MAILING_FROM || undefined })
    return res.ok ? { ok: true, to } : { ok: false, error: 'E-mail se nepodařilo odeslat. Zkuste to za chvíli.' }
  } catch (err) {
    return failed(err, 'zkušební e-mail')
  }
}

/** `at` = místní pražský čas z pole formuláře, `null` = hned. */
export async function scheduleWaveAction(id: string, at: string | null): Promise<Result<{ sendAt: string }>> {
  await requireAuth()
  const parsed = z.object({ id: z.uuid(), at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable() }).safeParse({ id, at })
  if (!parsed.success) return { ok: false, error: 'Vyberte prosím den a čas.' }
  try {
    const sendAt = parsed.data.at ? parsePragueDatetimeLocalToISO(parsed.data.at) : new Date(Date.now() + NOW_DELAY_MS).toISOString()
    if (new Date(sendAt).getTime() < Date.now()) return { ok: false, error: 'Tenhle čas už minul. Vyberte pozdější.' }
    const wave = await getWave(id)
    if (!wave || wave.status !== 'draft') return { ok: false, error: GONE }
    // U navazující vlny se příjemci teprve ukážou, až lidé zareagují na předchozí.
    if (!wave.parentId && (await audience(wave)).count === 0) return { ok: false, error: 'Tenhle e-mail by nedostal nikdo. Zkontrolujte, komu má jít a kdo z nich má zapsaný souhlas.' }
    if (!(await scheduleWave(id, sendAt))) return { ok: false, error: GONE }
    revalidatePath(PATH, 'layout')
    return { ok: true, sendAt }
  } catch (err) {
    return failed(err, 'naplánování')
  }
}

async function change(id: string, run: (id: string) => Promise<boolean>, what: string): Promise<Result> {
  await requireAuth()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: GONE }
  try {
    const done = await run(id)
    revalidatePath(PATH, 'layout')
    return done ? { ok: true } : { ok: false, error: GONE }
  } catch (err) {
    return failed(err, what)
  }
}
export async function unscheduleWaveAction(id: string): Promise<Result> {
  return change(id, unscheduleWave, 'zrušení plánu')
}
export async function pauseWaveAction(id: string, on: boolean): Promise<Result> {
  return change(id, (v) => pauseWave(v, on === true), 'pozastavení')
}
export async function deleteWaveAction(id: string): Promise<Result> {
  return change(id, deleteDraft, 'smazání')
}
export async function repliedAction(messageId: string, on: boolean): Promise<Result> {
  return change(messageId, (v) => setReplied(v, on === true), 'odpověď')
}

export async function blockPersonAction(email: string, on: boolean): Promise<Result> {
  await requireAuth()
  const parsed = z.email().max(254).safeParse(typeof email === 'string' ? email.trim().toLowerCase() : null)
  if (!parsed.success) return { ok: false, error: GONE }
  try {
    const done = await setManualBlock(parsed.data, on === true)
    revalidatePath(PATH, 'layout')
    return done ? { ok: true } : { ok: false, error: 'Tenhle člověk se odhlásil sám, to vrátit nejde.' }
  } catch (err) {
    return failed(err, 'zákaz posílání')
  }
}
