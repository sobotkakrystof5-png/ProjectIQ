import { escapeHtml } from '@/lib/security/html'
import type { MeetingSummary } from './meeting-summary'

/**
 * ZakazIQ Voice — schůzky: shrnutí pro klienta (e-mail, WhatsApp, PDF).
 *
 * Čistá logika bez databáze a bez sítě, ať jde testovat zvlášť. Klientovi jde
 * jen to, co je psané pro něj: shrnutí, dohody a kroky. Poznámky „Jen pro mě“
 * (`internalNotes`) a přepis se neposílají nikdy, v žádném kanálu.
 *
 * Text zprávy je výchozí návrh, který Kryštof před odesláním vidí a upraví.
 * Podpis a věta o příloze se přidávají až při odeslání e-mailu, takže stejný
 * text jde beze změny zkopírovat i do WhatsAppu.
 */

const PRAGUE = 'Europe/Prague'

/**
 * Pod tolik slov se shrnutí samo nedělá: přepis s pár slovy je výpadek
 * nahrávání a model by jen napsal, že z něj shrnutí udělat nejde.
 */
export const MIN_AUTO_SUMMARY_WORDS = 20
/** Jak dlouho po konci schůzky ukazovat „Shrnutí se připravuje" (po výpadku přestane). */
export const AUTO_SUMMARY_WINDOW_MS = 10 * 60_000

/** „30. listopadu 2026" */
export function meetingDay(startedAt: string): string {
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(startedAt))
}

/** „30. 11. 2026" */
export function meetingDayShort(startedAt: string): string {
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(startedAt))
}

/** „30. listopadu 2026 v 14:00" */
export function meetingDateTime(startedAt: string): string {
  const time = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, hour: 'numeric', minute: '2-digit' }).format(new Date(startedAt))
  return `${meetingDay(startedAt)} v ${time}`
}

export function shareSubject(startedAt: string): string {
  return `Shrnutí naší schůzky ${meetingDayShort(startedAt)}`
}

export const SHARE_SIGNATURE = ['Kryštof Sobotka', 'VIZEON', 'krystof@vizeon.cz']
export const ATTACHMENT_LINE = 'Celé shrnutí schůzky najdete také v příloze jako PDF.'
/** Drobná patička e-mailu: shrnutí je zároveň vizitka ZakazIQ (R-167). */
export const ZAKAZIQ_LINE = 'Vytvořeno v ZakazIQ · zakaziq.cz'
const ZAKAZIQ_URL = 'https://www.zakaziq.cz'

const section = (title: string, items: string[]): string =>
  items.length ? `${title}:\n${items.map((i) => `- ${i}`).join('\n')}` : ''

/**
 * Výchozí text zprávy klientovi. Bez podpisu a bez věty o příloze (viz výše).
 * Kroky už model píše ve správné osobě: moje v 1. osobě, klientovy s vykáním.
 */
export function shareMessage(summary: MeetingSummary): string {
  const hasContent =
    summary.agreements.length + summary.mySteps.length + summary.clientSteps.length + summary.openQuestions.length > 0
  return [
    'Dobrý den,',
    hasContent
      ? 'děkuji za schůzku. Posílám stručné shrnutí, na čem jsme se domluvili.'
      : 'děkuji za schůzku. Posílám stručné shrnutí.',
    summary.summary,
    section('Na čem jsme se domluvili', summary.agreements),
    section('Co udělám já', summary.mySteps),
    section('Co prosím udělejte vy', summary.clientSteps),
    section('Co zůstává otevřené', summary.openQuestions),
    'Kdyby cokoli nesedělo, napište mi.',
  ]
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n')
}

/** Text pro WhatsApp: tatáž zpráva, jen s krátkým podpisem. */
export function whatsappText(body: string): string {
  return `${body.trim()}\n\nKryštof`
}

/** E-mail: text zprávy + věta o příloze + podpis. */
export function emailText(body: string, withPdf: boolean): string {
  return [body.trim(), withPdf ? ATTACHMENT_LINE : '', SHARE_SIGNATURE.join('\n'), `${ZAKAZIQ_LINE} (${ZAKAZIQ_URL})`]
    .filter(Boolean)
    .join('\n\n')
}

