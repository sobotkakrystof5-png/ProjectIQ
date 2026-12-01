import 'server-only'
import { sql } from '@/lib/db'
import { getAdminSession } from '@/lib/auth'
import type { StartupProject, StartupImprovement, StartupChangelogEntry } from '@/lib/types'

async function requireAuth() {
  const session = await getAdminSession()
  if (!session) throw new Error('Unauthorized')
}

export async function getStartupProjects(): Promise<StartupProject[]> {
  await requireAuth()
  const rows = await sql`
    SELECT
      id::text, name, segment, problem, monetization,
      plan, know_how, notes, live_url, phase,
      progress::int, currency,
      planned_investment::float,
      total_users::int,
      paying_users_pct::float,
      monetization_model,
      monthly_price::float, annual_price::float,
      annual_discount_pct::float, onetime_price::float,
      COALESCE(pricing_tiers, '[]'::jsonb) AS pricing_tiers,
      archived, (waitlist_db_url IS NOT NULL) AS has_waitlist_db, created_at::text, updated_at::text
    FROM startup_projects
    WHERE archived = false
    ORDER BY created_at DESC
  `
  return rows as StartupProject[]
}

export async function getStartupProject(id: string): Promise<StartupProject | null> {
  await requireAuth()
  const rows = await sql`
    SELECT
      id::text, name, segment, problem, monetization,
      plan, know_how, notes, live_url, phase,
      progress::int, currency,
      planned_investment::float,
      total_users::int,
      paying_users_pct::float,
      monetization_model,
      monthly_price::float, annual_price::float,
      annual_discount_pct::float, onetime_price::float,
      COALESCE(pricing_tiers, '[]'::jsonb) AS pricing_tiers,
      archived, (waitlist_db_url IS NOT NULL) AS has_waitlist_db, created_at::text, updated_at::text
    FROM startup_projects
    WHERE id = ${id}
    LIMIT 1
  `
  return (rows[0] as StartupProject) ?? null
}

export async function getStartupImprovements(projectId: string): Promise<StartupImprovement[]> {
  await requireAuth()
  const rows = await sql`
    SELECT id::text, startup_project_id::text, content, status,
      created_at::text, updated_at::text
    FROM startup_improvements
    WHERE startup_project_id = ${projectId}
    ORDER BY created_at ASC
  `
  return rows as StartupImprovement[]
}

export async function getStartupChangelog(projectId: string): Promise<StartupChangelogEntry[]> {
  await requireAuth()
  const rows = await sql`
    SELECT id::text, startup_project_id::text, change_date::text, change_type,
      description, progress_from::int, progress_to::int, created_at::text
    FROM startup_changelog
    WHERE startup_project_id = ${projectId}
    ORDER BY change_date DESC, created_at DESC
  `
  return rows as StartupChangelogEntry[]
}
