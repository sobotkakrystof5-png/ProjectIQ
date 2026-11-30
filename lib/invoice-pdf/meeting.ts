import 'server-only'
import { FOOTER_MARK, PAGE_BOX, documentStyles, escapeHtml, renderPdf, type PdfBrand } from './render'

/**
 * PDF „Shrnutí schůzky" pro klienta (ZakazIQ Voice, R-167).
 *
 * Vzhled ZakazIQ (logo, Dílky, patička „Vytvořeno v ZakazIQ" na každé stránce):
 * dokument je zároveň vizitka produktu. Jede stejnou cestou jako faktura
 * a předávací dokument: tytéž tokeny, vložená písma, Chromium bez sítě a bez
 * JavaScriptu. Doklad to není, nemá číslo a nic neuzamyká.
 *
 * Obsahuje jen to, co je psané pro klienta: shrnutí, dohody, kroky a otevřené
 * body. Přepis, poznámky „Jen pro mě" ani zmínka o nahrávání v něm nejsou.
 */

export type MeetingPdf = {
  title: string
  /** „30. listopadu 2026 v 14:00" */
  when: string
  /** „45 min", nebo prázdné */
  duration: string
  clientName: string
  /** Kdo schůzku vedl: „Kryštof Sobotka" (+ značka z `brand`). */
  issuerName: string
  summary: string
  agreements: string[]
  mySteps: string[]
  clientSteps: string[]
  openQuestions: string[]
}

export const MEETING_PDF_FOOTER = 'Vytvořeno v ZakazIQ · zakaziq.cz'

const PAGE =
  '@page{size:A4;margin:16mm 17mm 20mm;' +
  '@bottom-left{content:url("' + FOOTER_MARK + '") "  ' + MEETING_PDF_FOOTER + '";' + PAGE_BOX + '}' +
  '@bottom-right{content:"Shrnutí schůzky · strana " counter(page) " z " counter(pages);' + PAGE_BOX + '}}'

const CSS =
  PAGE +
  '*{box-sizing:border-box}' +
  'body[data-app="ws"]{font-family:InvoiceSans,sans-serif;font-size:13px;line-height:1.5;color:rgb(var(--ink));background:rgb(var(--surface));margin:0}' +
  'p{margin:5px 0;white-space:pre-line;overflow-wrap:anywhere}' +
  '.top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:14px;border-bottom:1px solid rgb(var(--navy-100))}' +
  '.logo{display:flex;align-items:center;gap:9px;font-size:17px;font-weight:600;letter-spacing:-.03em}' +
  '.mark{display:grid;grid-template-columns:7px 7px;gap:3px;place-content:center;width:24px;height:24px;border-radius:7px;' +
  'background:linear-gradient(135deg,rgb(var(--navy-600)),rgb(var(--navy-800)))}' +
  '.mark i{width:7px;height:7px;border-radius:2px;background:#fff}' +
  '.kind{font-size:11px;text-transform:uppercase;letter-spacing:.1em;color:rgb(var(--quiet))}' +
  'h1{font-size:28px;letter-spacing:-.03em;line-height:1.15;margin:26px 0 0}' +
  '.meta{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:18px 0 6px;padding:14px 16px;border-radius:14px;background:rgb(var(--navy-50))}' +
  '.meta small{display:block;margin-bottom:3px;font-size:11px;color:rgb(var(--quiet))}' +
  '.meta strong{display:block;font-weight:600;overflow-wrap:anywhere}' +
  '.meta span{display:block;color:rgb(var(--quiet))}' +
  'h2{font-size:12px;margin:26px 0 8px;text-transform:uppercase;letter-spacing:.08em;color:rgb(var(--navy-700))}' +
  '.lead{font-size:14px}' +
  'ul{margin:0;padding:0;list-style:none}' +
  'li{padding:8px 0 8px 20px;border-bottom:1px solid rgb(var(--navy-100));break-inside:avoid;position:relative;overflow-wrap:anywhere}' +
  'li:before{content:"";position:absolute;left:0;top:14px;width:8px;height:8px;border-radius:2px;background:rgb(var(--navy-700))}' +
  'section{break-inside:avoid-page}' +
  '.end{margin-top:26px;color:rgb(var(--quiet))}'

function block(title: string, items: string[]): string {
  if (!items.length) return ''
  return '<section><h2>' + escapeHtml(title) + '</h2><ul>' + items.map((i) => '<li>' + escapeHtml(i) + '</li>').join('') + '</ul></section>'
}

function metaCell(label: string, value: string, extra = ''): string {
  return '<div><small>' + escapeHtml(label) + '</small><strong>' + escapeHtml(value) + '</strong>' + (extra ? '<span>' + escapeHtml(extra) + '</span>' : '') + '</div>'
}

export async function meetingHtml(doc: MeetingPdf, brand: PdfBrand): Promise<string> {
  const author = brand.name ? `${doc.issuerName} · ${brand.name}` : doc.issuerName
  // Hodnoty z AI shrnutí se serializují jen jako escapovaný text, nikdy HTML.
  return (
    '<!doctype html><html lang="cs"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src ' +
    escapeHtml("'none'") +
    '; img-src data:; font-src data:; style-src ' +
    escapeHtml("'unsafe-inline'") +
    '">' +
    '<style>' +
    (await documentStyles(CSS)) +
    '</style></head><body data-app="ws">' +
    '<div class="top"><div class="logo"><span class="mark"><i></i><i></i><i></i><i></i></span>ZakazIQ</div>' +
    '<div class="kind">Shrnutí schůzky</div></div>' +
    '<h1>' + escapeHtml(doc.title) + '</h1>' +
    '<div class="meta">' +
    metaCell('Kdy', doc.when, doc.duration) +
    (doc.clientName ? metaCell('Klient', doc.clientName) : '') +
    metaCell('Připravil', author) +
    '</div>' +
    (doc.summary ? '<section><h2>O čem jsme mluvili</h2><p class="lead">' + escapeHtml(doc.summary) + '</p></section>' : '') +
    block('Na čem jsme se domluvili', doc.agreements) +
    block('Co udělám já', doc.mySteps) +
    block('Co prosím udělejte vy', doc.clientSteps) +
    block('Co zůstává otevřené', doc.openQuestions) +
    '<p class="end">Kdyby něco nesedělo, napište mi a upravíme to.</p>' +
    '</body></html>'
  )
}

export async function renderMeetingPdf(doc: MeetingPdf, brand: PdfBrand): Promise<Buffer> {
  return renderPdf(await meetingHtml(doc, brand))
}
