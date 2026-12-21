import 'server-only'
import { documentStyles, escapeHtml, renderPdf } from '@/lib/invoice-pdf/render'
import { toHtmlBody, type ContractDoc } from './document'

/**
 * PDF smlouvy (R-205). Stejná cesta jako faktura a předávací dokument:
 * tokeny Dílků, vložená písma, Chromium bez sítě a bez JavaScriptu.
 * Koncept nese nápis „Koncept, není podepsaný“; podepsaná verze má SVG
 * podpisu (vyčištěné v `signature.ts`), datum, čas a otisk obsahu.
 */

const CSS =
  '@page{size:A4;margin:20mm 18mm 22mm}' +
  '@page{@bottom-right{content:"Strana " counter(page) " z " counter(pages);font-family:InvoiceSans,sans-serif;font-size:8.5px;color:rgb(74 88 120)}}' +
  '*{box-sizing:border-box}' +
  'body[data-app="ws"]{font-family:InvoiceSans,sans-serif;font-size:12.5px;line-height:1.55;color:rgb(var(--ink));background:#fff}' +
  '.doc-head{border-bottom:2px solid rgb(var(--navy-100));padding-bottom:12px;margin-bottom:16px}' +
  'h1{font-size:24px;letter-spacing:-.02em;margin:0}' +
  '.sub{margin:4px 0 0;color:rgb(var(--quiet))}' +
  '.parties{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:0 0 18px}' +
  '.party small,.signbox small{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:rgb(var(--quiet));margin-bottom:3px}' +
  '.party strong,.party span{display:block;overflow-wrap:anywhere}' +
  'article{break-inside:auto}' +
  'h2{font-size:13.5px;margin:16px 0 4px;break-after:avoid}' +
  'p{margin:4px 0;overflow-wrap:anywhere}' +
  '.signs{display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:36px;break-inside:avoid}' +
  '.signbox{border-top:1px solid rgb(var(--ink));padding-top:6px}' +
  '.signbox strong,.signbox span{display:block}' +
  '.sig{height:64px;display:flex;align-items:flex-end}' +
  '.sig svg{max-height:60px;max-width:220px}' +
  '.proof{margin-top:18px;font-size:10px;color:rgb(var(--quiet))}' +
  '.mono{font-family:InvoiceMono,monospace;word-break:break-all}' +
  '.draft-mark{position:fixed;top:-12mm;right:0;font-size:10px;font-weight:600;color:rgb(161 75 0);letter-spacing:.06em;text-transform:uppercase}'

export async function contractHtml(doc: ContractDoc, opts: { signatureSvg?: string | null; draft?: boolean } = {}): Promise<string> {
  return (
    '<!doctype html><html lang="cs"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src ' +
    escapeHtml("'none'") +
    '; img-src data:; font-src data:; style-src ' +
    escapeHtml("'unsafe-inline'") +
    '">' +
    '<title>' +
    escapeHtml(doc.heading) +
    '</title><style>' +
    (await documentStyles(CSS)) +
    '</style></head><body data-app="ws">' +
    toHtmlBody(doc, opts) +
    '</body></html>'
  )
}

export async function renderContractPdf(doc: ContractDoc, opts: { signatureSvg?: string | null; draft?: boolean } = {}): Promise<Buffer> {
  return renderPdf(await contractHtml(doc, opts))
}
