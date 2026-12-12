import { NextRequest, NextResponse, after } from 'next/server'
import { z } from 'zod'
import { isMissingVoiceSchema } from '@/lib/admin/voice/devices'
import { WRITE_MAX_BYTES, authorizeVoiceDevice, voiceFail, voiceOk } from '@/lib/admin/voice/http'
import { meetingFinishSchema } from '@/lib/admin/voice/meeting-turn'
import { finishMeeting, loadMeeting } from '@/lib/admin/voice/meetings'
import { autoPrepareMeeting } from '@/lib/admin/voice/meeting-auto'
import { linkRecordingsToCalendar } from '@/lib/admin/meetings/recordings'
import { readJsonLimited } from '@/lib/security/request-body'

// ZakazIQ Voice — schůzky (R-151): konec schůzky. Vrátí přepis, jak je
// v tu chvíli (promluvy, které ještě čekají ve frontě Macu, přibydou později).
// Mac volá konec až po odeslání fronty promluv, takže po odpovědi se na pozadí
// připraví shrnutí a zpráva pro klienta (`meeting-auto.ts`, jen koncepty).
// Předtím se nahrávka sama přiřadí ke schůzce z kalendáře, která se s ní časem
// kryje (R-196), a převezme její kontakt: shrnutí pak ví, s kým schůzka byla.

// `after()` běží v téže funkci: na shrnutí modelem je potřeba až pár minut.
export const maxDuration = 300
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const idSchema = z.string().uuid()

export async function POST(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const auth = await authorizeVoiceDevice(req, 'meeting')
  if (!auth.ok) return auth.res
  const id = idSchema.safeParse((await ctx.params).id)
  if (!id.success) return voiceFail(404, 'NOT_FOUND')
  const body = await readJsonLimited(req, WRITE_MAX_BYTES)
  if (!body.ok) return body.reason === 'too-large' ? voiceFail(413, 'TOO_LARGE') : voiceFail(400, 'INVALID_BODY')
  const parsed = meetingFinishSchema.safeParse(body.value)
  if (!parsed.success) return voiceFail(400, 'INVALID_BODY')
  try {
    if (!(await finishMeeting(id.data, auth.device.id, parsed.data.endedAt, parsed.data.durationMs))) return voiceFail(404, 'NOT_FOUND')
    try {
      await linkRecordingsToCalendar([id.data])
    } catch (err) {
      // Bez přiřazení schůzka skončí taky, v Proběhlých jde přiřadit ručně.
      console.error('[voice/meetings/finish] přiřazení ke schůzce selhalo:', err instanceof Error ? err.name : 'unknown')
    }
    after(() => autoPrepareMeeting(id.data).then(() => undefined))
    return voiceOk({ meeting: await loadMeeting(id.data, auth.device.id) })
  } catch (err) {
    if (isMissingVoiceSchema(err)) return voiceFail(503, 'NOT_CONFIGURED')
    console.error('[voice/meetings/finish] selhalo:', err instanceof Error ? err.name : 'unknown')
    return voiceFail(500, 'INTERNAL')
  }
}
