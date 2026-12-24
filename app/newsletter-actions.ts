'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { newsletterSubscriberSchema } from '@/types/newsletter-subscriber'
import { parseFallbackMail, subscribersCsv } from '@/lib/admin/newsletter/model'
import { deleteSubscriber, exportSubscribers, saveSubscriber, setCallDone, setUnsubscribed } from '@/lib/admin/newsletter/store'

// Newsletter z vizeon.cz (R-215): odhlášení, hovor, výmaz, vývoz pro Ecomail
// a ruční zápis ze záložního e-mailu webu.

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
    revalidatePath(PATH)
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
    revalidatePath(PATH)
    return { ok: true, email: parsed.data.email }
  } catch (err) {
    return failed(err, 'zápis z e-mailu')
  }
}
