'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { projectPath } from '@/lib/lead-origins'
import { loadMeeting, saveMeetingSummaryEdits } from '@/lib/admin/voice/meetings'
import { normalizeContent, sendError, type SummaryContent } from '@/lib/admin/client-summary/model'
import {
  createSummary,
  deleteDraft,
  deliverAfterDelay,
  loadSummaryForMeeting,
  missingSummaries,
  portalProjectsForContact,
  saveSummaryContent,
  scheduleSend,
} from '@/lib/admin/client-summary/store'

/**
 * Jedno shrnutí schůzky (R-170). Kryštof ho upraví na stránce Schůzky a z něj
 * jde e-mail s PDF, zpráva do WhatsAppu i shrnutí do klientského prostoru.
 * Do prostoru jde přes frontu KP21 (`meeting_summaries`): 15 s na „Zpět",
 * zpráva v chatu, e-mail členům a zaškrtnuté položky Procesu. Nic samo.
 */

type Result<T = object> = ({ success: true } & T) | { success: false; error: string }

const idSchema = z.string().uuid()
const LIST = z.array(z.string().max(1000)).max(40)
const fieldsSchema = z.object({
  subject: z.string().max(400),
  intro: z.string().max(6000),
  agreements: LIST,
  mySteps: LIST,
  clientSteps: LIST,
  openQuestions: LIST,
  internalNotes: LIST,
})
type Fields = z.infer<typeof fieldsSchema>

const PAGE = '/dashboard/schuzky'

function fail(err: unknown, where: string): { success: false; error: string } {
  if (missingSummaries(err)) return { success: false, error: 'Shrnutí pro klienta zatím nejsou v databázi (chybí migrace 152).' }
  console.error(`[shrnuti-schuzky] ${where} selhalo:`, err instanceof Error ? err.name : 'unknown')
  return { success: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
}

/** Pole z formuláře → obsah ve tvaru KP21 (vyčištěný, s mezemi). */
function toContent(fields: Fields, itemPicks: number[] = []): SummaryContent {
  return normalizeContent({ ...fields, itemPicks })
}

async function persist(meetingId: string, c: SummaryContent): Promise<boolean> {
  return saveMeetingSummaryEdits(meetingId, {
    subject: c.subject,
    summary: c.intro,
    agreements: c.agreements,
    mySteps: c.mySteps,
    clientSteps: c.clientSteps,
    openQuestions: c.openQuestions,
    internalNotes: c.internalNotes,
  })
}

const saveSchema = z.object({ meetingId: idSchema, fields: fieldsSchema })

/** Uloží úpravy shrnutí. */
export async function saveMeetingSummary(raw: { meetingId: string; fields: unknown }): Promise<Result> {
  await requireAuth()
  const parsed = saveSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: 'Zkontrolujte prosím text shrnutí.' }
  try {
    const c = toContent(parsed.data.fields)
    if (c.subject.length < 1) return { success: false, error: 'Doplňte předmět.' }
    if (!(await persist(parsed.data.meetingId, c))) return { success: false, error: 'Schůzka zatím nemá shrnutí.' }
    revalidatePath(PAGE)
    return { success: true }
  } catch (err) {
    return fail(err, 'uložení')
  }
}

const portalSchema = z.object({
  meetingId: idSchema,
  projectId: idSchema,
  fields: fieldsSchema,
  itemPicks: z.array(z.number().int().min(0).max(100)).max(40),
})

/**
 * Uloží shrnutí a pošle ho do klientského prostoru za 15 s („Zpět" =
 * `undoSendSummary` z KP21). Jedna schůzka = nejvýš jedno shrnutí v prostoru.
 */
export async function sendMeetingToPortal(raw: {
  meetingId: string
  projectId: string
  fields: unknown
  itemPicks: number[]
}): Promise<Result<{ summaryId: string; sendAt: string }>> {
  await requireAuth()
  const parsed = portalSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: 'Zkontrolujte prosím text shrnutí a zakázku.' }
  const { meetingId, projectId } = parsed.data
  try {
    const content = toContent(parsed.data.fields, parsed.data.itemPicks)
    const invalid = sendError(content)
    if (invalid) return { success: false, error: invalid }

    const meeting = await loadMeeting(meetingId, null)
    if (!meeting) return { success: false, error: 'Schůzku jsme nenašli.' }
    if (!meeting.contactId) return { success: false, error: 'Schůzka nemá přiřazený kontakt. Nejdřív ho vyberte.' }
    const projects = await portalProjectsForContact(meeting.contactId)
    if (!projects.some((p) => p.id === projectId)) {
      return { success: false, error: 'Tahle zakázka není v klientském prostoru tohoto kontaktu.' }
    }
    await persist(meetingId, content)

    let existing = await loadSummaryForMeeting(meetingId)
    if (existing && existing.status !== 'draft') {
      return {
        success: false,
        error: existing.status === 'sent' ? 'Do prostoru už shrnutí odešlo.' : 'Shrnutí se do prostoru právě odesílá.',
      }
    }
    // Starý koncept k jiné zakázce zahodit, ať jde shrnutí tam, kam ho Kryštof poslal.
    if (existing && existing.projectId !== projectId) {
      await deleteDraft(existing.id)
      existing = null
    }
    let summaryId: string
    if (existing) {
      if (!(await saveSummaryContent(existing.id, content))) return { success: false, error: 'Shrnutí už nejde odeslat.' }
      summaryId = existing.id
    } else {
      const created = await createSummary({
        projectId,
        source: 'voice',
        voiceMeetingId: meetingId,
        meetingAt: meeting.startedAt,
        content,
      })
      if (!created.created && !(await saveSummaryContent(created.id, content))) {
        return { success: false, error: 'Shrnutí se do prostoru právě odesílá.' }
      }
      summaryId = created.id
    }

    const scheduled = await scheduleSend(summaryId)
    if (!scheduled) return { success: false, error: 'Shrnutí už nejde odeslat.' }
    revalidatePath(PAGE)
    after(async () => {
      try {
        await deliverAfterDelay(summaryId)
        revalidatePath(PAGE)
        revalidatePath(projectPath(projectId))
      } catch (err) {
        console.error('[shrnuti-schuzky] odeslání do prostoru selhalo:', err instanceof Error ? err.name : 'unknown')
      }
    })
    return { success: true, summaryId, sendAt: scheduled.sendAt }
  } catch (err) {
    return fail(err, 'odeslání do prostoru')
  }
}
