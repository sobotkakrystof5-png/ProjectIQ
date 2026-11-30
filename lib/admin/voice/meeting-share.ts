import { escapeHtml } from '@/lib/security/html'
import { normalizeContent, type SummaryContent } from '@/lib/admin/client-summary/model'
import type { MeetingSummary } from './meeting-summary'

/**
 * Shrnutí schůzky pro klienta: jedna karta, jeden text, víc cest (R-167 + KP21).
 *
 * Obsah má tvar KP21 (`SummaryContent`: předmět, úvod, čtyři seznamy). Z něj
 * vznikne e-mail s PDF, text pro WhatsApp i zpráva do klientského prostoru.
 * Čistá logika bez databáze a sítě, ať jde testovat zvlášť.
 *
 * Klientovi jde jen to, co je psané pro něj. Poznámky „Jen pro mě" a přepis
 * nejdou nikdy a nikde se nepíše, že se schůzka nahrávala.
 */

const PRAGUE = 'Europe/Prague'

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

/** Nadpisy částí, stejné v e-mailu, PDF, WhatsAppu i v chatu prostoru (KP21). */
export const SECTIONS = {
  agreements: 'Na čem jsme se domluvili',
  mySteps: 'Co udělám já',
  clientSteps: 'Co od vás potřebuji',
  openQuestions: 'Co zůstalo otevřené',
} as const

export const SHARE_SIGNATURE = ['Kryštof Sobotka', 'VIZEON', 'krystof@vizeon.cz']
export const ATTACHMENT_LINE = 'Celé shrnutí schůzky najdete také v příloze jako PDF.'
/** Drobná patička e-mailu: shrnutí je zároveň vizitka ZakazIQ (R-167). */
export const ZAKAZIQ_LINE = 'Vytvořeno v ZakazIQ · zakaziq.cz'
const ZAKAZIQ_URL = 'https://www.zakaziq.cz'

/** Výchozí obsah z AI shrnutí schůzky (bez dalšího volání modelu). */
export function contentFromMeetingSummary(s: MeetingSummary, startedAt: string): SummaryContent {
  return normalizeContent({
    subject: shareSubject(startedAt),
    intro: s.summary,
    agreements: s.agreements,
    mySteps: s.mySteps,
    clientSteps: s.clientSteps,
    openQuestions: s.openQuestions,
    internalNotes: s.internalNotes,
    itemPicks: [],
  })
}

/** Rozepsaný text pro klienta uložený u shrnutí schůzky (`summary.client`). */
export function parseClientDraft(value: unknown): SummaryContent | null {
  if (!value || typeof value !== 'object') return null
  const raw = (value as Record<string, unknown>).client
  if (!raw || typeof raw !== 'object') return null
  return normalizeContent(raw as Record<string, unknown>)
}

const hasLists = (c: SummaryContent) =>
  c.agreements.length + c.mySteps.length + c.clientSteps.length + c.openQuestions.length > 0

type Part = { title: string | null; lines: string[] }

function bodyParts(c: SummaryContent): Part[] {
  const parts: Part[] = [
    {
      title: null,
      lines: [
        hasLists(c)
          ? 'děkuji za schůzku. Posílám stručné shrnutí, na čem jsme se domluvili.'
          : 'děkuji za schůzku. Posílám stručné shrnutí.',
      ],
    },
  ]
  if (c.intro) parts.push({ title: null, lines: [c.intro] })
  for (const key of ['agreements', 'mySteps', 'clientSteps', 'openQuestions'] as const) {
    if (c[key].length) parts.push({ title: SECTIONS[key], lines: c[key] })
  }
  parts.push({ title: null, lines: ['Kdyby cokoli nesedělo, napište mi.'] })
  return parts
}

/** Text zprávy (e-mail i WhatsApp) bez podpisu. */
export function shareMessage(c: SummaryContent): string {
  return [
    'Dobrý den,',
    ...bodyParts(c).map((p) => (p.title ? `${p.title}:\n${p.lines.map((l) => `- ${l}`).join('\n')}` : p.lines.join('\n'))),
  ].join('\n\n')
}

/** Text pro WhatsApp: tatáž zpráva s krátkým podpisem. */
export function whatsappText(c: SummaryContent): string {
  return `${shareMessage(c)}\n\nKryštof`
}

/** E-mail jako prostý text: zpráva, věta o příloze, podpis a patička ZakazIQ. */
export function emailText(c: SummaryContent, withPdf: boolean): string {
  return [shareMessage(c), withPdf ? ATTACHMENT_LINE : '', SHARE_SIGNATURE.join('\n'), `${ZAKAZIQ_LINE} (${ZAKAZIQ_URL})`]
    .filter(Boolean)
    .join('\n\n')
}

// E-mailové klienty CSS proměnné neumí: hodnoty tokenů Dílků jako v `meeting-email.ts`.
const C = { ink: '#0c1a36', quiet: '#4a5878', line: '#dce7f7', navy700: '#23478b', surface: '#ffffff' } as const
const SANS = "'Instrument Sans', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"

/** E-mail jako HTML. Všechen text prochází `escapeHtml`, nic se nevykreslí jako HTML. */
export function emailHtml(c: SummaryContent, withPdf: boolean): string {
  const p = (s: string, style = 'margin:0 0 14px') => `<p style="${style}">${s}</p>`
  const body = bodyParts(c)
    .map((part) =>
      part.title
        ? p(escapeHtml(part.title), 'margin:0 0 6px;font-weight:bold') +
          `<ul style="margin:0 0 14px;padding-left:20px">${part.lines.map((l) => `<li style="margin:0 0 4px">${escapeHtml(l)}</li>`).join('')}</ul>`
        : part.lines
            .join('\n')
            .split(/\n{2,}/)
            .map((para) => p(escapeHtml(para).replace(/\n/g, '<br>')))
            .join(''),
    )
    .join('')
  return `<!doctype html><html lang="cs"><body style="margin:0;padding:24px;background:${C.surface};font-family:${SANS};font-size:15px;line-height:1.55;color:${C.ink}">
<div style="max-width:560px">
${p('Dobrý den,')}
${body}
${withPdf ? p(escapeHtml(ATTACHMENT_LINE), `margin:0 0 14px;color:${C.quiet}`) : ''}
<p style="margin:18px 0 0">${SHARE_SIGNATURE.map(escapeHtml).join('<br>')}</p>
<p style="margin:28px 0 0;padding-top:12px;border-top:1px solid ${C.line};font-size:12px;color:${C.quiet}">Vytvořeno v <a href="${ZAKAZIQ_URL}" style="color:${C.navy700};text-decoration:none;font-weight:bold">ZakazIQ</a> · zakaziq.cz</p>
</div></body></html>`
}

/** Název přílohy: „Shrnuti-schuzky-2026-11-30.pdf" (bez diakritiky a mezer). */
export function pdfFilename(startedAt: string): string {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: PRAGUE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(startedAt))
  return `Shrnuti-schuzky-${d}.pdf`
}

/** „45 min", „1 h 5 min"; prázdné, když délka není známá. */
export function durationLabel(ms: number | null): string {
  if (ms === null) return ''
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** Záznam o odeslání shrnutí e-mailem (u shrnutí schůzky, `summary.shares`). */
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
