'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { projectPath } from '@/lib/lead-origins'
import {
  captureLiveVersion,
  deleteMedia,
  moveMedia,
  setSnapshotAuto,
  updateMedia,
} from '@/lib/admin/project-media'

// Obrázky projektu v adminu (KP23, R-162): snímek živé verze, popisek, druh,
// pořadí, viditelnost a smazání. Každá akce začíná requireAuth(); nahrání
// souboru jde přes routu `app/api/projects/[id]/media` (soubory v server
// action by narazily na limit těla).

export type MediaActionResult = { success: true; takenAt?: string } | { success: false; error: string }

const idSchema = z.string().uuid()
const GALLERY = z.enum(['navrh', 'hotove', 'pred'])

function refresh(projectId: string): void {
  revalidatePath(projectPath(projectId))
}

const bad = (error = 'Neplatný požadavek.'): MediaActionResult => ({ success: false, error })

/** Vyfotí živou verzi (počítač i telefon). Trvá do ~20 s; nejvýš jednou za minutu na zakázku. */
export async function takeLiveSnapshot(projectId: string): Promise<MediaActionResult> {
  await requireAuth()
  const id = idSchema.safeParse(projectId)
  if (!id.success) return bad()
  const res = await captureLiveVersion(id.data)
  if (!res.ok) return { success: false, error: res.error }
  refresh(id.data)
  return { success: true, takenAt: res.takenAt }
}

export async function setSnapshotAutoAction(projectId: string, on: boolean): Promise<MediaActionResult> {
  await requireAuth()
  const id = idSchema.safeParse(projectId)
  if (!id.success || typeof on !== 'boolean') return bad()
  const res = await setSnapshotAuto(id.data, on)
  if (!res.ok) return { success: false, error: res.error }
  refresh(id.data)
  return { success: true }
}

const patchSchema = z.object({
  caption: z.string().max(200, 'Popisek může mít nejvýš 200 znaků.').optional(),
  kind: GALLERY.optional(),
  visible: z.boolean().optional(),
})

export async function updateMediaAction(mediaId: string, patch: z.input<typeof patchSchema>): Promise<MediaActionResult> {
  await requireAuth()
  const id = idSchema.safeParse(mediaId)
  const parsed = patchSchema.safeParse(patch)
  if (!id.success) return bad()
  if (!parsed.success) return bad(parsed.error.issues[0]?.message)
  const res = await updateMedia(id.data, parsed.data)
  if (!res.ok) return { success: false, error: res.error }
  refresh(res.projectId)
  return { success: true }
}

export async function moveMediaAction(mediaId: string, direction: -1 | 1): Promise<MediaActionResult> {
  await requireAuth()
  const id = idSchema.safeParse(mediaId)
  if (!id.success || (direction !== -1 && direction !== 1)) return bad()
  const res = await moveMedia(id.data, direction)
  if (!res.ok) return { success: false, error: res.error }
  refresh(res.projectId)
  return { success: true }
}

export async function deleteMediaAction(mediaId: string): Promise<MediaActionResult> {
  await requireAuth()
  const id = idSchema.safeParse(mediaId)
  if (!id.success) return bad()
  const res = await deleteMedia(id.data)
  if (!res.ok) return { success: false, error: res.error }
  refresh(res.projectId)
  return { success: true }
}
