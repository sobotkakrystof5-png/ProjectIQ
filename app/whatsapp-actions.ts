'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { attendanceUrl } from '@/lib/admin/attendance'
import { listMeetings } from '@/lib/admin/meetings'
import { normalizePhone } from '@/lib/contacts/normalize'
import { sendWhatsappTemplate, whatsappConfigured } from '@/lib/admin/whatsapp-api'
import { WHATSAPP_TEMPLATES, whatsappApiParams, type WhatsappKind } from '@/lib/admin/meetings/whatsapp'

/**
 * Odeslání zprávy o schůzce přes WhatsApp Business API (R-209) po schválení
 * v adminu. Text i proměnné skládá server z dat schůzky; z prohlížeče
 * přijde jen, kterou zprávu a komu. Výjimka je zrušení: schůzka už
 * neexistuje, takže termín a telefon přijdou z panelu (jen přihlášený admin).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const schema = z.union([
  z
    .object({
      eventId: z.string().regex(UUID, 'Schůzka nenalezena.'),
      guestId: z.string().regex(UUID, 'Host nenalezen.'),
      kind: z.enum(['invite', 'h24', 'soon', 'moved']),
    })
    .strict(),
  z
    .object({
      kind: z.literal('cancelled'),
      phone: z.string().trim().min(3).max(40),
      startsAt: z.string().datetime({ offset: true }),
    })
    .strict(),
])

export type SendWhatsappResult = { ok: true; sentAt: string } | { ok: false; error: string }

/** Nachystané WhatsApp API? (bez něj panel nabízí jen ruční zprávu) */
export async function whatsappApiReady(): Promise<boolean> {
  await requireAuth()
  return whatsappConfigured()
}

function missingTable(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42501'
}

async function record(row: {
  eventId: string | null
  guestId: string | null
  kind: WhatsappKind
  ok: boolean
  providerId: string | null
  error: string | null
}): Promise<void> {
  try {
    await adminDb.batch([
      {
        text: `INSERT INTO whatsapp_messages (event_id, guest_id, kind, template, status, provider_id, error)
               VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        params: [
          row.eventId,
          row.guestId,
          row.kind,
          WHATSAPP_TEMPLATES[row.kind].name,
          row.ok ? 'sent' : 'failed',
          row.providerId,
          row.error?.slice(0, 300) ?? null,
        ],
      },
    ])
  } catch (err) {
    // Bez migrace 191 zpráva odejde, jen se nezapíše.
    if (!missingTable(err)) console.error('[whatsapp] zápis odeslání selhal', err)
  }
}

/** Stejná zpráva stejnému hostovi před chvílí? (dvojí kliknutí, dvě karty) */
async function sentRecently(guestId: string, kind: WhatsappKind): Promise<boolean> {
  try {
    const [rows] = await adminDb.batch([
      {
        text: `SELECT 1 FROM whatsapp_messages
                WHERE guest_id = $1 AND kind = $2 AND status = 'sent' AND created_at > now() - interval '2 minutes'
                LIMIT 1`,
        params: [guestId, kind],
      },
    ])
    return rows.length > 0
  } catch (err) {
    if (missingTable(err)) return false
    throw err
  }
}

export async function sendMeetingWhatsapp(raw: unknown): Promise<SendWhatsappResult> {
  await requireAuth()
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  if (!whatsappConfigured()) return { ok: false, error: 'WhatsApp API zatím není nastavené. Pošlete zprávu ručně.' }
  const input = parsed.data
  const now = new Date()

  if (input.kind === 'cancelled') {
    const to = normalizePhone(input.phone)
    if (!to) return { ok: false, error: 'Telefon nejde přečíst.' }
    const params = whatsappApiParams('cancelled', { startsAt: input.startsAt, meetUrl: null }, now)
    if (!params) return { ok: false, error: 'Ke zprávě chybí termín.' }
    const sent = await sendWhatsappTemplate({ to, template: WHATSAPP_TEMPLATES.cancelled.name, params })
    await record({ eventId: null, guestId: null, kind: 'cancelled', ok: sent.ok, providerId: sent.ok ? sent.id : null, error: sent.ok ? null : sent.error })
    return sent.ok ? { ok: true, sentAt: now.toISOString() } : { ok: false, error: sent.error }
  }

  const [meeting] = await listMeetings({ from: '1970-01-01T00:00:00Z', to: '9999-01-01T00:00:00Z', eventId: input.eventId })
  if (!meeting) return { ok: false, error: 'Schůzka nenalezena. Možná ji mezitím někdo zrušil.' }
  if (Date.parse(meeting.endsAt) <= now.getTime()) return { ok: false, error: 'Schůzka už proběhla.' }
  const guest = meeting.guests.find((g) => g.id === input.guestId)
  if (!guest) return { ok: false, error: 'Host už na schůzce není.' }
  const to = normalizePhone(guest.phone)
  if (!to) return { ok: false, error: 'Host nemá telefon, kterému jde rozumět.' }

  let attendance: string | null = null
  if (input.kind === 'invite') {
    const [rows] = await adminDb.batch([
      {
        text: `SELECT attendance_token::text AS token FROM meeting_guests WHERE id = $1 AND event_id = $2`,
        params: [guest.id, meeting.id],
      },
    ])
    const token = (rows[0] as { token?: string | null } | undefined)?.token
    attendance = token ? attendanceUrl(token) : null
  }
  const params = whatsappApiParams(input.kind, { startsAt: meeting.startsAt, meetUrl: meeting.meetUrl, attendanceUrl: attendance }, now)
  if (!params) {
    return {
      ok: false,
      error: input.kind === 'invite' ? 'Host nemá odkaz na potvrzení účasti. Pošlete pozvánku ručně.' : 'Ke zprávě chybí odkaz na Google Meet.',
    }
  }
  if (await sentRecently(guest.id, input.kind)) return { ok: false, error: 'Tahle zpráva mu odešla před chvílí.' }

  const sent = await sendWhatsappTemplate({ to, template: WHATSAPP_TEMPLATES[input.kind].name, params })
  await record({
    eventId: meeting.id,
    guestId: guest.id,
    kind: input.kind,
    ok: sent.ok,
    providerId: sent.ok ? sent.id : null,
    error: sent.ok ? null : sent.error,
  })
  revalidatePath('/dashboard/schuzky')
  return sent.ok ? { ok: true, sentAt: now.toISOString() } : { ok: false, error: sent.error }
}
