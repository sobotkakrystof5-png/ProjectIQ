import { sendVizeonMail, vizeonMailConfigured } from '@/lib/admin/vizeon-mail'
import { escapeHtml, linkifyHtml, safeHttpUrl } from '@/lib/security/html'

// Odesílatel automatických upozornění (zvonek, připomínky) přes Resend.
const NOTIFY_FROM = 'ZakazIQ <info@vizeon.cz>'

/**
 * Jediná cesta ven (R-116): Resend z domény vizeon.cz (`VIZEON_RESEND_API_KEY`).
 * Záloha přes Gmail SMTP a balíček `nodemailer` odešly (R-171, audit J4):
 * od 2026-08 Gmail odmítal heslo aplikace a nic přes něj neodcházelo.
 */
type OutgoingMail = {
  to: string
  subject: string
  html: string
  text?: string
  from?: string
  attachments?: { filename: string; content: Buffer; contentType?: string }[]
}

async function deliver(mail: OutgoingMail): Promise<boolean> {
  return (await deliverWithId(mail)).ok
}

/** Jako `deliver`, ale vrátí i id e-mailu od Resendu (pro sledování doručení, R-146). */
async function deliverWithId(mail: OutgoingMail): Promise<{ ok: boolean; id: string | null }> {
  if (!vizeonMailConfigured()) {
    // Bez tohohle logu by „chybí klíč" vypadalo stejně jako e-mail, který nikdy nedorazil.
    console.error('[Email] Chybí VIZEON_RESEND_API_KEY — e-mail se neodeslal.')
    return { ok: false, id: null }
  }
  const res = await sendVizeonMail({
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text ?? '',
    from: mail.from,
    attachments: mail.attachments,
  })
  if (!res.ok) {
    console.error('[Email] Selhání odesílání (Resend):', res.error)
    return { ok: false, id: null }
  }
  return { ok: true, id: res.id }
}

export interface EmailField {
  label: string
  value: string
}

export interface EmailCta {
  label: string
  href: string
  primary?: boolean
}

function buildLayout(opts: {
  heading: string
  intro: string
  fields: EmailField[]
  ctas?: EmailCta[]
}): string {
  const fieldsHtml = opts.fields
    .map(
      (f) => `
      <p style="margin:0 0 4px;font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;">${escapeHtml(f.label)}</p>
      <p style="margin:0 0 16px;font-size:16px;font-weight:600;color:#111827;">${escapeHtml(f.value)}</p>`
    )
    .join('')

  const ctasHtml = (opts.ctas ?? [])
    // Odkaz jde do atributu `href`: jen http(s) a escapovaný. CTA s jiným odkazem
    // se vynechá — e-mail bez tlačítka je lepší než tlačítko s cizím schématem.
    .map((cta) => ({ ...cta, href: safeHttpUrl(cta.href) }))
    .filter((cta): cta is typeof cta & { href: string } => cta.href !== null)
    .map((cta) =>
      cta.primary !== false
        ? `<a href="${escapeHtml(cta.href)}" style="display:inline-block;background:linear-gradient(135deg,#1b3868,#23478b);color:#fff;text-decoration:none;padding:14px 28px;border-radius:10px;font-size:14px;font-weight:600;margin-right:12px;">${escapeHtml(cta.label)} →</a>`
        : `<a href="${escapeHtml(cta.href)}" style="display:inline-block;background:#fff;color:#1b3868;text-decoration:none;padding:14px 28px;border-radius:10px;font-size:14px;font-weight:600;border:1px solid #c7d2fe;">${escapeHtml(cta.label)} →</a>`
    )
    .join('')

  return `<!DOCTYPE html><html lang="cs" style="color-scheme:light only;"><head><meta charset="UTF-8"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color-scheme:light only;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px;">
<tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);">
  <tr><td style="background:linear-gradient(135deg,#1b3868 0%,#23478b 100%);padding:32px 40px;">
    <p style="margin:0 0 6px;color:#ffffff;font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;opacity:0.75;">ZakazIQ</p>
    <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:600;">${escapeHtml(opts.heading)}</h1>
  </td></tr>
  <tr><td style="padding:36px 40px;">
    <p style="margin:0 0 24px;color:#374151;font-size:15px;line-height:1.6;">${escapeHtml(opts.intro)}</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8faff;border:1px solid #e0e7ff;border-radius:12px;margin-bottom:24px;">
    <tr><td style="padding:24px;">${fieldsHtml}</td></tr></table>
    ${ctasHtml}
    <p style="margin:24px 0 0;font-size:12px;color:#9ca3af;">Vygenerováno automaticky — ZakazIQ</p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`
}

export async function sendBrandedEmail(opts: {
  to: string
  subject: string
  heading: string
  intro: string
  fields: EmailField[]
  ctas?: EmailCta[]
}): Promise<boolean> {
  return deliver({ to: opts.to, subject: opts.subject, html: buildLayout(opts), from: NOTIFY_FROM })
}

