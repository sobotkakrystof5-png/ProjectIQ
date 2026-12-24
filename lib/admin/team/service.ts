import 'server-only'

import { adminActorEmail } from '@/lib/auth'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { cancelDeferred } from '@/lib/admin/deferred'
import { sendVizeonMail, vizeonMailConfigured, type SendResult, type VizeonMail } from '@/lib/admin/vizeon-mail'
import { createNotification } from '@/lib/notifications'
import { portalAppUrl } from '@/lib/portal/client-space-invite'
import { isAdminEmail } from '@/lib/supabase/config'
import { generateTeamInviteCode, teamInviteExpiry, teamInviteUrl, TeamInviteConfigError } from '@/lib/team/invite'
import { renderTeamInviteEmail } from './invite-email'
import {
  assignSchema,
  inviteMemberSchema,
  ndaSchema,
  teamIdSchema,
  type TeamMemberRow,
  type TeamResult,
  type TeamStatus,
} from './model'

// Tým na straně adminu (R-214, TM01). Běží vlastníkem tabulek / admin_app
// (`lib/admin/db`); přihlášení admina ověřuje volající (`app/team-actions.ts`).

let teamReady: boolean | null = null

/** Je v databázi schéma týmu (migrace 195)? Pamatuje si jen kladný výsledek. */
export async function isTeamReady(): Promise<boolean> {
  if (teamReady) return true
  const rows = await adminDb`SELECT to_regclass('team.members') IS NOT NULL AS ok`
  teamReady = (rows[0] as { ok: boolean } | undefined)?.ok === true
  return teamReady
}

/** Jen pro testy. */
export function resetTeamReadyForTests(): void {
  teamReady = null
}

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v))

function failed(err: unknown, what: string): { ok: false; error: string } {
  if (err instanceof TeamInviteConfigError) {
    return { ok: false, error: 'Chybí nastavení TEAM_INVITE_PEPPER. Doplňte ho do prostředí a zkuste to znovu.' }
  }
  console.error(`[tým] ${what} selhalo:`, err instanceof Error ? err.message : 'unknown')
  return { ok: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
}

// ------------------------------------------------------------------ Lidé

export async function listTeamMembers(): Promise<TeamMemberRow[]> {
  const rows = await adminDb`
    SELECT m.id::text AS id, m.name, m.email, m.status, m.nda_on::text AS nda_on,
           m.created_at, m.activated_at,
           (SELECT count(*)::int FROM public.projects p WHERE p.team_member_id = m.id AND p.closed_at IS NULL) AS open_projects,
           (SELECT max(i.expires_at) FROM team.invites i
             WHERE i.member_id = m.id AND i.used_at IS NULL AND i.revoked_at IS NULL) AS invite_expires_at
    FROM team.members m
    ORDER BY m.status = 'disabled', m.name
  `
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    email: String(r.email),
    status: r.status as TeamStatus,
    ndaOn: r.nda_on ? String(r.nda_on) : null,
    createdAt: iso(r.created_at) ?? '',
    activatedAt: iso(r.activated_at),
    openProjects: Number(r.open_projects ?? 0),
    inviteExpiresAt: iso(r.invite_expires_at),
  }))
}

// ------------------------------------------------------------------ Pozvánka

/** Za jak dlouho po kliknutí odejde e-mail (toast se Zpět drží 10 s). */
export const TEAM_INVITE_DELAY_MS = 13_000

export type TeamInviteDelivery = {
  memberId: string
  inviteId: string
  name: string
  email: string
  url: string
  expiresAt: string
}

export type InviteOutcome = {
  memberId: string
  inviteId: string
  /** Člověk vznikl teď (Zpět ho smaže), nebo šlo o novou pozvánku pro pozvaného. */
  created: boolean
  emailScheduled: boolean
  /** Odkaz, kdyby e-mail nešel poslat (bez klíče Resendu). */
  url: string
  delivery: TeamInviteDelivery
}

/**
 * Pozve člověka do týmu: založí ho (nebo použije čekajícího pozvaného),
 * zruší jeho starší pozvánky a vytvoří novou vázanou na e-mail. E-mail
 * neodesílá; to dělá volající přes frontu odkladu (Zpět).
 */
