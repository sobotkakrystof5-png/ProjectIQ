'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { finishWebLeadMeeting, moveWebLeadToCalls, type HandoffResult } from '@/lib/admin/web-lead-handoff'
import { LEADS_INBOX_PATH } from '@/lib/lead-origins'
import { pragueDateTimeToISO } from '@/lib/prague-time'

// Poptávka z webu → Hovory, nebo rovnou schůzka (lib/admin/web-lead-handoff.ts).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function revalidateAll() {
  revalidatePath(LEADS_INBOX_PATH)
  revalidatePath('/dashboard/calls')
  revalidatePath('/dashboard/calendar')
  revalidatePath('/dashboard/kontakty')
  revalidatePath('/dashboard')
}

const toCallsSchema = z.object({
  projectId: z.string().regex(UUID, 'Poptávka nenalezena.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Vyberte prosím den hovoru.'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Vyberte prosím čas hovoru.'),
})

/** Poptávka do Hovorů s termínem hovoru; v kalendáři se ukáže sama. */
export async function moveWebLeadToCallsAction(raw: unknown): Promise<HandoffResult> {
  await requireAuth()
  const parsed = toCallsSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const startsAt = pragueDateTimeToISO(parsed.data.date, parsed.data.time)
  if (startsAt === null) return { ok: false, error: 'Den nebo čas hovoru nejde přečíst.' }

  const result = await moveWebLeadToCalls(parsed.data.projectId, startsAt)
  if (result.ok) revalidateAll()
  return result
}

const meetingSchema = z.object({
  projectId: z.string().regex(UUID, 'Poptávka nenalezena.'),
  eventId: z.string().regex(UUID, 'Schůzka nenalezena.'),
})

/** Po uložení schůzky z poptávky: text poptávky k řádku v Hovorech, poptávka pryč. */
export async function finishWebLeadMeetingAction(raw: unknown): Promise<HandoffResult> {
  await requireAuth()
  const parsed = meetingSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }

  const result = await finishWebLeadMeeting(parsed.data.projectId, parsed.data.eventId)
  if (result.ok) revalidateAll()
  return result
}
