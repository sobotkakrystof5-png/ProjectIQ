import path from 'node:path'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { verifyCronSecret } from '@/lib/api-auth'
import type { LaunchBrowser } from '@/lib/chromium/local'
import { printPdf, runInChromiumSlot } from '@/lib/invoice-pdf/render'
import { SnapshotError, takeSnapshots } from '@/lib/project-media/snapshot'

// Jediná funkce s Chromiem (DECISIONS #122). Volá ji jen vlastní server přes
// `lib/chromium/remote.ts`; bez `CRON_SECRET` vrací 401.
//
// `maxDuration` je schválně jiné než všude jinde: Vercel slučuje do jedné funkce
// routy se stejným nastavením a 70 MB Chromia by se vrátilo i do nich.
export const maxDuration = 90
export const dynamic = 'force-dynamic'

const jobSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pdf'), html: z.string().min(1).max(4_000_000) }),
  z.object({ kind: z.literal('snapshot'), url: z.string().min(1).max(2000) }),
])

// Rozbaluje se jednou: dva souběžné požadavky jinak jeden binárku ještě píšou
// a druhý ji už spouští (ETXTBSY, 2027-01-01).
let binary: Promise<string> | null = null

const launch: LaunchBrowser = async (args = []) => {
  const puppeteer = (await import('puppeteer-core')).default
  const chromium = (await import('@sparticuz/chromium')).default
  binary ??= chromium.executablePath(path.join(process.cwd(), 'node_modules/@sparticuz/chromium/bin')).catch((err: unknown) => {
    binary = null
    throw err
  })
  return puppeteer.launch({ executablePath: await binary, args: [...chromium.args, ...args], headless: true })
}

export async function POST(req: NextRequest) {
  if (!verifyCronSecret(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = jobSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  const job = parsed.data
  try {
    if (job.kind === 'pdf') {
      const pdf = await runInChromiumSlot(() => printPdf(job.html, launch))
      return new NextResponse(new Uint8Array(pdf), { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' } })
    }
    const shots = await runInChromiumSlot(() => takeSnapshots(job.url, { launch }))
    return NextResponse.json({ shots: shots.map((s) => ({ ...s, bytes: s.bytes.toString('base64') })) })
  } catch (err) {
    if (err instanceof SnapshotError) {
      return NextResponse.json({ snapshotError: { code: err.code, message: err.message, detail: err.detail } }, { status: 422 })
    }
    console.error('[chromium]', job.kind, err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ error: 'Chromium failed' }, { status: 500 })
  }
}
