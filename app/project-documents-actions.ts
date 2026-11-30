'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { projectPath } from '@/lib/lead-origins'
import { deleteDocument, setDocumentVisible } from '@/lib/admin/project-documents'

// Dokumenty a podklady zakázky v adminu (KP24, R-162): skrýt před klientem
// a smazat. Nahrání souboru jde přes routu `app/api/projects/[id]/documents`.

export type DocumentActionResult = { success: true } | { success: false; error: string }

const idSchema = z.string().uuid()

export async function setDocumentVisibleAction(documentId: string, visible: boolean): Promise<DocumentActionResult> {
  await requireAuth()
  const id = idSchema.safeParse(documentId)
  if (!id.success || typeof visible !== 'boolean') return { success: false, error: 'Neplatný požadavek.' }
  const res = await setDocumentVisible(id.data, visible)
  if (!res.ok) return { success: false, error: res.error }
  revalidatePath(projectPath(res.projectId))
  return { success: true }
}

export async function deleteDocumentAction(documentId: string): Promise<DocumentActionResult> {
  await requireAuth()
  const id = idSchema.safeParse(documentId)
  if (!id.success) return { success: false, error: 'Neplatný požadavek.' }
  const res = await deleteDocument(id.data)
  if (!res.ok) return { success: false, error: res.error }
  revalidatePath(projectPath(res.projectId))
  return { success: true }
}
