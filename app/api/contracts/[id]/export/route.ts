import { NextRequest, NextResponse } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { loadContract, loadContractVersion } from '@/lib/admin/contracts/store'
import { buildContractDoc, exportFilename, toMarkdown, toPlainText, toStandaloneHtml } from '@/lib/admin/contracts/document'
import { signedPdfBytes } from '@/lib/admin/contracts/sign'

/**
 * Export smlouvy (R-205, D-SM10): PDF, Word, Markdown, HTML a prostý text
 * z jednoho dokumentu (`document.ts`). Podepsaná verze v PDF je vždy ta
 * uložená při podpisu, ne nově vyrobená. `proxy.ts` `/api` nehlídá, takže
 * přihlášení se kontroluje tady — smlouva nese údaje klienta.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FORMATS = ['pdf', 'docx', 'md', 'html', 'txt'] as const
type Format = (typeof FORMATS)[number]

const MIME: Record<Format, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  md: 'text/markdown; charset=utf-8',
  html: 'text/html; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
}

function fileResponse(body: Uint8Array | string, format: Format, filename: string, inline: boolean): NextResponse {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      'Content-Type': MIME[format],
      'Content-Length': String(bytes.byteLength),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      // Stažené HTML se nesmí spustit jako stránka aplikace.
      ...(format === 'html' ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}),
    },
  })
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!(await getAdminSession())) return new NextResponse('Neautorizovaný přístup', { status: 401 })
  if (!UUID.test(id)) return new NextResponse('Nenalezeno', { status: 404 })

  const url = req.nextUrl
  const format = (FORMATS as readonly string[]).includes(url.searchParams.get('format') ?? '') ? (url.searchParams.get('format') as Format) : 'pdf'
  const versionParam = url.searchParams.get('verze')
  const inline = url.searchParams.get('zobrazit') === '1'

  const contract = await loadContract(id)
  if (!contract) return new NextResponse('Nenalezeno', { status: 404 })

  const version =
    versionParam && UUID.test(versionParam) ? await loadContractVersion(id, versionParam) : contract.current
  if (!version) return new NextResponse('Smlouva nemá žádnou verzi', { status: 404 })

  const isSigned = Boolean(version.contentSha256)
  const doc = buildContractDoc({
    kind: contract.kind,
    title: contract.title,
    number: contract.number,
    counterparty: contract.counterparty,
    ourParty: contract.ourParty,
    articles: version.articles,
    values: version.values,
    defs: contract.fieldDefs,
    parent: contract.parent,
    signed: isSigned && contract.signedAt ? { at: contract.signedAt, sha256: version.contentSha256! } : null,
  })

  try {
    switch (format) {
      case 'md':
        return fileResponse(toMarkdown(doc), format, exportFilename(doc, contract.number, 'md'), false)
      case 'txt':
        return fileResponse(toPlainText(doc), format, exportFilename(doc, contract.number, 'txt'), false)
      case 'html':
        return fileResponse(toStandaloneHtml(doc), format, exportFilename(doc, contract.number, 'html'), false)
      case 'docx': {
        const { contractDocx } = await import('@/lib/admin/contracts/docx')
        return fileResponse(await contractDocx(doc), format, exportFilename(doc, contract.number, 'docx'), false)
      }
      case 'pdf': {
        if (isSigned) {
          const stored = await signedPdfBytes(contract.id, version.id)
          if (stored) return fileResponse(stored, format, exportFilename(doc, contract.number, 'pdf'), inline)
        }
        const { renderContractPdf } = await import('@/lib/admin/contracts/pdf')
        const pdf = await renderContractPdf(doc, { draft: contract.status === 'draft' })
        return fileResponse(pdf, format, exportFilename(doc, contract.number, 'pdf'), inline)
      }
    }
  } catch (err) {
    console.error('[smlouvy] export selhal:', format, (err as Error)?.message ?? err)
    return new NextResponse('Export se nepodařil, zkuste to za chvíli znovu.', { status: 503 })
  }
}
