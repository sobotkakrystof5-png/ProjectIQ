import 'server-only'
import { documentStyles, escapeHtml, renderPdf } from './render'
import { isAgreement, STATUS_SHORT, type WorkItem } from '@/lib/process/model'

/**
 * PDF „Co jsme si domluvili" (KP19, D-K25): položky Procesu potvrzené oběma
 * stranami, s tím, kdo je navrhl a kdo potvrdil, kdy a v jakém jsou stavu.
 * Stejná cesta jako předávací dokument a faktura (lib/invoice-pdf/render.ts):
 * Chromium bez sítě a bez JavaScriptu, všechny hodnoty jako escapovaný text.
 * Není to smlouva ani daňový doklad, jen soupis dohod z klientského prostoru.
 */

export type AgreementsPdf = {
  projectName: string
  clientName: string
  studioName: string
  /** Kdy dokument vznikl, YYYY-MM-DD v Praze. */
  generatedOn: string
  items: WorkItem[]
}

const CSS =
  '@page{size:A4;margin:18mm}*{box-sizing:border-box}' +
  'body[data-app="ws"]{font-family:InvoiceSans,sans-serif;font-size:13px;color:rgb(var(--ink));background:rgb(var(--surface))}' +
  'h1{font-size:28px;letter-spacing:-.03em;margin:0}' +
  'p{margin:5px 0;white-space:pre-line;overflow-wrap:anywhere}' +
  '.brand{display:flex;align-items:center;gap:16px;border-bottom:2px solid rgb(var(--navy-100));padding-bottom:16px}' +
  '.tiles{display:grid;grid-template-columns:12px 12px;gap:4px}.tiles i{height:12px;border-radius:3px;background:rgb(var(--navy-700))}' +
  'small{display:block;margin-bottom:4px;color:rgb(var(--quiet))}' +
  '.numbers{font-family:InvoiceMono,monospace}' +
  '.meta{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin:20px 0}' +
  'ol{margin:0;padding:0;list-style:none;counter-reset:a}' +
  'li{padding:12px 0;border-bottom:1px solid rgb(var(--navy-100));break-inside:avoid;counter-increment:a}' +
  'li strong::before{content:counter(a) ". "}' +
  'li .who{color:rgb(var(--quiet));font-size:12px;margin-top:4px}' +
  '.state{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;background:rgb(var(--navy-50));font-size:11px}' +
  '.foot{margin-top:20px;font-size:12px;color:rgb(var(--quiet))}'

const DATE = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' })

function isoDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return y && m && d ? `${d}. ${m}. ${y}` : iso
}

const side = (s: 'client' | 'admin', name: string | null, clientName: string, studio: string) =>
  s === 'admin' ? studio : name ? `${name} (${clientName})` : clientName

export async function agreementsHtml(doc: AgreementsPdf): Promise<string> {
  const items = doc.items.filter(isAgreement).sort((a, b) => (a.confirmedAt ?? '').localeCompare(b.confirmedAt ?? ''))
  const rows = items
    .map(
      (w) =>
        '<li><p><strong>' +
        escapeHtml(w.body) +
        '</strong><span class="state">' +
        escapeHtml(STATUS_SHORT[w.status]) +
        '</span></p>' +
        '<p class="who">Navrhl: ' +
        escapeHtml(side(w.proposedBy, w.proposedByName, doc.clientName, doc.studioName)) +
        ', ' +
        escapeHtml(DATE.format(new Date(w.proposedAt))) +
        ' · Potvrdil: ' +
        escapeHtml(side(w.confirmedBy ?? 'admin', w.confirmedByName, doc.clientName, doc.studioName)) +
        ', ' +
        escapeHtml(w.confirmedAt ? DATE.format(new Date(w.confirmedAt)) : '') +
        (w.reason && (w.status === 'postponed' || w.status === 'declined') ? ' · Důvod: ' + escapeHtml(w.reason) : '') +
        '</p></li>',
    )
    .join('')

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
    '<div class="brand"><div class="tiles"><i></i><i></i><i></i><i></i></div>' +
    '<div><small>' +
    escapeHtml(doc.studioName) +
    '</small><h1>Co jsme si domluvili</h1></div></div>' +
    '<div class="meta"><section><small>Zakázka</small><strong>' +
    escapeHtml(doc.projectName) +
    '</strong><p>' +
    escapeHtml(doc.clientName) +
    '</p></section>' +
    '<section><small>Stav k</small><p class="numbers">' +
    escapeHtml(isoDay(doc.generatedOn)) +
    '</p><p>Dohod: ' +
    items.length +
    '</p></section></div>' +
    (items.length ? '<ol>' + rows + '</ol>' : '<p>Zatím žádná dohoda.</p>') +
    '<p class="foot">Dohoda je položka z klientského prostoru ZakazIQ, kterou potvrdily obě strany. Text je opsaný tak, jak byl navržený.</p>' +
    '</body></html>'
  )
}

export async function renderAgreementsPdf(doc: AgreementsPdf): Promise<Buffer> {
  return renderPdf(await agreementsHtml(doc))
}

/** Název souboru jen z bezpečných znaků. */
export function agreementsFilename(projectName: string): string {
  const slug = projectName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^0-9A-Za-z]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase()
  return `dohody-${slug || 'zakazka'}.pdf`
}
