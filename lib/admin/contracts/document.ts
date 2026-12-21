import { escapeHtml } from '@/lib/security/html'
import {
  KIND_LABELS,
  fillArticles,
  formatCzDate,
  type ContractArticle,
  type ContractFieldDef,
  type ContractKind,
  type ContractParty,
  type FieldValues,
  type FilledArticle,
} from './model'
import { ROLE_LABELS } from './templates'

/**
 * Smlouva jako dokument (R-205, plán oddíl 5 „Export“): jedna funkce
 * `articles → dokument` pro náhled v editoru, PDF, Word, Markdown, HTML
 * i prostý text, aby se obsah mezi formáty nerozcházel.
 */

export type ContractDocInput = {
  kind: ContractKind
  title: string
  number: string | null
  counterparty: ContractParty
  ourParty: ContractParty | null
  articles: readonly ContractArticle[]
  values: FieldValues
  defs: readonly ContractFieldDef[]
  /** Podepsáno: čas podpisu (ISO) a otisk obsahu. */
  signed?: { at: string; sha256: string } | null
  /** Dodatek ke smlouvě. */
  parent?: { title: string; number: string | null } | null
}

export type ContractDoc = {
  heading: string
  subheading: string | null
  parties: { role: string; party: ContractParty }[]
  articles: FilledArticle[]
  signed: { at: string; sha256: string } | null
}

export function buildContractDoc(input: ContractDocInput): ContractDoc {
  const roles = ROLE_LABELS[input.kind]
  const heading = input.title.trim() || KIND_LABELS[input.kind]
  const sub: string[] = []
  if (input.number) sub.push(`Číslo smlouvy ${input.number}`)
  if (input.parent) sub.push(`Dodatek ke smlouvě ${input.parent.number ?? input.parent.title}`)
  return {
    heading,
    subheading: sub.length > 0 ? sub.join(' · ') : null,
    parties: [
      { role: roles.them, party: input.counterparty },
      { role: roles.us, party: input.ourParty ?? { name: '', ico: '', dic: '', address: '', representative: '', email: '' } },
    ],
    articles: fillArticles(input.articles, input.values, input.defs),
    signed: input.signed ?? null,
  }
}

/** Řádky strany: jméno, sídlo, IČO, DIČ, zastoupení, e-mail, zápis. Prázdné vynechá. */
export function partyLines(p: ContractParty): string[] {
  return [
    p.name || '[DOPLNIT]',
    p.address ? `sídlo: ${p.address}` : 'sídlo: [DOPLNIT]',
    p.ico ? `IČO: ${p.ico}` : '',
    p.dic ? `DIČ: ${p.dic}` : '',
    p.representative ? `zastoupení: ${p.representative}` : '',
    p.email ? `e-mail: ${p.email}` : '',
    p.registry ? p.registry : '',
  ].filter(Boolean)
}

/** Datum a čas podpisu česky, pražský čas. */
export function formatSignedAt(isoValue: string): string {
  const d = new Date(isoValue)
  if (Number.isNaN(d.getTime())) return isoValue
  const date = d.toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' })
  const time = d.toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit' })
  return `${date} v ${time}`
}

export function toMarkdown(doc: ContractDoc): string {
  const out: string[] = [`# ${doc.heading}`]
  if (doc.subheading) out.push('', `_${doc.subheading}_`)
  out.push('', '## Smluvní strany')
  for (const { role, party } of doc.parties) {
    out.push('', `**${role}**`, '', ...partyLines(party).map((l) => `${l}  `))
  }
  for (const a of doc.articles) {
    out.push('', `## ${a.number}. ${a.title}`, '', a.body)
  }
  out.push('', '## Podpisy', '')
  for (const { role, party } of doc.parties) out.push(`${role}: ${party.name || '[DOPLNIT]'}  `)
  if (doc.signed) out.push('', `Elektronicky podepsáno ${formatSignedAt(doc.signed.at)}. Otisk obsahu SHA-256: ${doc.signed.sha256}`)
  return out.join('\n').trim() + '\n'
}

