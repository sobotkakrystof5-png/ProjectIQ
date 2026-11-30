'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { projectPath } from '@/lib/lead-origins'
import { loadMeeting } from '@/lib/admin/voice/meetings'
import { draftSummaryFromTranscript } from '@/lib/admin/client-summary/draft-ai'
import {
  cancelSend,
  createSummary,
  deleteDraft,
  deliverAfterDelay,
  loadSummary,
  missingSummaries,
  portalProjectsForContact,
  saveSummaryContent,
  scheduleSend,
} from '@/lib/admin/client-summary/store'
import { defaultSubject, normalizeContent, sendError, EMPTY_CONTENT } from '@/lib/admin/client-summary/model'

// Shrnutí po schůzce pro klienta (KP21, R-162). Každá akce začíná requireAuth().
// Nic neodejde samo: návrh od AI jen vznikne jako koncept, odeslání je až
// klepnutí „Poslat klientovi" a má 15 s na „Zpět".

type Result<T = object> = ({ success: true } & T) | { success: false; error: string }

const idSchema = z.string().uuid()
const LIST = z.array(z.string().max(1000)).max(40)
const contentSchema = z.object({
  subject: z.string().max(400),
  intro: z.string().max(6000),
  agreements: LIST,
  mySteps: LIST,
  clientSteps: LIST,
  openQuestions: LIST,
  internalNotes: LIST,
  itemPicks: z.array(z.number().int().min(0).max(100)).max(40),
})

const AI_ERRORS: Record<string, string> = {
  NOT_CONFIGURED: 'Návrh od AI teď není k dispozici. Shrnutí si můžete napsat ručně.',
  EMPTY: 'Schůzka nemá žádný přepis, není z čeho shrnutí navrhnout.',
  REFUSED: 'Model shrnutí odmítl. Napište ho prosím ručně.',
  TRUNCATED: 'Přepis je moc dlouhý na jedno shrnutí. Napište ho prosím ručně.',
  FAILED: 'Návrh se nepovedl. Zkuste to znovu, nebo shrnutí napište ručně.',
}

function refresh(projectId: string) {
  revalidatePath(projectPath(projectId))
  revalidatePath('/dashboard/voice')
  revalidatePath('/dashboard')
}

async function inPortal(projectId: string): Promise<boolean> {
  try {
    const rows = await adminDb`SELECT 1 AS ok FROM portal.projects WHERE id = ${projectId}`
    return rows.length > 0
  } catch {
    return false
  }
}

function fail(err: unknown, where: string): { success: false; error: string } {
  if (missingSummaries(err)) return { success: false, error: 'Shrnutí pro klienta zatím nejsou v databázi (chybí migrace 152).' }
  console.error(`[shrnuti-klientovi] ${where} selhalo:`, err instanceof Error ? err.name : 'unknown')
  return { success: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
}

const prepareSchema = z.object({ meetingId: idSchema, projectId: idSchema })

/** Návrh shrnutí ze schůzky ve Voice (AI projde přepis, každý bod s citací). */
export async function prepareMeetingSummary(raw: { meetingId: string; projectId: string }): Promise<Result<{ id: string }>> {
  await requireAuth()
  const parsed = prepareSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: 'Vyberte schůzku a zakázku.' }
  try {
    const meeting = await loadMeeting(parsed.data.meetingId, null)
    if (!meeting) return { success: false, error: 'Schůzku jsme nenašli.' }
    if (!meeting.contactId) return { success: false, error: 'Schůzka nemá přiřazený kontakt. Nejdřív ho vyberte.' }
    const projects = await portalProjectsForContact(meeting.contactId)
    if (!projects.some((p) => p.id === parsed.data.projectId)) {
      return { success: false, error: 'Tahle zakázka není v klientském prostoru tohoto kontaktu.' }
    }
    const ai = await draftSummaryFromTranscript(meeting.transcript, meeting.startedAt)
    if (!ai.ok) return { success: false, error: AI_ERRORS[ai.code] ?? AI_ERRORS.FAILED }
    const created = await createSummary({
      projectId: parsed.data.projectId,
      source: 'voice',
      voiceMeetingId: meeting.id,
      meetingAt: meeting.startedAt,
      content: ai.content,
      dropped: ai.dropped,
      model: ai.model,
      costUsd: ai.costUsd,
    })
    if (created.created) {
      await adminDb`UPDATE voice_meetings SET cost_usd = cost_usd + ${Number(ai.costUsd.toFixed(6))}, updated_at = now() WHERE id = ${meeting.id}`.catch(
        () => undefined,
      )
    }
    refresh(parsed.data.projectId)
    return { success: true, id: created.id }
  } catch (err) {
    return fail(err, 'návrh ze schůzky')
  }
}

