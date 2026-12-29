'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { CONSENT_SOURCE_KEYS } from '@/lib/admin/mailing/consent-model'
import { loadConsentState, recordConsent, revokeConsent, undoConsent, undoRevoke, type ConsentState } from '@/lib/admin/mailing/consents'
import type { BlockReason } from '@/lib/admin/mailing/model'
import { promoteContacts } from '@/lib/admin/newsletter/contacts'
import { pushSoon } from '@/lib/admin/newsletter/sync'
import { parsePragueDatetimeLocalToISO } from '@/lib/prague-time'

// Souhlas s obchodními e-maily (R-220): stav adresy, zápis a odvolání z Kontaktů, Hovorů a E-mailů.

type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

const GONE = 'Souhlas se mezitím změnil. Obnovte prosím stránku.'
const BLOCKED: Record<BlockReason, string> = {
  unsubscribed: 'Tenhle člověk se z e-mailů sám odhlásil, takže mu psát nejde.',
  manual: 'U téhle adresy máte nastaveno Neposílat. Nejdřív to zrušte v E-mailech.',
  refused: 'Tenhle člověk v hovoru odmítl, takže mu psát nejde.',
  undelivered: 'Na tuhle adresu se e-maily vracejí. Opravte ji a souhlas zapište k nové.',
}

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254))
const inputSchema = z
  .object({
    email: emailSchema,
    basis: z.enum(['consent', 'client']),
    source: z.enum(CONSENT_SOURCE_KEYS as [string, ...string[]]),
    at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Vyplňte, kdy to bylo.'),
    question: z.string().trim().max(1000, 'Otázka je moc dlouhá.'),
    answer: z.string().trim().min(1, 'Zapište, co zaznělo. Bez toho souhlas nedoložíte.').max(2000, 'Odpověď je moc dlouhá.'),
  })
  .refine((v) => v.basis === 'client' || v.question.length > 0, 'Napište, na co jste se ptali.')
export type ConsentFormInput = z.input<typeof inputSchema>

function failed(err: unknown, what: string): { ok: false; error: string } {
  console.error(`[mailing] ${what}:`, (err as { code?: string })?.code ?? 'unknown')
  return { ok: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
}

function refresh(): void {
  revalidatePath('/dashboard/mailing', 'layout')
  revalidatePath('/dashboard/kontakty', 'layout')
  revalidatePath('/dashboard/newsletter', 'layout')
}

/**
 * Kontakt převedený do Newsletteru začne se zápisem souhlasu odebírat (R-222), odvoláním odběr
 * zruší trigger v databázi. Chyba tady souhlas neshodí, doženou to další zápis nebo synchronizace.
 */
async function syncNewsletterWithConsents(): Promise<void> {
  await promoteContacts().catch((err) => failed(err, 'zařazení do newsletteru'))
  after(pushSoon)
}

export async function consentStateAction(email: string): Promise<ConsentState | null> {
  await requireAuth()
  const parsed = emailSchema.safeParse(email)
  if (!parsed.success) return null
  try {
    return await loadConsentState(parsed.data)
  } catch (err) {
    failed(err, 'stav souhlasu')
    return null
  }
}

export async function recordConsentAction(raw: ConsentFormInput): Promise<Result<{ id: string }>> {
  await requireAuth()
  const parsed = inputSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím formulář.' }
  const { email, basis, source, at, question, answer } = parsed.data
  try {
    const givenAt = parsePragueDatetimeLocalToISO(at)
    // Minuta navíc: pole nemá vteřiny a hodiny prohlížeče se můžou lišit.
    if (!(new Date(givenAt).getTime() <= Date.now() + 60_000)) return { ok: false, error: 'Souhlas nemůže být v budoucnu. Zkontrolujte den a čas.' }
    const state = await loadConsentState(email)
    if (!state) return { ok: false, error: 'Souhlas zatím nejde uložit, databáze čeká na migraci 214.' }
    if (state.blocked) return { ok: false, error: BLOCKED[state.blocked] }
    if (basis === 'client' && !state.client) return { ok: false, error: 'U téhle adresy není žádná zakázka s cenou. Zapište souhlas.' }
    const id = await recordConsent({ email, basis, source: source as (typeof CONSENT_SOURCE_KEYS)[number], givenAt, question: basis === 'client' ? null : question, answer })
    if (!id) return { ok: false, error: 'Tahle adresa už souhlas má.' }
    await syncNewsletterWithConsents()
    refresh()
    return { ok: true, id }
  } catch (err) {
    return failed(err, 'zápis souhlasu')
  }
}

async function change(id: string, run: (id: string) => Promise<boolean>, what: string): Promise<Result> {
  await requireAuth()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: GONE }
  try {
    const done = await run(id)
    await syncNewsletterWithConsents()
    refresh()
    return done ? { ok: true } : { ok: false, error: GONE }
  } catch (err) {
    return failed(err, what)
  }
}
export async function undoConsentAction(id: string): Promise<Result> {
  return change(id, undoConsent, 'vrácení souhlasu')
}
export async function revokeConsentAction(id: string): Promise<Result> {
  return change(id, revokeConsent, 'odvolání souhlasu')
}
export async function undoRevokeAction(id: string): Promise<Result> {
  return change(id, undoRevoke, 'vrácení odvolání')
}
