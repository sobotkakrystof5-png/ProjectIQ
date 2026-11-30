import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isMissingVoiceSchema } from '@/lib/admin/voice/devices'
import { WRITE_MAX_BYTES, authorizeVoiceDevice, voiceFail, voiceOk } from '@/lib/admin/voice/http'
import { sendMeetingSummary } from '@/lib/admin/voice/meeting-send'
import { loadMeeting, meetingOwnedBy } from '@/lib/admin/voice/meetings'
import { readJsonLimited } from '@/lib/security/request-body'

// ZakazIQ Voice — schůzky: odeslání shrnutí klientovi e-mailem z aplikace na Macu.
// Totéž jako tlačítko „Poslat e-mailem" v adminu (`/api/voice/meetings/[id]/send`),
// jen s klíčem zařízení a jen pro schůzky tohoto zařízení. Posílá se jen na kliknutí,
// Kryštof text předtím vidí. Strop 10 odeslání za hodinu (PER_DEVICE_HOURLY.send).

export const runtime = 'nodejs'
export const maxDuration = 60
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const idSchema = z.string().uuid()

const bodySchema = z
  .object({
    to: z.string().trim().max(254).email(),
    subject: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(8000),
    pdf: z.boolean(),
  })
  .strict()

export async function POST(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const auth = await authorizeVoiceDevice(req, 'send')
  if (!auth.ok) return auth.res
  const id = idSchema.safeParse((await ctx.params).id)
  if (!id.success) return voiceFail(404, 'NOT_FOUND')
  const body = await readJsonLimited(req, WRITE_MAX_BYTES)
  if (!body.ok) return body.reason === 'too-large' ? voiceFail(413, 'TOO_LARGE') : voiceFail(400, 'INVALID_BODY')
  const parsed = bodySchema.safeParse(body.value)
  if (!parsed.success) return voiceFail(400, 'INVALID_BODY')
  try {
    if (!(await meetingOwnedBy(id.data, auth.device.id))) return voiceFail(404, 'NOT_FOUND')
    const result = await sendMeetingSummary(id.data, parsed.data)
    if (!result.ok) return voiceFail(result.status, result.code)
    return voiceOk({ meeting: await loadMeeting(id.data, auth.device.id) })
  } catch (err) {
    if (isMissingVoiceSchema(err)) return voiceFail(503, 'NOT_CONFIGURED')
    console.error('[voice/meetings/send] selhalo:', err instanceof Error ? err.name : 'unknown')
    return voiceFail(500, 'INTERNAL')
  }
}
