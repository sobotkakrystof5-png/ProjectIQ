import 'server-only'
import { requireAuth } from '@/lib/auth'
import { sql } from '@/lib/db'
import type { ProjectNote } from '@/lib/types'

export async function getProjectNotes(projectId: string): Promise<ProjectNote[]> {
  await requireAuth()
  return (await sql`
    SELECT * FROM project_notes WHERE project_id = ${projectId} ORDER BY created_at DESC
  `) as unknown as ProjectNote[]
}
