import type { Transporter } from 'nodemailer'
import { sendVizeonMail, vizeonMailConfigured } from '@/lib/admin/vizeon-mail'
import { escapeHtml, linkifyHtml, safeHttpUrl } from '@/lib/security/html'
import { errorSummary } from '@/lib/security/log-safe'

// Jeden byznys = jedna odesílací schránka (AD02, R-088). Pošta jde z vlastní
// schránky info@vizeon.cz (VIZEON_GMAIL_USER + VIZEON_GMAIL_APP_PASSWORD);
// sdílený GMAIL_USER je záloha pro případ, že dvojice chybí. Dřív se účet
// vybíral podle byznysu — poptávky z alteno.cz proto odcházely z jiné adresy
// než z vizeon.cz. Transporter držíme per účet, aby se nemíchaly údaje.
type EmailAccount = 'vizeon' | 'default'

const transporters: Partial<Record<EmailAccount, Transporter>> = {}

function credentials(): { account: EmailAccount; user: string; pass: string } | null {
  // Vlastní schránka se použije jen když je nastavená CELÁ dvojice user+pass —
  // dokud chybí VIZEON_GMAIL_APP_PASSWORD, radši spadneme zpět na výchozí
  // funkční účet než zkoušet auth s nesedícím heslem (jistý fail u Gmailu).
  if (process.env.VIZEON_GMAIL_USER && process.env.VIZEON_GMAIL_APP_PASSWORD) {
    return { account: 'vizeon', user: process.env.VIZEON_GMAIL_USER, pass: process.env.VIZEON_GMAIL_APP_PASSWORD }
  }
  const user = process.env.GMAIL_USER
  const pass = process.env.GMAIL_APP_PASSWORD
  if (!user || !pass) return null
  return { account: 'default', user, pass }
}

async function getTransporter(): Promise<{ transporter: Transporter; from: string } | null> {
  const creds = credentials()
  if (!creds) {
    // Bez tohohle logu je "chybí GMAIL_USER/GMAIL_APP_PASSWORD" k nerozeznání
    // od "Google odmítl přihlášení" (ten padá až v catch bloku níž) — obojí
    // se navenek projeví stejně, jako že email prostě nikdy nedorazil.
    console.error('[Email] Chybí přihlašovací údaje odesílací schránky — email se neodeslal.')
    return null
  }

  const account = creds.account
  if (!transporters[account]) {
    const nodemailer = await import('nodemailer')
    transporters[account] = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: creds.user, pass: creds.pass.replace(/\s/g, '') },
    })
  }
  return { transporter: transporters[account]!, from: `ZakazIQ <${creds.user}>` }
}

// Odesílatel automatických upozornění (zvonek, připomínky) přes Resend.
const NOTIFY_FROM = 'ZakazIQ <info@vizeon.cz>'

/**
 * Jediná cesta ven (R-116). Je-li nastavený `VIZEON_RESEND_API_KEY`, jde e-mail
 * přes Resend z domény vizeon.cz; Gmail SMTP zůstal jen jako záloha, protože
 * od 2026-08 odmítá heslo aplikace (535 BadCredentials) a nic neodcházelo.
 */
async function deliver(mail: {
  to: string
  subject: string
  html: string
  text?: string
  from?: string
  attachments?: { filename: string; content: Buffer; contentType?: string }[]
}): Promise<boolean> {
  if (vizeonMailConfigured()) {
    const res = await sendVizeonMail({
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text ?? '',
      from: mail.from,
      attachments: mail.attachments,
    })
    if (!res.ok) console.error('[Email] Selhání odesílání (Resend):', res.error)
    return res.ok
  }
  const mailer = await getTransporter()
  if (!mailer) return false
  try {
    await mailer.transporter.sendMail({
      from: mailer.from,
      to: mail.to,
      subject: mail.subject,
      ...(mail.text ? { text: mail.text } : {}),
      html: mail.html,
      ...(mail.attachments?.length ? { attachments: mail.attachments } : {}),
    })
    return true
  } catch (err) {
    console.error('[Email] Selhání odesílání:', errorSummary(err))
    return false
  }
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
 * doplní obálka a příloha.
 */
export async function sendInvoiceEmail(opts: {
  to: string
  subject: string
  text: string
  /** Faktura, a od AD16 volitelně i předávací dokument. */
  pdfs: { filename: string; content: Buffer }[]
}): Promise<boolean> {
  return deliver({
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
