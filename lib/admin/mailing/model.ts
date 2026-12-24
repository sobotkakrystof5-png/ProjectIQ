import { escapeHtml, safeHttpUrl } from '@/lib/security/html'

/** E-mailové vlny (R-216): čisté funkce bez databáze. Text, odkazy, okno odesílání, podíly a rekordy. */

export const SEGMENTS = {
  ukazka: 'Chtěli ukázku (AI asistent)',
  hovory_hot: 'Hovory: velký zájem',
  hovory_warm: 'Hovory: zájem',
  hovory_waiting: 'Hovory: čeká',
  hovory_new: 'Hovory: nové',
  hovory_cold: 'Hovory: studené',
} as const
export type Segment = keyof typeof SEGMENTS
export const SEGMENT_KEYS = Object.keys(SEGMENTS) as Segment[]
export const segmentLabel = (key: string): string => SEGMENTS[key as Segment] ?? key

export type WaveStatus = 'draft' | 'scheduled' | 'sending' | 'paused' | 'done'
export const WAVE_STATUS: Record<WaveStatus, string> = {
  draft: 'Rozepsaná',
  scheduled: 'Naplánovaná',
  sending: 'Odesílá se',
  paused: 'Pozastavená',
  done: 'Odeslaná',
}

export type BlockReason = 'unsubscribed' | 'manual' | 'refused' | 'undelivered'
export const BLOCK_LABEL: Record<BlockReason, string> = {
  unsubscribed: 'Odhlásil se',
  manual: 'Neposílat',
  refused: 'Odmítl v hovoru',
  undelivered: 'Adresa nefunguje',
}

// ─── Text e-mailu ────────────────────────────────────────────────────────────

export type Recipient = { company: string | null; demoUrl: string | null }

/** Proměnná v textu → vlna jde jen lidem, u kterých hodnotu máme. */
export const needsCompany = (wave: { subject: string; body: string }): boolean => `${wave.subject}${wave.body}`.includes('{firma}')
export const needsDemo = (wave: { subject: string; body: string }): boolean => `${wave.subject}${wave.body}`.includes('{ukazka}')

/** Neznámá proměnná by klientovi přišla doslova, třeba „Dobrý den {jmeno}". */
export function unknownVariables(text: string): string[] {
  return [...new Set([...text.matchAll(/\{[^{}\n]{1,40}\}/g)].map((m) => m[0]))].filter((v) => v !== '{firma}' && v !== '{ukazka}')
}

export function fillVariables(text: string, to: Recipient): string {
  // Funkce místo řetězce: `$&` v názvu firmy by jinak replace vyložil jako vzor.
  return text.replaceAll('{firma}', () => to.company ?? '').replaceAll('{ukazka}', () => to.demoUrl ?? '')
}

type Part = { text: string } | { label: string; url: string }

