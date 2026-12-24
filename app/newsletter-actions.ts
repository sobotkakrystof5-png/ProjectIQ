'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { newsletterSubscriberSchema } from '@/types/newsletter-subscriber'
import { parseFallbackMail, subscribersCsv } from '@/lib/admin/newsletter/model'
import { deleteSubscriber, exportSubscribers, saveSubscriber, setCallDone, setUnsubscribed } from '@/lib/admin/newsletter/store'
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
  return change({ id, on: true }, deleteSubscriber, 'výmaz odběratele')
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