export function toPlainText(doc: ContractDoc): string {
  const out: string[] = [doc.heading.toUpperCase()]
  if (doc.subheading) out.push(doc.subheading)
  out.push('', 'SMLUVNÍ STRANY')
  for (const { role, party } of doc.parties) out.push('', `${role}:`, ...partyLines(party).map((l) => `  ${l}`))
  for (const a of doc.articles) out.push('', `${a.number}. ${a.title.toUpperCase()}`, '', a.body)
  out.push('', 'PODPISY', '')
  for (const { role, party } of doc.parties) out.push(`${role}: ${party.name || '[DOPLNIT]'}`)
  if (doc.signed) out.push('', `Elektronicky podepsáno ${formatSignedAt(doc.signed.at)}.`, `Otisk obsahu SHA-256: ${doc.signed.sha256}`)
  return out.join('\n').trim() + '\n'
}

const paragraphs = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')

/**
 * Tělo dokumentu jako HTML (bez `<html>`). Všechno je escapované text —
 * obsah smlouvy píše člověk nebo AI, nikdy se nevykreslí jako HTML.
 * `signatureSvg` vkládá jen server do PDF (vyčištěné SVG z `signature.ts`).
 */
export function toHtmlBody(doc: ContractDoc, opts: { signatureSvg?: string | null; draft?: boolean } = {}): string {
  const parties = doc.parties
    .map(
      ({ role, party }) =>
        `<section class="party"><small>${escapeHtml(role)}</small>` +
        partyLines(party)
          .map((l, i) => (i === 0 ? `<strong>${escapeHtml(l)}</strong>` : `<span>${escapeHtml(l)}</span>`))
          .join('') +
        '</section>',
    )
    .join('')
  const articles = doc.articles
    .map((a) => `<article><h2>${a.number}. ${escapeHtml(a.title)}</h2>${paragraphs(a.body)}</article>`)
    .join('')
  const signBoxes = doc.parties
    .map(({ role, party }, i) => {
      const ours = i === 1
      const mark = ours && opts.signatureSvg ? `<div class="sig">${opts.signatureSvg}</div>` : '<div class="sig empty"></div>'
      const when = ours && doc.signed ? `<span>${escapeHtml(formatSignedAt(doc.signed.at))}</span>` : '<span>Datum:</span>'
      return `<section class="signbox">${mark}<strong>${escapeHtml(party.name || role)}</strong><small>${escapeHtml(role)}</small>${when}</section>`
    })
    .join('')
  return (
    (opts.draft ? '<div class="draft-mark">Koncept, není podepsaný</div>' : '') +
    `<header class="doc-head"><h1>${escapeHtml(doc.heading)}</h1>` +
    (doc.subheading ? `<p class="sub">${escapeHtml(doc.subheading)}</p>` : '') +
    '</header>' +
    `<div class="parties">${parties}</div>` +
    articles +
    `<div class="signs">${signBoxes}</div>` +
    (doc.signed
      ? `<p class="proof">Elektronicky podepsáno ${escapeHtml(formatSignedAt(doc.signed.at))}. Otisk obsahu SHA-256: <span class="mono">${escapeHtml(doc.signed.sha256)}</span></p>`
      : '')
  )
}

/** Samostatné HTML pro export (bez písem Dílků, jednoduchý tisknutelný styl). */
export function toStandaloneHtml(doc: ContractDoc): string {
  const css =
    'body{font-family:Georgia,serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1a2233;line-height:1.55}' +
    'h1{font-size:1.8rem;margin:0}.sub{color:#5a6478}.parties{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem;margin:1.5rem 0}' +
    '.party small,.signbox small{display:block;color:#5a6478;text-transform:uppercase;font-size:.75rem;letter-spacing:.06em}' +
    '.party strong,.party span{display:block}h2{font-size:1.05rem;margin:1.6rem 0 .4rem}.signs{display:grid;grid-template-columns:1fr 1fr;gap:2rem;margin-top:3rem}' +
    '.signbox{border-top:1px solid #1a2233;padding-top:.5rem}.signbox strong,.signbox span{display:block}.sig{height:3.5rem}.proof{font-size:.8rem;color:#5a6478;margin-top:2rem}' +
    '.mono{font-family:monospace;word-break:break-all}.draft-mark{color:#a14b00;font-weight:bold}'
  return (
    '<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>' +
    escapeHtml(doc.heading) +
    '</title><style>' +
    css +
    '</style></head><body>' +
    toHtmlBody(doc) +
    '</body></html>'
  )
}

/** Název souboru pro stažení: „smlouva-o-dilo-firma-s2026001.pdf“. */
export function exportFilename(doc: Pick<ContractDoc, 'heading'>, number: string | null, ext: string): string {
  const base = `${doc.heading}${number ? ` ${number}` : ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return `${base || 'smlouva'}.${ext}`
}

export { formatCzDate }
