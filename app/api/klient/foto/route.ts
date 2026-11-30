import { NextResponse } from 'next/server'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'
import { getPortalContext } from '@/lib/portal/context'
import { portalDb } from '@/lib/portal/db'

// Fotka Kryštofa v kartě kontaktu pro přihlášeného klienta (KP24, R-162).
// Cestu vydá jen `portal.studio_photo()` (jen s nastaveným klientem); bez fotky
// nebo bez migrace 155 je 404 a karta ukáže iniciály.

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 200

export async function GET(): Promise<NextResponse> {
  const ctx = await getPortalContext()
  if (!ctx) return new NextResponse(null, { status: 401 })

  const endpoint = `klient-foto:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) return new NextResponse(null, { status: 429 })
  await recordApiRequest(endpoint, 'member')

  let file: { storage_path: string; mime: string } | undefined
  try {
    const rows = await portalDb({ clientId: ctx.clientId })<{ storage_path: string; mime: string }>`
      SELECT storage_path, mime FROM portal.studio_photo()
    `
    file = rows[0]
  } catch (err) {
    const code = (err as { code?: string })?.code ?? ''
    if (code === '42883' || code === '42P01' || code === '42501') return new NextResponse(null, { status: 404 })
    throw err
  }
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), { status: 200, headers: attachmentHeaders(file.mime, 'foto', bytes.length) })
}
