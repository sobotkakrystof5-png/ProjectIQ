'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { resendOutreachDemo } from '@/lib/admin/outreach-demo-resend'

/**
 * „Poslat ukázku znovu" z detailu firmy v AI asistentovi (migrace 178).
 * Adresu a odkaz na ukázku bere server z databáze, z prohlížeče jde jen
 * předmět a text.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const schema = z.object({
  outreachId: z.string().regex(UUID, 'Firma nenalezena.'),
  subject: z
    .string()
    .trim()
    .min(1, 'Předmět je povinný.')
    .max(200, 'Předmět je moc dlouhý.')
    .refine((s) => !/[\r\n]/.test(s), 'Předmět musí být na jednom řádku.'),
  body: z.string().trim().min(1, 'Text e-mailu je povinný.').max(4000, 'Text e-mailu je moc dlouhý.'),
})

const ERRORS = {
  not_found: 'Firma nenalezena. Obnovte stránku.',
  no_demo: 'Firma zatím nemá hotovou ukázku.',
  no_email: 'Firma nemá e-mail. Doplňte ho v Kontaktech.',
  no_link: 'V textu chybí odkaz na ukázku. Vložte ho zpátky, jinak by klient ukázku nedostal.',
  too_soon: 'Ukázka právě odešla. Další pokus zkuste za minutu.',
  send_failed: 'E-mail se nepodařilo odeslat. Zkuste to prosím za chvíli.',
} as const

export type DemoResendResult = { ok: true; to: string } | { ok: false; error: string }

export async function resendOutreachDemoAction(raw: unknown): Promise<DemoResendResult> {
  await requireAuth()
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }

  const res = await resendOutreachDemo(parsed.data)
  if (!res.ok) return { ok: false, error: ERRORS[res.error] }

  revalidatePath(`/dashboard/ai-asistent/kontakt/${parsed.data.outreachId}`)
  revalidatePath('/dashboard/calls')
  return { ok: true, to: res.to }
}
