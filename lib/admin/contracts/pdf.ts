import 'server-only'
import { escapeHtml, renderPdf, vizeonLogo, vizeonStyles, VIZEON_PAGE_BOX } from '@/lib/invoice-pdf/render'
import { toHtmlBody, type ContractDoc } from './document'

/**
 * PDF smlouvy (R-205). Stejná cesta jako faktura a předávací dokument:
 * značka VIZEON (R-221), vložená písma, Chromium bez sítě a bez JavaScriptu.
 * Koncept nese nápis „Koncept, není podepsaný“; podepsaná verze má SVG
 * podpisu (vyčištěné v `signature.ts`), datum, čas a otisk obsahu.
 */

const CSS =
  '@page{size:A4;margin:20mm 18mm 22mm}' +
  '@page{@bottom-right{content:"Strana " counter(page) " z " counter(pages);' + VIZEON_PAGE_BOX + '}}' +
  '*{box-sizing:border-box}' +
  'body[data-app="ws"]{font-family:InvoiceSans,sans-serif;font-size:12.5px;line-height:1.55;color:rgb(var(--ink));background:#fff}' +
  '.doc-head{position:relative;border-bottom:1px solid rgb(var(--navy-100));padding-bottom:16px;margin-bottom:22px}' +
  '.doc-head::after{content:"";position:absolute;left:0;bottom:-4px;width:7px;height:7px;background:rgb(var(--vz-orange))}' +
  '.vz-logo{display:block;height:34px;margin:0 0 24px -2px}' +
  'h1{font-size:32px;line-height:1.08;margin:0}' +
  '.sub{margin:4px 0 0;color:rgb(var(--quiet))}' +
  '.parties{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:0 0 18px}' +
  '.party small,.signbox small{display:block;font-size:11px;color:rgb(var(--quiet));margin-bottom:3px}' +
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
  // Nápis konceptu tiskne DRAFT_PAGE na každou stranu, v textu by se opakoval.
  '.draft-mark{display:none}'

/** „Koncept, není podepsaný“ do horního okraje každé strany. */
const DRAFT_PAGE =
  '@page{@top-right{content:"Koncept, není podepsaný";font-family:VizeonSans,InvoiceSans,sans-serif;font-size:9.5px;font-weight:600;color:rgb(161 75 0)}}'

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
    (await vizeonStyles(CSS + (opts.draft ? DRAFT_PAGE : ''))) +
    '</style></head><body data-app="ws"><img class="vz-logo" alt="VIZEON" src="' +
    (await vizeonLogo()) +
    '">' +
    toHtmlBody(doc, opts) +
    '</body></html>'
  )
}

export async function renderContractPdf(doc: ContractDoc, opts: { signatureSvg?: string | null; draft?: boolean } = {}): Promise<Buffer> {
  return renderPdf(await contractHtml(doc, opts))
}
