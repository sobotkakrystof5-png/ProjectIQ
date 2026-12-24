import 'server-only'
import { STATUS_LABELS, type ProjectStatus } from '@/lib/types'
import { teamDb, type TeamRow } from './db'

// Zakázky člověka z týmu (R-214, TM02). Jen přes funkce team.* (migrace 196):
// přidělené zakázky aktivního člověka, nikdy peníze (D-T2). Funkce nad
// tabulkami jiných migrací vrátí 42P01/42883, když tabulka ještě není, a pak
// se ukáže prázdná část místo chyby celé stránky.

const TOLERATED = new Set(['42P01', '42883', '42703'])
const pgCode = (err: unknown): string =>
  typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : ''

async function tolerant<T>(load: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await load()
  } catch (err) {
    if (TOLERATED.has(pgCode(err))) return empty
    throw err
  }
}

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null)
const day = (v: unknown): string | null => {
  if (!v) return null
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).slice(0, 10)
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

/** Stav zakázky pro tým. „Zaplaceno" funkce vrací jako hotovo; kdyby přesto přišlo, ukáže se Hotovo. */
export function teamStatusLabel(status: string): string {
  if (status === 'paid') return STATUS_LABELS.done
  return STATUS_LABELS[status as ProjectStatus] ?? 'Rozpracováno'
}

export interface TeamProjectSummary {
  id: string
  clientName: string
  company: string | null
  title: string
  serviceType: string | null
  status: string
  statusLabel: string
  progress: number
  deadline: string | null
  projectUrl: string | null
  closed: boolean
  currentPhase: string | null
  phaseDue: string | null
}

export interface TeamProjectDetail extends TeamProjectSummary {
  description: string | null
  clientEmail: string | null
  clientPhone: string | null
}

function summary(r: TeamRow): TeamProjectSummary {
  const status = String(r.status ?? 'new')
  const clientName = String(r.client_name ?? '')
  return {
    id: String(r.id),
    clientName,
    company: str(r.company),
    title: str(r.company) ?? clientName,
    serviceType: str(r.service_type),
    status,
    statusLabel: teamStatusLabel(status),
    progress: Math.max(0, Math.min(100, Number(r.progress ?? 0))),
    deadline: day(r.deadline),
    projectUrl: str(r.project_url),
    closed: Boolean(r.closed),
    currentPhase: str(r.current_phase),
    phaseDue: day(r.phase_due),
  }
}

export async function loadTeamProjects(memberId: string): Promise<TeamProjectSummary[]> {
  const rows = await teamDb({ memberId })`SELECT * FROM team.my_projects()`
  return rows.map(summary)
}

export interface TeamPhase {
  id: string
  name: string
  description: string | null
  dueDate: string | null
  status: 'waiting' | 'running' | 'done'
  doneAt: string | null
  tasks: { body: string; done: boolean }[]
}

export interface TeamWorkItem {
  id: string
  body: string
  status: string
  proposedBy: 'client' | 'admin'
  updatedAt: string
  /** TM05: poslané Kryštofovi ke schválení, ještě nevyřízené. */
  teamReviewAt: string | null
  /** TM05: Kryštof vrátil s poznámkou. */
  teamReturnedAt: string | null
  teamReturnNote: string | null
}

/** Řádek z team.project_work_items → položka Procesu pro člověka z týmu. */
export function toTeamWorkItem(w: TeamRow): TeamWorkItem {
  return {
    id: String(w.id),
    body: String(w.body),
    status: String(w.status),
    proposedBy: w.proposed_by === 'client' ? 'client' : 'admin',
    updatedAt: iso(w.updated_at) ?? new Date(0).toISOString(),
    teamReviewAt: iso(w.team_review_at),
    teamReturnedAt: iso(w.team_returned_at),
    teamReturnNote: str(w.team_return_note),
  }
}

