import 'server-only'
import { sql } from '@/lib/db'
import { getAdminSession } from '@/lib/auth'
import type { PersonalProject, PersonalProjectImprovement, PersonalProjectChangelogEntry } from '@/lib/types'

async function requireAuth() {
  const session = await getAdminSession()
  if (!session) throw new Error('Unauthorized')
}

export async function getPersonalProjects(): Promise<PersonalProject[]> {
  await requireAuth()
  const rows = await sql`
    SELECT
      id::text, name, segment, problem, description, tech_stack,
      github_url, live_url, monetization, phase,
      progress::int, currency,
      planned_investment::float,
      notes, archived, created_at::text, updated_at::text
    FROM personal_projects
    WHERE archived = false
    ORDER BY created_at DESC
  `
  return rows as PersonalProject[]
}

export async function getPersonalProject(id: string): Promise<PersonalProject | null> {
  await requireAuth()
  const rows = await sql`
    SELECT
      id::text, name, segment, problem, description, tech_stack,
      github_url, live_url, monetization, phase,
      progress::int, currency,
      planned_investment::float,
      notes, archived, created_at::text, updated_at::text
    FROM personal_projects
    WHERE id = ${id}
    LIMIT 1
  `
  return (rows[0] as PersonalProject) ?? null
}

export async function getPersonalProjectImprovements(projectId: string): Promise<PersonalProjectImprovement[]> {
  await requireAuth()
  const rows = await sql`
    SELECT id::text, personal_project_id::text, content, status,
      created_at::text, updated_at::text
    FROM personal_project_improvements
    WHERE personal_project_id = ${projectId}
    ORDER BY created_at ASC
  `
  return rows as PersonalProjectImprovement[]
}

export async function getPersonalProjectChangelog(projectId: string): Promise<PersonalProjectChangelogEntry[]> {
  await requireAuth()
  const rows = await sql`
    SELECT id::text, personal_project_id::text, change_date::text, change_type,
      description, progress_from::int, progress_to::int, created_at::text
    FROM personal_project_changelog
    WHERE personal_project_id = ${projectId}
    ORDER BY change_date DESC, created_at DESC
  `
  return rows as PersonalProjectChangelogEntry[]
}