export async function inviteTeamMember(raw: unknown): Promise<TeamResult<InviteOutcome>> {
  const parsed = inviteMemberSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte jméno a e-mail.' }
  const { name, email } = parsed.data
  if (isAdminEmail(email)) return { ok: false, error: 'Tenhle e-mail patří administraci. Zadejte e-mail člověka z týmu.' }
  const base = portalAppUrl()
  if (!/^https?:\/\//.test(base)) {
    return { ok: false, error: 'Chybí adresa aplikace (NEXT_PUBLIC_APP_URL), odkaz v pozvánce by nefungoval.' }
  }

  try {
    const existing = await adminDb`SELECT id::text AS id, status FROM team.members WHERE email = ${email}`
    const found = existing[0] as { id: string; status: TeamStatus } | undefined
    if (found?.status === 'active') return { ok: false, error: 'Tenhle člověk už v týmu je.' }
    if (found?.status === 'disabled') {
      return { ok: false, error: 'Tenhle člověk je vypnutý. Zapněte ho v seznamu lidí, pozvánka pak nebude potřeba.' }
    }

    const { code, hash } = generateTeamInviteCode()
    const expiresAt = teamInviteExpiry()
    const actor = await adminActorEmail()
    const writes: AdminQuery[] = []
    let memberId = found?.id ?? null
    if (memberId) {
      writes.push(q`UPDATE team.members SET name = ${name}, updated_at = now() WHERE id = ${memberId}`)
      writes.push(q`
        UPDATE team.invites SET revoked_at = now()
        WHERE member_id = ${memberId} AND used_at IS NULL AND revoked_at IS NULL
      `)
      writes.push(q`
        INSERT INTO team.invites (member_id, code_hash, email, created_by, expires_at)
        VALUES (${memberId}, ${hash}, ${email}, ${actor}, ${expiresAt.toISOString()})
        RETURNING id::text AS id, member_id::text AS member_id
      `)
    } else {
      writes.push(q`
        WITH m AS (
          INSERT INTO team.members (name, email) VALUES (${name}, ${email}) RETURNING id
        )
        INSERT INTO team.invites (member_id, code_hash, email, created_by, expires_at)
        SELECT m.id, ${hash}, ${email}, ${actor}, ${expiresAt.toISOString()} FROM m
        RETURNING id::text AS id, member_id::text AS member_id
      `)
    }
    const results = await adminDb.batch(writes)
    const row = results[results.length - 1][0] as { id: string; member_id: string }
    memberId = row.member_id

    const url = teamInviteUrl(base, code)
    const delivery: TeamInviteDelivery = { memberId, inviteId: row.id, name, email, url, expiresAt: expiresAt.toISOString() }
    return {
      ok: true,
      memberId,
      inviteId: row.id,
      created: !found,
      emailScheduled: vizeonMailConfigured(),
      url,
      delivery,
    }
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return { ok: false, error: 'Tenhle e-mail už v týmu je.' }
    return failed(err, 'pozvání')
  }
}

/** Zpět u pozvání: e-mail neodejde, pozvánka neplatí, nově založený člověk zmizí. */
export async function undoTeamInvite(inviteId: string, created: boolean): Promise<TeamResult> {
  const id = teamIdSchema.safeParse(inviteId)
  if (!id.success) return { ok: false, error: 'Neplatná pozvánka.' }
  try {
    await cancelDeferred('team_invite', id.data)
    const rows = await adminDb`
      UPDATE team.invites SET revoked_at = now()
      WHERE id = ${id.data} AND used_at IS NULL
      RETURNING member_id::text AS member_id
    `
    const memberId = (rows[0] as { member_id: string } | undefined)?.member_id
    if (!memberId) return { ok: false, error: 'Pozvánku už člověk přijal, vrátit ji nejde.' }
    if (created) {
      await adminDb`
        DELETE FROM team.members m
        WHERE m.id = ${memberId} AND m.status = 'invited' AND m.auth_user_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.team_member_id = m.id)
          AND NOT EXISTS (SELECT 1 FROM team.assignments a WHERE a.to_member = m.id OR a.from_member = m.id)
      `
    }
    return { ok: true }
  } catch (err) {
    return failed(err, 'vrácení pozvánky')
  }
}

