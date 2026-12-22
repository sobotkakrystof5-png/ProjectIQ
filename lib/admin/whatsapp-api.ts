import 'server-only'

import { createHmac } from 'node:crypto'
import { META_GRAPH_VERSION } from '@/lib/admin/ads/meta-config'

/**
 * WhatsApp Business Platform (Cloud API) od Mety (R-209): odeslání
 * schválené šablony na číslo klienta. Posílá se jen po kliknutí Kryštofa
 * v adminu, nic samo. Meta účtuje každou zprávu podle svého ceníku.
 *
 * Přístup: token systémového uživatele firmy Vizeon s oprávněním
 * `whatsapp_business_messaging` (`WHATSAPP_TOKEN`) a id čísla odesílatele
 * (`WHATSAPP_PHONE_NUMBER_ID`). Volitelně `WHATSAPP_APP_SECRET` pro
 * `appsecret_proof`, když ho aplikace vyžaduje. Vše jen na serveru.
 * Bez tokenu a čísla se v adminu nabízí jen ruční zpráva přes `wa.me`.
 */

export type WhatsappConfig = { token: string; phoneNumberId: string; appSecret: string | null }

export function whatsappConfig(): WhatsappConfig | null {
  const token = process.env.WHATSAPP_TOKEN?.trim()
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  if (!token || !phoneNumberId || !/^\d{5,30}$/.test(phoneNumberId)) return null
  return { token, phoneNumberId, appSecret: process.env.WHATSAPP_APP_SECRET?.trim() || null }
}

export const whatsappConfigured = (): boolean => whatsappConfig() !== null

export type WhatsappSendResult = { ok: true; id: string | null } | { ok: false; error: string }

/** Chyba Mety jako česká věta; token ani tělo požadavku v ní nikdy nejsou. */
export function whatsappErrorMessage(status: number, body: unknown, template: string): string {
  const err = (body as { error?: { code?: number; message?: string; error_data?: { details?: string } } } | null)?.error
  const code = err?.code
  if (code === 190 || status === 401) return 'Meta odmítla přístupový klíč k WhatsAppu. Je potřeba nový token.'
  if (code === 10 || code === 200 || status === 403) return 'Token nemá oprávnění posílat zprávy přes WhatsApp.'
  if (code === 132001) return `Šablona „${template}" v Metě není, nebo ještě není schválená.`
  if (code === 132000 || code === 132012) return `Šablona „${template}" v Metě má jiný počet nebo tvar proměnných.`
  if (code === 131026) return 'Na tohle číslo WhatsApp zprávu nedoručí. Možná na něm WhatsApp není.'
  if (code === 131030) return 'Číslo není v seznamu povolených příjemců (testovací číslo Mety).'
  if (code === 131042) return 'Meta odmítla platbu za zprávu. Zkontrolujte platební údaje ve WhatsApp účtu.'
  if (code === 131056 || code === 130429 || code === 4 || code === 80007) return 'Meta teď posílá zprávy pomaleji. Zkuste to za chvíli.'
  if (code === 368 || code === 131031) return 'Meta má WhatsApp účet zablokovaný. Podívejte se do WhatsApp Manageru.'
  const detail = (err?.error_data?.details || err?.message || '').replace(/\s+/g, ' ').trim()
  return `WhatsApp zprávu neposlal${detail ? `: ${detail}` : ` (${status})`}`.slice(0, 240)
}

/**
 * Pošle schválenou šablonu. `to` je telefon jako `+420…` (z `normalizePhone`).
 * Šablona je v češtině (`cs`) a má jen proměnné v těle.
 */
export async function sendWhatsappTemplate(
  input: { to: string; template: string; params: string[]; lang?: string },
  options: { config?: WhatsappConfig | null; fetchImpl?: typeof fetch } = {},
): Promise<WhatsappSendResult> {
  const config = options.config === undefined ? whatsappConfig() : options.config
  if (!config) return { ok: false, error: 'WhatsApp API není nastavené.' }
  if (!/^\+[1-9]\d{7,14}$/.test(input.to)) return { ok: false, error: 'Telefon nejde přečíst.' }
  // Meta v proměnné nepustí nový řádek, tabulátor ani víc než 4 mezery za sebou.
  const params = input.params.map((p) => p.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim())
  if (params.some((p) => p.length === 0 || p.length > 1000)) return { ok: false, error: 'Ke zprávě chybí údaj.' }

  const url = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/${config.phoneNumberId}/messages`)
  if (config.appSecret) {
    url.searchParams.set('appsecret_proof', createHmac('sha256', config.appSecret).update(config.token).digest('hex'))
  }
  const fetchImpl = options.fetchImpl ?? fetch
  let res: Response
  try {
    res = await fetchImpl(url.toString(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: input.to.slice(1),
        type: 'template',
        template: {
          name: input.template,
          language: { code: input.lang ?? 'cs' },
          components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }],
        },
      }),
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    })
  } catch {
    return { ok: false, error: 'Meta neodpověděla. Zkuste to prosím znovu.' }
  }
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  if (!res.ok) return { ok: false, error: whatsappErrorMessage(res.status, body, input.template) }
  const id = (body as { messages?: { id?: string }[] } | null)?.messages?.[0]?.id
  return { ok: true, id: typeof id === 'string' ? id.slice(0, 200) : null }
}