/**
 * Ranní přehled Kryštofovi (R-190). HTML skládá `lib/admin/briefing/email.ts`
 * (escapované texty, odkazy jen http(s)), tady jen obálka z adresy upozornění.
 */
export async function sendBriefingEmail(opts: { to: string; subject: string; html: string; text: string }): Promise<boolean> {
  return deliver({ to: opts.to, subject: opts.subject, html: opts.html, text: opts.text, from: NOTIFY_FROM })
}

function buildPlainLayout(text: string, linkify = true): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map(
      (block) =>
        `<p style="margin:0 0 18px;color:#1f2937;font-size:15px;line-height:1.7;white-space:pre-line;">${linkify ? linkifyHtml(block, 'color:#1b3868;') : escapeHtml(block)}</p>`
    )
    .join('')

  return `<!DOCTYPE html><html lang="cs" style="color-scheme:light only;"><head><meta charset="UTF-8"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color-scheme:light only;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px;">
<tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.08);">
<tr><td>${paragraphs}</td></tr>
</table>
</td></tr></table>
</body></html>`
}

// Sends a plain, personal-letter-style email (no ZakazIQ branded header/CTA
// card) — used when the message should read as coming directly from the
// admin rather than as an automated notification.
export async function sendPlainEmail(opts: { to: string; subject: string; text: string }): Promise<boolean> {
  return deliver({ to: opts.to, subject: opts.subject, text: opts.text, html: buildPlainLayout(opts.text) })
}

/** Jako `sendPlainEmail`, ale vrátí i id e-mailu od Resendu pro sledování doručení (R-146). */
export async function sendPlainEmailWithId(opts: { to: string; subject: string; text: string }): Promise<{ ok: boolean; id: string | null }> {
  return deliverWithId({ to: opts.to, subject: opts.subject, text: opts.text, html: buildPlainLayout(opts.text) })
}

/**
 * Denní souhrn provozu Kryštofovi (SP04). Prostý text z adresy upozornění
 * (`ZakazIQ <info@vizeon.cz>`), ne osobní dopis — je to automatické hlášení.
 * Bez klikacích odkazů: názvy účtů i zdroje z hlášení CSP píše někdo cizí.
 */
export async function sendOpsSummaryEmail(opts: { to: string; subject: string; text: string }): Promise<boolean> {
  return deliver({ to: opts.to, subject: opts.subject, text: opts.text, html: buildPlainLayout(opts.text, false), from: NOTIFY_FROM })
}

/**
 * Faktura klientovi s PDF v příloze (AD12).
 *
 * Posílá se **jen na kliknutí**, nikdy automaticky při vystavení: fakturu si
 * chce Kryštof před odesláním přečíst. Text píše odesílatel, tady se jen
 * doplní obálka a příloha. Vrací i id e-mailu od Resendu, podle kterého
 * webhook zapíše doručení (R-146).
 */
export async function sendInvoiceEmail(opts: {
  to: string
  subject: string
  text: string
  /** Faktura, a od AD16 volitelně i předávací dokument. */
  pdfs: { filename: string; content: Buffer }[]
}): Promise<{ ok: boolean; id: string | null }> {
  return deliverWithId({
    to: opts.to,
    subject: opts.subject,
    text: opts.text,
    html: buildPlainLayout(opts.text),
    attachments: opts.pdfs.map(pdf => ({ filename: pdf.filename, content: pdf.content, contentType: 'application/pdf' })),
  })
}

/** Nejvíc položek v souhrnném e-mailu o aktivitě; zbytek je na portálu. */
export const ACTIVITY_DIGEST_MAX_ITEMS = 5

/**
 * Souhrnný e-mail klientovi „co je nového na vašem projektu“ (KP03). Posílá se
 * nejvýš jednou za den a jen s nadpisy zpráv, texty jsou na portálu.
 */
export async function sendActivityDigestEmail(opts: {
  to: string
  clientName: string
  items: { label: string; title: string }[]
  portalUrl: string
}): Promise<boolean> {
  const shown = opts.items.slice(0, ACTIVITY_DIGEST_MAX_ITEMS)
  const rest = opts.items.length - shown.length
  const fields: EmailField[] = shown.map((item) => ({ label: item.label, value: item.title }))
  if (rest > 0) fields.push({ label: 'Dále', value: rest === 1 ? 'Ještě jedna zpráva' : `Dalších zpráv: ${rest}` })
  return sendBrandedEmail({
    to: opts.to,
    subject: 'Co je nového na vašem projektu – ZakazIQ',
    heading: 'Co je nového na vašem projektu',
    intro: `Dobrý den, ${opts.clientName}, na vašem projektu je něco nového.`,
    fields,
    ctas: [{ label: 'Otevřít přehled projektu', href: opts.portalUrl }],
  })
}