// E-mailové klienty CSS proměnné neumí: hodnoty tokenů Dílků jako v `meeting-email.ts`.
const C = { ink: '#0c1a36', quiet: '#4a5878', line: '#dce7f7', navy700: '#23478b', surface: '#ffffff' } as const
const SANS = "'Instrument Sans', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"

/**
 * Text zprávy do HTML. Odstavce jsou oddělené prázdným řádkem; řádky začínající
 * „- " jsou odrážky a řádek před nimi končící dvojtečkou je jejich nadpis.
 * Všechno prochází `escapeHtml`, nic z textu se nevykreslí jako HTML.
 */
export function bodyToHtml(body: string): string {
  type Group = { type: 'p'; lines: string[]; closed?: boolean } | { type: 'ul'; items: string[] }
  const groups: Group[] = []
  for (const block of body.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/)) {
    for (const raw of block.split('\n')) {
      const line = raw.trimEnd()
      const last = groups[groups.length - 1]
      if (/^-\s+/.test(line)) {
        const item = line.replace(/^-\s+/, '')
        if (last?.type === 'ul') last.items.push(item)
        else groups.push({ type: 'ul', items: [item] })
      } else if (last?.type === 'p' && last.lines.length > 0 && !last.closed) {
        last.lines.push(line)
      } else {
        groups.push({ type: 'p', lines: [line] })
      }
    }
    // Prázdný řádek ukončí odstavec.
    const last = groups[groups.length - 1]
    if (last?.type === 'p') last.closed = true
  }
  return groups
    .map((g, i) => {
      if (g.type === 'ul') {
        return `<ul style="margin:0 0 14px;padding-left:20px">${g.items.map((it) => `<li style="margin:0 0 4px">${escapeHtml(it)}</li>`).join('')}</ul>`
      }
      const heading = g.lines.length === 1 && g.lines[0].endsWith(':') && groups[i + 1]?.type === 'ul'
      const style = heading ? 'margin:0 0 6px;font-weight:bold' : 'margin:0 0 14px'
      return `<p style="${style}">${g.lines.map(escapeHtml).join('<br>')}</p>`
    })
    .join('')
}

export function emailHtml(body: string, withPdf: boolean): string {
  const signature = SHARE_SIGNATURE.map(escapeHtml).join('<br>')
  return `<!doctype html><html lang="cs"><body style="margin:0;padding:24px;background:${C.surface};font-family:${SANS};font-size:15px;line-height:1.55;color:${C.ink}">
<div style="max-width:560px">
${bodyToHtml(body)}
${withPdf ? `<p style="margin:0 0 14px;color:${C.quiet}">${escapeHtml(ATTACHMENT_LINE)}</p>` : ''}
<p style="margin:18px 0 0">${signature}</p>
<p style="margin:28px 0 0;padding-top:12px;border-top:1px solid ${C.line};font-size:12px;color:${C.quiet}">Vytvořeno v <a href="${ZAKAZIQ_URL}" style="color:${C.navy700};text-decoration:none;font-weight:bold">ZakazIQ</a> · zakaziq.cz</p>
</div></body></html>`
}

/** Název přílohy: „Shrnuti-schuzky-2026-11-30.pdf" (bez diakritiky a mezer). */
export function pdfFilename(startedAt: string): string {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: PRAGUE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(startedAt))
  return `Shrnuti-schuzky-${d}.pdf`
}

/** Záznam o odeslání shrnutí klientovi (uložený u shrnutí, `summary.shares`). */
export interface MeetingShare {
  at: string
  to: string
  pdf: boolean
}

export function parseShares(value: unknown): MeetingShare[] {
  if (!value || typeof value !== 'object') return []
  const raw = (value as Record<string, unknown>).shares
  if (!Array.isArray(raw)) return []
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
    .map((s) => ({ at: String(s.at ?? ''), to: String(s.to ?? ''), pdf: s.pdf === true }))
    .filter((s) => s.at && s.to)
    .slice(-20)
}

/** „45 min", „1 h 5 min"; prázdné, když délka není známá. */
export function durationLabel(ms: number | null): string {
  if (ms === null) return ''
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}