const manualSchema = z.object({ projectId: idSchema, consultationId: idSchema.optional() })

/** Prázdný koncept: konzultace bez nahrávky nebo schůzka, kterou nikdo nenahrál. */
export async function createManualSummary(raw: { projectId: string; consultationId?: string }): Promise<Result<{ id: string }>> {
  await requireAuth()
  const parsed = manualSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: 'Vyberte zakázku.' }
  try {
    if (!(await inPortal(parsed.data.projectId))) {
      return { success: false, error: 'Zakázka není v klientském prostoru. Nejdřív klienta pozvěte.' }
    }
    let meetingAt: string | null = null
    if (parsed.data.consultationId) {
      const rows = await adminDb`
        SELECT scheduled_at FROM consultation_slots WHERE id = ${parsed.data.consultationId} AND project_id = ${parsed.data.projectId}`
      if (!rows[0]) return { success: false, error: 'Konzultaci jsme nenašli.' }
      meetingAt = new Date(rows[0].scheduled_at as string).toISOString()
    }
    const created = await createSummary({
      projectId: parsed.data.projectId,
      source: parsed.data.consultationId ? 'consultation' : 'manual',
      consultationId: parsed.data.consultationId ?? null,
      meetingAt,
      content: { ...EMPTY_CONTENT, subject: defaultSubject(meetingAt) },
    })
    refresh(parsed.data.projectId)
    return { success: true, id: created.id }
  } catch (err) {
    return fail(err, 'prázdné shrnutí')
  }
}

const saveSchema = z.object({ id: idSchema, content: contentSchema })

/** Uloží úpravy konceptu. */
export async function saveSummary(raw: { id: string; content: unknown }): Promise<Result> {
  await requireAuth()
  const parsed = saveSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: 'Zkontrolujte prosím text shrnutí.' }
  try {
    const ok = await saveSummaryContent(parsed.data.id, normalizeContent(parsed.data.content))
    if (!ok) return { success: false, error: 'Tohle shrnutí už nejde upravit, odesílá se nebo je odeslané.' }
    const s = await loadSummary(parsed.data.id)
    if (s) refresh(s.projectId)
    return { success: true }
  } catch (err) {
    return fail(err, 'uložení')
  }
}

/** Uloží, zkontroluje a naplánuje odeslání za 15 s; „Zpět" ho zruší. */
export async function sendSummary(raw: { id: string; content: unknown }): Promise<Result<{ sendAt: string }>> {
  await requireAuth()
  const parsed = saveSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: 'Zkontrolujte prosím text shrnutí.' }
  try {
    const content = normalizeContent(parsed.data.content)
    const invalid = sendError(content)
    if (invalid) return { success: false, error: invalid }
    if (!(await saveSummaryContent(parsed.data.id, content))) {
      return { success: false, error: 'Tohle shrnutí už nejde odeslat, odesílá se nebo je odeslané.' }
    }
    const scheduled = await scheduleSend(parsed.data.id)
    if (!scheduled) return { success: false, error: 'Tohle shrnutí už nejde odeslat.' }
    const s = await loadSummary(parsed.data.id)
    if (s) refresh(s.projectId)
    after(async () => {
      try {
        await deliverAfterDelay(parsed.data.id)
        if (s) refresh(s.projectId)
      } catch (err) {
        console.error('[shrnuti-klientovi] odeslání selhalo:', err instanceof Error ? err.name : 'unknown')
      }
    })
    return { success: true, sendAt: scheduled.sendAt }
  } catch (err) {
    return fail(err, 'odeslání')
  }
}

/** „Zpět" během 15 s. */
export async function undoSendSummary(rawId: string): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(rawId)
  if (!id.success) return { success: false, error: 'Shrnutí jsme nenašli.' }
  try {
    const ok = await cancelSend(id.data)
    if (!ok) return { success: false, error: 'Shrnutí už odešlo, zpátky se vzít nedá.' }
    const s = await loadSummary(id.data)
    if (s) refresh(s.projectId)
    return { success: true }
  } catch (err) {
    return fail(err, 'zpět')
  }
}

/** Zahodí koncept. */
export async function deleteSummaryDraft(rawId: string): Promise<Result> {
  await requireAuth()
  const id = idSchema.safeParse(rawId)
  if (!id.success) return { success: false, error: 'Shrnutí jsme nenašli.' }
  try {
    const s = await loadSummary(id.data)
    const ok = await deleteDraft(id.data)
    if (!ok) return { success: false, error: 'Odeslané ani odesílané shrnutí smazat nejde.' }
    if (s) refresh(s.projectId)
    return { success: true }
  } catch (err) {
    return fail(err, 'smazání')
  }
}