/**
 * Odešle pozvánku (obsluha fronty odkladu). Neodejde, když ji mezitím někdo
 * zrušil, nahradil novou nebo když člověk propadl do vypnutých.
 */
export async function deliverTeamInvite(
  job: TeamInviteDelivery,
  send: (mail: VizeonMail) => Promise<SendResult> = sendVizeonMail,
): Promise<'sent' | 'cancelled' | 'failed'> {
  const still = await adminDb`
    SELECT 1 FROM team.invites i JOIN team.members m ON m.id = i.member_id
    WHERE i.id = ${job.inviteId} AND i.used_at IS NULL AND i.revoked_at IS NULL
      AND i.expires_at > now() AND m.status = 'invited'
  `
  if (!still.length) return 'cancelled'

  let result: SendResult
  try {
    const mail = renderTeamInviteEmail({ name: job.name, email: job.email, url: job.url, expiresAt: new Date(job.expiresAt) })
    result = await send({ to: job.email, ...mail, idempotencyKey: `team-invite-${job.inviteId}` })
  } catch (err) {
    result = { ok: false, error: err instanceof Error ? err.message : 'neznámá chyba' }
  }
  if (result.ok) return 'sent'

  console.error('[tým] pozvánka neodešla:', result.error)
  await createNotification({
    type: 'team_invite_failed',
    title: 'Pozvánka do týmu neodešla',
    body: `E-mail pro ${job.email} se nepodařilo poslat. Pošlete pozvánku znovu v sekci Tým.`.slice(0, 500),
    link: '/dashboard/tym',
  })
  return 'failed'
}

// ------------------------------------------------------------------ Stav a NDA

/**
 * Vypnutí platí hned (D-T11): databáze pustí jen aktivního člověka, takže při
 * dalším kliknutí nedostane žádná data. Čekající pozvánky propadnou.
 * Zapnutí vrátí člověka do stavu podle toho, jestli už pozvánku přijal.
 */
export async function setMemberEnabled(memberId: string, enabled: boolean): Promise<TeamResult<{ previous: TeamStatus }>> {
  const id = teamIdSchema.safeParse(memberId)
  if (!id.success) return { ok: false, error: 'Neplatný člověk.' }
  try {
    const before = await adminDb`SELECT m.status, (to_jsonb(m) ->> 'anonymized_at') IS NOT NULL AS anonymized FROM team.members m WHERE m.id = ${id.data}`
    const row = before[0] as { status: TeamStatus; anonymized: boolean } | undefined
    const previous = row?.status
    if (!previous) return { ok: false, error: 'Člověk nebyl nalezen.' }
    if (enabled && row.anonymized) {
      return { ok: false, error: 'Údaje tohoto člověka jsou po třech letech od odchodu smazané. Pozvěte ho znovu jako nového.' }
    }
    if (enabled) {
      await adminDb`
        UPDATE team.members
        SET status = CASE WHEN auth_user_id IS NULL THEN 'invited' ELSE 'active' END,
            disabled_at = NULL, updated_at = now()
        WHERE id = ${id.data}
      `
    } else {
      await adminDb.batch([
        q`UPDATE team.members SET status = 'disabled', disabled_at = now(), updated_at = now() WHERE id = ${id.data}`,
        q`UPDATE team.invites SET revoked_at = now() WHERE member_id = ${id.data} AND used_at IS NULL AND revoked_at IS NULL`,
      ])
    }
    return { ok: true, previous }
  } catch (err) {
    return failed(err, 'změna stavu')
  }
}

