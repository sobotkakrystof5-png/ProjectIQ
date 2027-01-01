'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { newsletterSubscriberSchema } from '@/types/newsletter-subscriber'
import { parseFallbackMail, subscribersCsv } from '@/lib/admin/newsletter/model'
import { eraseSubscriber, setWaiting, transferContacts, undoTransfer } from '@/lib/admin/newsletter/contacts'
import { TRANSFER_LIMIT, TRANSFER_SOURCE_KEYS, type TransferResult, type TransferSource } from '@/lib/admin/newsletter/transfer-model'
import { exportSubscribers, saveSubscriber, setCallDone, setUnsubscribed } from '@/lib/admin/newsletter/store'
import { connectEcomail, disconnectEcomail, pushSoon, syncNewsletter } from '@/lib/admin/newsletter/sync'

// Newsletter z vizeon.cz (R-215): odhlášení, hovor, výmaz, vývoz pro Ecomail
// a ruční zápis ze záložního e-mailu webu. Změny jdou hned po odpovědi i do
// Ecomailu (R-217); newsletter se odsud nerozesílá.

type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

const PATH = '/dashboard/newsletter'
const GONE = 'Odběratel už v seznamu není. Obnovte prosím stránku.'
const toggle = z.object({ id: z.uuid(), on: z.boolean() })

function failed(err: unknown, what: string): { ok: false; error: string } {
  console.error(`[newsletter] ${what}:`, (err as { code?: string })?.code ?? 'unknown')
  return { ok: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
}

async function change(raw: unknown, run: (id: string, on: boolean) => Promise<boolean>, what: string): Promise<Result> {
  await requireAuth()
  const parsed = toggle.safeParse(raw)
  if (!parsed.success) return { ok: false, error: GONE }
  try {
    const done = await run(parsed.data.id, parsed.data.on)
    revalidatePath(PATH, 'layout')
    after(pushSoon)
    return done ? { ok: true } : { ok: false, error: GONE }
  } catch (err) {
    return failed(err, what)
  }
}

export async function unsubscribeAction(id: string, on: boolean): Promise<Result> {
  return change({ id, on }, setUnsubscribed, 'odhlášení')
}

export async function callDoneAction(id: string, on: boolean): Promise<Result> {
  return change({ id, on }, setCallDone, 'označení hovoru')
}

export async function deleteSubscriberAction(id: string): Promise<Result> {
  return change({ id, on: true }, eraseSubscriber, 'výmaz odběratele')
}

export async function exportSubscribersAction(): Promise<Result<{ csv: string; count: number }>> {
  await requireAuth()
  try {
    const rows = await exportSubscribers()
    return { ok: true, csv: subscribersCsv(rows), count: rows.length }
  } catch (err) {
    return failed(err, 'vývoz')
  }
}

/** Odběratel, kterého web při výpadku poslal e-mailem. Bez důkazu souhlasu v textu se nezapíše. */
export async function addFromMailAction(text: unknown): Promise<Result<{ email: string }>> {
  await requireAuth()
  const raw = typeof text === 'string' ? parseFallbackMail(text) : null
  const parsed = newsletterSubscriberSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: 'V textu chybí e-mail, časy nebo znění souhlasu. Vložte prosím celý e-mail z webu.' }
  }
  try {
    await saveSubscriber(parsed.data)
    revalidatePath(PATH, 'layout')
    after(pushSoon)
    return { ok: true, email: parsed.data.email }
  } catch (err) {
    return failed(err, 'zápis z e-mailu')
  }
}

// ─── Převod kontaktů (R-222) ─────────────────────────────────────────────────

const source = z.enum(TRANSFER_SOURCE_KEYS as [TransferSource, ...TransferSource[]])
const uuids = z.array(z.uuid()).min(1).max(TRANSFER_LIMIT)

function refreshTransfer(): void {
  revalidatePath(PATH, 'layout')
  revalidatePath('/dashboard/kontakty', 'layout')
  revalidatePath('/dashboard/calls')
  revalidatePath('/dashboard/ai-asistent', 'layout')
  after(pushSoon)
}

/** Přidá kontakty do Newsletteru. `ids` jsou kontakty, řádky Hovorů, nebo firmy od AI asistenta podle `from`. */
export async function transferToNewsletterAction(from: TransferSource, ids: string[]): Promise<Result<{ result: TransferResult }>> {
  await requireAuth()
  const parsed = z.object({ from: source, ids: uuids }).safeParse({ from, ids })
  if (!parsed.success) return { ok: false, error: `Vyberte prosím 1 až ${TRANSFER_LIMIT} kontaktů.` }
  try {
    const result = await transferContacts(parsed.data.from, parsed.data.ids)
    refreshTransfer()
    return { ok: true, result }
  } catch (err) {
    return failed(err, 'převod kontaktů')
  }
}

export async function undoTransferAction(contactIds: string[]): Promise<Result> {
  await requireAuth()
  const parsed = uuids.safeParse(contactIds)
  if (!parsed.success) return { ok: false, error: GONE }
  try {
    const done = await undoTransfer(parsed.data)
    refreshTransfer()
    return done ? { ok: true } : { ok: false, error: 'Vrátit už to nejde. Odeberte je prosím v Newsletteru.' }
  } catch (err) {
    return failed(err, 'vrácení převodu')
  }
}

/** Čekajícího na souhlas z Newsletteru odebere (`on` = false), nebo vrátí zpátky. V Kontaktech zůstává. */
export async function waitingContactAction(contactId: string, from: TransferSource, on: boolean): Promise<Result> {
  await requireAuth()
  const parsed = z.object({ id: z.uuid(), from: source, on: z.boolean() }).safeParse({ id: contactId, from, on })
  if (!parsed.success) return { ok: false, error: GONE }
  try {
    const done = await setWaiting(parsed.data.id, parsed.data.from, parsed.data.on)
    refreshTransfer()
    return done ? { ok: true } : { ok: false, error: GONE }
  } catch (err) {
    return failed(err, 'odebrání čekajícího')
  }
}

// ─── Ecomail (R-217) ─────────────────────────────────────────────────────────

/** Založí nebo najde v Ecomailu seznam, řekne mu, kam hlásit změny, a hned všechno předá. */
export async function connectEcomailAction(): Promise<Result> {
  await requireAuth()
  try {
    const result = await connectEcomail()
    if (!result.ok) return result
    revalidatePath(PATH, 'layout')
    after(() => syncNewsletter({ force: true }))
    return { ok: true }
  } catch (err) {
    return failed(err, 'připojení Ecomailu')
  }
}

export async function disconnectEcomailAction(): Promise<Result> {
  await requireAuth()
  try {
    await disconnectEcomail()
    revalidatePath(PATH, 'layout')
    return { ok: true }
  } catch (err) {
    return failed(err, 'odpojení Ecomailu')
  }
}

export async function syncEcomailAction(): Promise<Result<{ message: string }>> {
  await requireAuth()
  try {
    const result = await syncNewsletter({ force: true })
    revalidatePath(PATH, 'layout')
    if (!result.ran) {
      return result.reason === 'busy'
        ? { ok: true, message: 'Čísla jsou aktuální, načetla se před chvílí.' }
        : { ok: false, error: 'Ecomail není připojený.' }
    }
    if (!result.ok) return { ok: false, error: result.error }
    return { ok: true, message: result.pushed.failed > 0 ? `Načteno. ${result.pushed.failed} lidí Ecomail nepřijal, najdete je v seznamu.` : 'Data z Ecomailu jsou načtená.' }
  } catch (err) {
    return failed(err, 'synchronizace')
  }
}
