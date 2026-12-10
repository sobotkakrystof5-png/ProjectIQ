import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { sendPlainEmailWithId } from '@/lib/email'
import { loadOutreachSource } from '@/lib/admin/outreach'
import { loadMailTarget, recordMailSent } from '@/lib/admin/lead-mail-target'
import { demoUrlOk } from '@/lib/admin/offers/demo'

/**
 * „Poslat ukázku znovu" u firmy od AI asistenta (migrace 178).
 *
 * E-mail s ukázkou webu posílá Growth OS a občas neodejde nebo nedorazí.
 * Kryštof ho pak pošle z detailu firmy sám, z krystof@vizeon.cz přes Resend.
 * **Adresu i odkaz čte server z databáze**: e-mail z kontaktu firmy (R-141),
 * odkaz jen z navrhy.vizeon.cz. Z prohlížeče přijde jen předmět a text, a ten
 * musí odkaz na ukázku obsahovat, jinak by klient dostal dopis bez ukázky.
 *
 * Každé odeslání se zapíše i s id e-mailu od Resendu; webhook podle něj
 * zapíše doručení a nedoručenou ukázku ohlásí zvonek.
 */

const missing = (err: unknown) => ['42P01', '42703'].includes((err as { code?: string })?.code ?? '')

/** Dvě kliknutí po sobě nepošlou ukázku dvakrát. */
export const RESEND_COOLDOWN_SECONDS = 60

export type DemoResendInput = { outreachId: string; subject: string; body: string }

export type DemoResendOutcome =
  | { ok: true; to: string; recorded: boolean }
  | { ok: false; error: 'not_found' | 'no_demo' | 'no_email' | 'no_link' | 'too_soon' | 'send_failed' }

export type SendMail = typeof sendPlainEmailWithId

export async function resendOutreachDemo(input: DemoResendInput, send: SendMail = sendPlainEmailWithId): Promise<DemoResendOutcome> {
  const source = await loadOutreachSource(input.outreachId)
  if (!source) return { ok: false, error: 'not_found' }
  const demoUrl = demoUrlOk(source.demo_url)
  if (!demoUrl) return { ok: false, error: 'no_demo' }
  const to = source.email?.trim()
  if (!to) return { ok: false, error: 'no_email' }
  // Odkaz s lomítkem na konci i bez něj je tatáž ukázka.
  const bare = demoUrl.replace(/\/$/, '')
  if (!input.body.includes(bare)) return { ok: false, error: 'no_link' }

  let tracked = true
  try {
    const recent = await adminDb<{ ok: boolean }>`
      SELECT true AS ok FROM outreach_demo_resends
       WHERE outreach_lead_id = ${input.outreachId}
         AND sent_at > now() - interval '1 second' * ${RESEND_COOLDOWN_SECONDS}
       LIMIT 1`
    if (recent.length > 0) return { ok: false, error: 'too_soon' }
  } catch (err) {
    if (!missing(err)) throw err
    tracked = false
  }

  const sent = await send({ to, subject: input.subject, text: input.body })
  if (!sent.ok) return { ok: false, error: 'send_failed' }

  // E-mail už odešel: chyba zápisu se jen zaloguje, odeslání nevrací.
  let recorded = false
  if (tracked) {
    try {
      await adminDb`
        INSERT INTO outreach_demo_resends (outreach_lead_id, demo_url, to_email, subject, provider_id)
        VALUES (${input.outreachId}, ${demoUrl}, ${to}, ${input.subject}, ${sent.id})`
      recorded = true
    } catch (err) {
      console.error('[AI asistent] Odeslání ukázky se nezapsalo:', (err as Error).message.slice(0, 120))
    }
  }
  const target = await loadMailTarget({ kind: 'outreach', id: input.outreachId }).catch(() => null)
  if (target) {
    await recordMailSent(target, input.subject).catch((err) =>
      console.error('[AI asistent] Poznámka do Hovorů se nezapsala:', (err as Error).message.slice(0, 120)),
    )
  }
  return { ok: true, to, recorded }
}