/** Zpět u vypnutí a zapnutí: vrátí přesně původní stav (pozvánky se neobnovují). */
export async function restoreMemberStatus(memberId: string, previous: TeamStatus): Promise<TeamResult> {
  const id = teamIdSchema.safeParse(memberId)
  if (!id.success) return { ok: false, error: 'Neplatný člověk.' }
  try {
    await adminDb`
      UPDATE team.members
      SET status = CASE WHEN ${previous} = 'active' AND auth_user_id IS NULL THEN 'invited' ELSE ${previous} END,
          disabled_at = CASE WHEN ${previous} = 'disabled' THEN coalesce(disabled_at, now()) END,
          updated_at = now()
      WHERE id = ${id.data}
    `
    return { ok: true }
  } catch (err) {
    return failed(err, 'vrácení stavu')
  }
}

export async function setMemberNda(raw: unknown): Promise<TeamResult> {
  const parsed = ndaSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné datum.' }
  try {
    const rows = await adminDb`
      UPDATE team.members SET nda_on = ${parsed.data.on}::date, updated_at = now()
      WHERE id = ${parsed.data.id} RETURNING id
    `
    return rows.length ? { ok: true } : { ok: false, error: 'Člověk nebyl nalezen.' }
  } catch (err) {
    return failed(err, 'NDA')
  }
}

// ------------------------------------------------------------------ Přidělení zakázky

export type ProjectTeam = {
  current: { id: string; name: string; status: TeamStatus } | null
  options: { id: string; name: string; status: TeamStatus }[]
  lastChange: { at: string; by: string | null } | null
}

export async function projectTeam(projectId: string): Promise<ProjectTeam | null> {
  const id = teamIdSchema.safeParse(projectId)
  if (!id.success || !(await isTeamReady())) return null
  const [cur, opts, last] = await adminDb.batch([
    q`
      SELECT m.id::text AS id, m.name, m.status
      FROM public.projects p JOIN team.members m ON m.id = p.team_member_id
      WHERE p.id = ${id.data}
    `,
    q`SELECT id::text AS id, name, status FROM team.members WHERE status <> 'disabled' ORDER BY name`,
    q`SELECT changed_at, changed_by FROM team.assignments WHERE project_id = ${id.data} ORDER BY changed_at DESC LIMIT 1`,
  ])
  const c = cur[0] as { id: string; name: string; status: TeamStatus } | undefined
  const l = last[0] as { changed_at: unknown; changed_by: string | null } | undefined
  return {
    current: c ?? null,
    options: (opts as { id: string; name: string; status: TeamStatus }[]).map((o) => ({ id: o.id, name: o.name, status: o.status })),
    lastChange: l ? { at: iso(l.changed_at) ?? '', by: l.changed_by } : null,
  }
}

/**
 * Přidělí zakázku člověku z týmu, nebo ji odebere (`memberId` null). Starý
 * člověk ztratí přístup hned (D-T11). Každá změna jde do historie.
 */
export async function assignProject(raw: unknown): Promise<TeamResult<{ previous: string | null; changed: boolean }>> {
  const parsed = assignSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Neplatná zakázka nebo člověk.' }
  const { projectId, memberId } = parsed.data
  try {
    const [proj, member] = await adminDb.batch([
      q`SELECT team_member_id::text AS current FROM public.projects WHERE id = ${projectId}`,
      memberId ? q`SELECT status FROM team.members WHERE id = ${memberId}` : q`SELECT 'none'::text AS status`,
    ])
    const p = proj[0] as { current: string | null } | undefined
    if (!p) return { ok: false, error: 'Zakázka nebyla nalezena.' }
    const status = (member[0] as { status: string } | undefined)?.status
    if (memberId && !status) return { ok: false, error: 'Člověk nebyl nalezen.' }
    if (status === 'disabled') return { ok: false, error: 'Vypnutému člověku zakázku přidělit nejde.' }
    const previous = p.current ?? null
    if (previous === memberId) return { ok: true, previous, changed: false }

    const actor = await adminActorEmail()
    await adminDb.batch([
      q`UPDATE public.projects SET team_member_id = ${memberId}::uuid WHERE id = ${projectId}`,
      q`
        INSERT INTO team.assignments (project_id, from_member, to_member, changed_by)
        VALUES (${projectId}, ${previous}::uuid, ${memberId}::uuid, ${actor})
      `,
    ])
    return { ok: true, previous, changed: true }
  } catch (err) {
    return failed(err, 'přidělení zakázky')
  }
}