export interface TeamMediaItem {
  id: string
  kind: string
  caption: string | null
  width: number | null
  height: number | null
}

export interface TeamDocumentItem {
  id: string
  kind: 'dokument' | 'podklad'
  title: string
  mime: string
  sizeBytes: number
  note: string | null
  createdAt: string
}

export interface TeamProjectBundle {
  project: TeamProjectDetail
  phases: TeamPhase[]
  workItems: TeamWorkItem[]
  media: TeamMediaItem[]
  documents: TeamDocumentItem[]
}

const phaseStatus = (v: unknown): TeamPhase['status'] => (v === 'running' || v === 'done' ? v : 'waiting')

function parseTasks(v: unknown): TeamPhase['tasks'] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? (JSON.parse(v) as unknown[]) : []
  return list
    .filter((t): t is { body: unknown; done: unknown } => typeof t === 'object' && t !== null)
    .map((t) => ({ body: String(t.body ?? ''), done: t.done === true }))
}

/**
 * Detail přidělené zakázky: nejdřív hlavička (cizí zakázka = `null`, stránka
 * ukáže 404), pak čtyři části souběžně, každá ve vlastní transakci, ať chybějící
 * tabulka jedné části nepoloží ostatní.
 */
export async function loadTeamProject(memberId: string, projectId: string): Promise<TeamProjectBundle | null> {
  const db = teamDb({ memberId })
  const head = await db`SELECT * FROM team.project(${projectId})`
  const r = head[0]
  if (!r) return null
  const project: TeamProjectDetail = {
    ...summary(r),
    description: str(r.description),
    clientEmail: str(r.client_email),
    clientPhone: str(r.client_phone),
  }

  const [phases, workItems, media, documents] = await Promise.all([
    tolerant(async () => {
      const rows = await db`SELECT * FROM team.project_phases(${projectId})`
      return rows.map(
        (p): TeamPhase => ({
          id: String(p.id),
          name: String(p.name),
          description: str(p.description),
          dueDate: day(p.due_date),
          status: phaseStatus(p.status),
          doneAt: iso(p.done_at),
          tasks: parseTasks(p.tasks),
        }),
      )
    }, [] as TeamPhase[]),
    tolerant(async () => {
      const rows = await db`SELECT * FROM team.project_work_items(${projectId})`
      return rows.map(toTeamWorkItem)
    }, [] as TeamWorkItem[]),
    tolerant(async () => {
      const rows = await db`SELECT * FROM team.project_media(${projectId})`
      return rows.map(
        (m): TeamMediaItem => ({
          id: String(m.id),
          kind: String(m.kind),
          caption: str(m.caption),
          width: m.width == null ? null : Number(m.width),
          height: m.height == null ? null : Number(m.height),
        }),
      )
    }, [] as TeamMediaItem[]),
    tolerant(async () => {
      const rows = await db`SELECT * FROM team.project_documents(${projectId})`
      return rows.map(
        (d): TeamDocumentItem => ({
          id: String(d.id),
          kind: d.kind === 'podklad' ? 'podklad' : 'dokument',
          title: String(d.title),
          mime: String(d.mime),
          sizeBytes: Number(d.size_bytes ?? 0),
          note: str(d.note),
          createdAt: iso(d.created_at) ?? new Date(0).toISOString(),
        }),
      )
    }, [] as TeamDocumentItem[]),
  ])

  return { project, phases, workItems, media, documents }
}

export interface TeamProfile {
  id: string
  email: string
  name: string
  chatName: string | null
  phone: string | null
  hasPhoto: boolean
}

export async function loadTeamProfile(memberId: string): Promise<TeamProfile | null> {
  const rows = await teamDb({ memberId })`SELECT * FROM team.me()`
  const r = rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    email: String(r.email),
    name: String(r.name),
    chatName: str(r.chat_name),
    phone: str(r.phone),
    hasPhoto: Boolean(r.has_photo),
  }
}
