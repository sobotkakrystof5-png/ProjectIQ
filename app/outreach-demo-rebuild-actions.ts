'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { requestDemoRebuild } from '@/lib/admin/outreach-demo-rebuild'

/**
 * „Postavit a poslat znovu" z detailu firmy v AI asistentovi (D-167 v Growth OS).
 * Z prohlížeče jde jen id firmy a e-mail; zbytek čte server z databáze.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const schema = z.object({
  outreachId: z.string().regex(UUID, 'Firma nenalezena.'),
  email: z.string().trim().max(254, 'E-mail je moc dlouhý.').email('Zkontrolujte e-mail, takhle nevypadá správně.'),
})

const ERRORS = {
  not_connected: 'Growth OS není napojený. Chybí adresa nebo klíč ve Vercelu.',
  not_found: 'Firma nenalezena. Obnovte stránku.',
  has_demo: 'Firma už ukázku má. Pošlete ji tlačítkem Poslat ukázku znovu.',
  not_accepted: 'Firma s ukázkou nesouhlasila, stavba se nespustí.',
  do_not_call: 'Firma nebo e-mail je na seznamu nevolat. Ukázka se nepošle.',
  no_consent: 'Growth OS u firmy nenašel hovor se souhlasem.',
  limit: 'Moc žádostí za poslední hodinu. Zkuste to za chvíli.',
  dispatch_failed: 'Growth OS stavbu nepřijal. Zkuste to prosím za chvíli.',
} as const

export type DemoRebuildResult = { ok: true; to: string } | { ok: false; error: string }

export async function rebuildOutreachDemoAction(raw: unknown): Promise<DemoRebuildResult> {
  await requireAuth()
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }

  const res = await requestDemoRebuild(parsed.data)
  if (!res.ok) return { ok: false, error: ERRORS[res.error] }

  revalidatePath(`/dashboard/ai-asistent/kontakt/${parsed.data.outreachId}`)
  return { ok: true, to: res.to }
}