/** Rozdělí text na obyčejný text a odkazy: `[popisek](https://…)` nebo holá adresa. */
export function splitLinks(text: string): Part[] {
  const parts: Part[] = []
  const re = /\[([^\]\n]{1,120})\]\((https?:\/\/[^\s()<>"]+)\)|https?:\/\/[^\s<>"()]+/g
  let last = 0
  for (const m of text.matchAll(re)) {
    const tail = m[2] ? '' : (/[.,;:!?]+$/.exec(m[0])?.[0] ?? '')
    const raw = m[2] ?? m[0].slice(0, m[0].length - tail.length)
    const url = safeHttpUrl(raw)
    if (!url) continue
    if (m.index > last) parts.push({ text: text.slice(last, m.index) })
    parts.push({ label: m[1] ?? raw, url })
    last = m.index + m[0].length - tail.length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

/** Cíl n-tého odkazu ve zprávě (od nuly). Přesměrování nikdy nebere adresu z požadavku. */
export function linkTarget(body: string, to: Recipient, index: number): string | null {
  const links = splitLinks(fillVariables(body, to)).filter((p): p is { label: string; url: string } => 'url' in p)
  return links[index]?.url ?? null
}

/** Proč člověku píšeme, podle toho, odkud ho máme. Nic, co není pravda (R-216). */
function reasonFor(segment: string): string {
  if (segment === 'ukazka') return 'Píšu vám, protože jste po telefonu měli zájem o ukázku webu.'
  return 'Píšu vám, protože jsme spolu byli v kontaktu kvůli webu.'
}

export type RenderedMail = { subject: string; text: string; html: string }

export function renderMail(
  wave: { subject: string; body: string },
  to: Recipient & { segment: string },
  links: { track: (index: number) => string; unsubscribe: string },
): RenderedMail {
  const body = fillVariables(wave.body, to).replace(/\r\n/g, '\n').trim()
  const parts = splitLinks(body)
  let index = 0
  const inline = parts
    .map((p) =>
      'url' in p
        ? `<a href="${escapeHtml(links.track(index++))}" style="color:#1b3868;">${escapeHtml(p.label)}</a>`
        : escapeHtml(p.text),
    )
    .join('')
  const paragraphs = inline
    .split(/\n{2,}/)
    .map((b) => `<p style="margin:0 0 16px;">${b.replace(/\n/g, '<br>')}</p>`)
    .join('')
  const plain = parts.map((p) => ('url' in p ? (p.label === p.url || p.url.startsWith(p.label) ? p.url : `${p.label}: ${p.url}`) : p.text)).join('')
  const reason = reasonFor(to.segment)
  const sender = 'Obchodní sdělení. Kryštof Sobotka, VIZEON, IČO 29977231, vizeon.cz.'
  return {
    subject: fillVariables(wave.subject, to).replace(/[\r\n]+/g, ' ').trim(),
    text: `${plain}\n\n--\n${reason} ${sender}\nOdhlásit se: ${links.unsubscribe}`,
    html: `<!DOCTYPE html><html lang="cs"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 16px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<div style="max-width:560px;color:#1f2937;font-size:15px;line-height:1.6;">${paragraphs}
<p style="margin:32px 0 0;padding-top:16px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;">${escapeHtml(reason)} ${escapeHtml(sender)}<br><a href="${escapeHtml(links.unsubscribe)}" style="color:#6b7280;">Odhlásit se z dalších e-mailů</a></p>
</div></body></html>`,
  }
}

// ─── Kdy se posílá ───────────────────────────────────────────────────────────

/** Pracovní dny 8:00–17:59 pražského času. Mimo okno fronta čeká. */
export function inSendWindow(now: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  const hour = Number(get('hour'))
  return !['Sat', 'Sun'].includes(get('weekday')) && hour >= 8 && hour < 18
}

/** Vracené e-maily a stížnosti kazí pověst domény, ze které chodí i faktury. */
export function shouldPause(s: { sent: number; undelivered: number; complained: number }): string | null {
  if (s.complained >= 2) return `${s.complained} lidé označili e-mail jako spam.`
  if (s.undelivered >= 5 && s.undelivered / Math.max(1, s.sent) > 0.08) return `${s.undelivered} z ${s.sent} e-mailů se vrátilo.`
  return null
}

// ─── Čísla a rekordy ─────────────────────────────────────────────────────────

export type WaveStats = {
  total: number
  sent: number
  delivered: number
  undelivered: number
  complained: number
  clicked: number
  replied: number
  unsubscribed: number
  meetings: number
  clients: number
  revenue: number
}
export const EMPTY_STATS: WaveStats = {
  total: 0, sent: 0, delivered: 0, undelivered: 0, complained: 0, clicked: 0, replied: 0, unsubscribed: 0, meetings: 0, clients: 0, revenue: 0,
}

export function sumStats(list: WaveStats[]): WaveStats {
  const out = { ...EMPTY_STATS }
  for (const s of list) for (const key of Object.keys(out) as (keyof WaveStats)[]) out[key] += s[key]
  return out
}

export const rate = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null)
export function percent(part: number, whole: number): string {
  const r = rate(part, whole)
  return r === null ? '–' : `${(r * 100).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} %`
}

/** Z menšího počtu e-mailů je podíl náhoda, do rekordů nejde. */
export const RECORD_MIN_SENT = 20

export type RecordRow = { label: string; best: { id: string; name: string; value: string }; worst: { id: string; name: string; value: string } | null }

/** Nejlepší a nejhorší vlna v každé metrice. U odhlášení je nejlepší nejmenší podíl. */
export function waveRecords(waves: { id: string; name: string; stats: WaveStats }[]): RecordRow[] {
  const usable = waves.filter((w) => w.stats.sent >= RECORD_MIN_SENT)
  if (usable.length === 0) return []
  const metrics: { label: string; key: 'clicked' | 'replied' | 'meetings' | 'clients' | 'unsubscribed'; low?: boolean }[] = [
    { label: 'Kliknutí', key: 'clicked' },
    { label: 'Odpovědi', key: 'replied' },
    { label: 'Domluvené schůzky', key: 'meetings' },
    { label: 'Noví klienti', key: 'clients' },
    { label: 'Odhlášení', key: 'unsubscribed', low: true },
  ]
  return metrics.map(({ label, key, low }) => {
    const sorted = [...usable].sort((a, b) => (b.stats[key] / b.stats.sent - a.stats[key] / a.stats.sent) * (low ? -1 : 1))
    const show = (w: (typeof usable)[number]) => ({ id: w.id, name: w.name, value: `${percent(w.stats[key], w.stats.sent)} (${w.stats[key]})` })
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    const same = first.stats[key] / first.stats.sent === last.stats[key] / last.stats.sent
    return { label, best: show(first), worst: same ? null : show(last) }
  })
}

export const WEEKDAYS = ['Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'] as const
