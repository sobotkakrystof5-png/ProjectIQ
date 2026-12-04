import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { readFormDataLimited } from '@/lib/security/request-body'
import { COLD_FIELDS, type ColumnMapping } from '@/lib/admin/cold/columns'
import { COLD_IMPORT_MAX_BYTES, commitColdImport, previewColdImport, type ImportInput } from '@/lib/admin/cold/import'
import { isMissingSchema } from '@/lib/admin/contact-sync'

/**
 * Import seznamu firem pro cold calling (R-179, CC01). Soubor může mít až 2 MB,
 * server action má strop 1 MB (Z4 F5), proto route. `?nahled=1` jen ukáže,
 * co se stane; bez něj se seznam zapíše. `proxy.ts` na `/api` nesahá, takže
 * přihlášení a shodný `Origin` jsou tady jediná ochrana.
 */

export const runtime = 'nodejs'

const mappingSchema = z.object(
  Object.fromEntries(COLD_FIELDS.map((f) => [f, z.number().int().min(0).max(200).nullable()])) as Record<
    (typeof COLD_FIELDS)[number],
    z.ZodNullable<z.ZodNumber>
  >,
)

const fieldsSchema = z.object({
  text: z.string().max(COLD_IMPORT_MAX_BYTES).optional(),
  listName: z.string().trim().max(120).optional(),
  defaultIndustry: z.string().trim().max(80).optional(),
  hasHeader: z.enum(['1', '0', '']).optional(),
  mapping: z.string().max(2000).optional(),
})

const field = (form: FormData, name: string): string | undefined => {
  const v = form.get(name)
  return typeof v === 'string' ? v : undefined
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')

  const body = await readFormDataLimited(req, COLD_IMPORT_MAX_BYTES + 64 * 1024)
  if (!body.ok) {
    return body.reason === 'too-large'
      ? chatFail(413, 'Soubor je moc velký. Najednou jde nahrát nejvýš 2 MB.')
      : chatFail(400, 'Nepodařilo se přečíst formulář.')
  }
  const form = body.form
  const parsed = fieldsSchema.safeParse({
    text: field(form, 'text'),
    listName: field(form, 'listName'),
    defaultIndustry: field(form, 'defaultIndustry'),
    hasHeader: field(form, 'hasHeader'),
    mapping: field(form, 'mapping'),
  })
  if (!parsed.success) return chatFail(400, 'Něco v údajích nesedí. Zkuste to prosím znovu.')

  let mapping: ColumnMapping | null = null
  if (parsed.data.mapping) {
    let raw: unknown
    try {
      raw = JSON.parse(parsed.data.mapping)
    } catch {
      return chatFail(400, 'Přiřazení sloupců nesedí. Zkuste to prosím znovu.')
    }
    const m = mappingSchema.safeParse(raw)
    if (!m.success) return chatFail(400, 'Přiřazení sloupců nesedí. Zkuste to prosím znovu.')
    mapping = m.data
  }

  const file = form.get('file')
  let bytes: Uint8Array
  let fileName: string | null = null
  if (file instanceof File && file.size > 0) {
    if (file.size > COLD_IMPORT_MAX_BYTES) return chatFail(413, 'Soubor je moc velký. Najednou jde nahrát nejvýš 2 MB.')
    if (!/\.(csv|txt|tsv)$/i.test(file.name)) {
      return chatFail(400, 'Nahrajte prosím soubor CSV. Z Excelu ho uložíte přes Soubor › Uložit jako › CSV.')
    }
    bytes = new Uint8Array(await file.arrayBuffer())
    fileName = file.name
  } else if (parsed.data.text && parsed.data.text.trim() !== '') {
    bytes = new TextEncoder().encode(parsed.data.text)
  } else {
    return chatFail(400, 'Vyberte soubor, nebo vložte tabulku.')
  }

  const input: ImportInput = {
    bytes,
    fileName,
    hasHeader: parsed.data.hasHeader === '1' ? true : parsed.data.hasHeader === '0' ? false : null,
    mapping,
    listName: parsed.data.listName || null,
    defaultIndustry: parsed.data.defaultIndustry || null,
  }

  try {
    if (req.nextUrl.searchParams.get('nahled') === '1') {
      const res = await previewColdImport(input)
      return res.ok ? NextResponse.json({ success: true, preview: res.preview }) : chatFail(400, res.error)
    }
    const res = await commitColdImport(input)
    if (!res.ok) return chatFail(400, res.error)
    revalidatePath('/dashboard/cold-calling')
    return NextResponse.json({ success: true, listId: res.listId, imported: res.imported, skipped: res.skipped, listName: res.listName })
  } catch (err) {
    if (isMissingSchema(err)) return chatFail(503, 'Cold calling ještě nemá v databázi své tabulky.')
    // Jen kód: text chyby Postgresu může nést telefon z řádku (`Key (phone)=…`).
    console.error('[cold-calling] import selhal:', (err as { code?: string })?.code ?? (err instanceof Error ? err.name : 'unknown'))
    return chatFail(500, 'Nepodařilo se nahrát seznam. Zkuste to prosím znovu.')
  }
}
