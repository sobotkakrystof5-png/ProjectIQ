'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { parsePastedReview } from '@/lib/admin/ads/analysis-format'
import {
  decideRecommendation,
  deleteAdsReview,
  restoreAdsReview,
  saveAdsAiContext,
  saveAdsReview,
  undoDecision,
  type AdsResult,
  type DecisionSnapshot,
  type ReviewSnapshot,
} from '@/lib/admin/ads/analyses'
import type { AdsRecStatus } from '@/lib/admin/ads/analysis-format'

// Rozbory reklam (R-206, RK04): vložený rozbor, rozhodnutí o doporučeních a kontext pro AI.

const PATH = '/dashboard/reklamy'

const pasteSchema = z.object({
  accountId: z.string().uuid(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  contextHash: z.string().regex(/^[0-9a-f]{8,64}$/).nullable(),
  text: z.string().max(60_000),
})

export type PasteReviewResult = AdsResult<{ id: string; recommendations: number; notes: string[] }>

export async function pasteAdsReviewAction(input: unknown): Promise<PasteReviewResult> {
  await requireAuth()
  const parsed = pasteSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Rozbor je moc dlouhý, nebo chybí účet. Obnovte stránku.' }
  const review = parsePastedReview(parsed.data.text)
  const saved = await saveAdsReview({
    accountId: parsed.data.accountId,
    from: parsed.data.from,
    to: parsed.data.to,
    source: 'pasted',
    summary: review.summary,
    recommendations: review.recommendations,
    contextHash: parsed.data.contextHash,
  })
  if (!saved.ok) return saved
  const notes = [...review.problems]
  if (saved.unknownTargets > 0) notes.push(`U ${saved.unknownTargets} doporučení nesedí položka na účet, uložil jsem je bez ní.`)
  revalidatePath(PATH)
  return { ok: true, id: saved.id, recommendations: saved.recommendations, notes }
}

export async function decideAdsRecommendationAction(input: unknown): Promise<AdsResult<{ snapshot: DecisionSnapshot; status: AdsRecStatus }>> {
  await requireAuth()
  const result = await decideRecommendation(input)
  if (result.ok) revalidatePath(PATH)
  return result
}

export async function undoAdsDecisionAction(snapshot: unknown): Promise<AdsResult> {
  await requireAuth()
  const result = await undoDecision(snapshot)
  if (result.ok) revalidatePath(PATH)
  return result
}

export async function deleteAdsReviewAction(id: unknown): Promise<AdsResult<{ snapshot: ReviewSnapshot }>> {
  await requireAuth()
  const result = await deleteAdsReview(id)
  if (result.ok) revalidatePath(PATH)
  return result
}

export async function restoreAdsReviewAction(snapshot: unknown): Promise<AdsResult> {
  await requireAuth()
  const result = await restoreAdsReview(snapshot)
  if (result.ok) revalidatePath(PATH)
  return result
}

export async function saveAdsAiContextAction(text: unknown): Promise<AdsResult> {
  await requireAuth()
  const result = await saveAdsAiContext(text)
  if (result.ok) revalidatePath(PATH)
  return result
}
