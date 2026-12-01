'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { adminActorEmail, requireAuth } from '@/lib/auth'
import { sql } from '@/lib/db'
import { adminDb } from '@/lib/admin/db'
import { cancelDeferred } from '@/lib/admin/deferred'
import { InviteConfigError } from '@/lib/portal/invite'
import {
  inviteProjectToClientSpace,
  prepareInvite,
  type ClientSpaceInviteResult,
} from '@/lib/portal/client-space-invite'
import { isAdminEmail } from '@/lib/supabase/config'

// Správa klientských prostorů z adminu (KP05). Běží vlastníkem tabulek (lib/db),
// ne rolí portal_app. Každá akce začíná requireAuth().

type Result<T = object> = ({ success: true } & T) | { success: false; error: string }

const idSchema = z.string().uuid()
const nameSchema = z.string().trim().min(1, 'Napište prosím název firmy.').max(200, 'Název může mít nejvýše 200 znaků.')
const emailSchema = z.string().trim().toLowerCase().email('Zadejte platný e-mail.').max(320)

const PATH = '/dashboard/klientsky-prostor'

async function adminEmail(): Promise<string> {
  return adminActorEmail()
}

async function insertInvite(
  clientId: string,
  email: string,
  role: 'owner' | 'member',
): Promise<{ id: string; url: string; expiresAt: Date }> {
  const invite = prepareInvite(clientId, email, role, await adminEmail())
  const [rows] = await adminDb.batch([invite.query])
  return { id: String((rows[0] as { id: string }).id), url: invite.url, expiresAt: invite.expiresAt }
}

export async function createPortalClient(name: string): Promise<Result<{ id: string }>> {
  await requireAuth()
  const parsed = nameSchema.safeParse(name)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
  const rows = await sql`INSERT INTO portal.clients (name) VALUES (${parsed.data}) RETURNING id`
  revalidatePath(PATH)
  return { success: true, id: String((rows[0] as { id: string }).id) }
}

export async function linkProjectToClient(clientId: string, projectId: string): Promise<Result> {
  await requireAuth()
  const c = idSchema.safeParse(clientId)
  const p = idSchema.safeParse(projectId)
  if (!c.success || !p.success) return { success: false, error: 'Neplatná data.' }
  try {
    await sql`SELECT portal.link_project(${c.data}, ${p.data})`
  } catch (err) {
    const code = (err as { code?: string }).code
    if (code === '23505') return { success: false, error: 'Zakázka už patří jinému klientovi.' }
    if (code === 'P0002') return { success: false, error: 'Zakázka nebyla nalezena.' }
    console.error('[portal] propojení zakázky selhalo:', err instanceof Error ? err.name : 'unknown')
    return { success: false, error: 'Zakázku se nepodařilo propojit.' }
  }
  revalidatePath(`${PATH}/${c.data}`)
  return { success: true }
}

export async function unlinkProject(clientId: string, projectId: string): Promise<Result> {
  await requireAuth()
  const c = idSchema.safeParse(clientId)
  const p = idSchema.safeParse(projectId)
  if (!c.success || !p.success) return { success: false, error: 'Neplatná data.' }
  await sql`SELECT portal.unlink_project(${p.data})`
  revalidatePath(`${PATH}/${c.data}`)
  return { success: true }
}

/**
 * Vytvoří pozvánku. Odkaz s kódem se vrací jen tady, podruhé už ho nikdo nezjistí.
 * Pozvánka je vždy vázaná na e-mail (R-107, migrace 113): s tímhle e-mailem se
 * klient registruje a nikdo jiný ji neuplatní, ani když dostane odkaz přeposlaný.
 */
export async function createInvite(
  clientId: string,
  email: string,
  role: 'owner' | 'member',
): Promise<Result<{ url: string; expiresAt: string }>> {
  await requireAuth()
  const c = idSchema.safeParse(clientId)
  if (!c.success) return { success: false, error: 'Neplatný klient.' }
  const e = emailSchema.safeParse(email ?? '')
  if (!e.success) return { success: false, error: 'Zadejte e-mail, na který pozvánka půjde.' }
  // Klient nesmí dostat účet se stejným e-mailem jako admin (sdílený projekt Supabase).
  if (isAdminEmail(e.data)) return { success: false, error: 'Tenhle e-mail patří administraci. Zadejte e-mail klienta.' }
  const boundEmail = e.data
  if (role !== 'owner' && role !== 'member') return { success: false, error: 'Neplatná role.' }

  try {
    const exists = await sql`SELECT 1 FROM portal.clients WHERE id = ${c.data} AND archived_at IS NULL`
    if (!exists.length) return { success: false, error: 'Klient nebyl nalezen.' }
    const invite = await insertInvite(c.data, boundEmail, role)
    revalidatePath(`${PATH}/${c.data}`)
    return { success: true, url: invite.url, expiresAt: invite.expiresAt.toISOString() }
  } catch (err) {
    if (err instanceof InviteConfigError) {
      return { success: false, error: 'Chybí nastavení PORTAL_INVITE_PEPPER. Doplňte ho do prostředí a zkuste to znovu.' }
    }
    console.error('[portal] pozvánka selhala:', err instanceof Error ? err.name : 'unknown')
    return { success: false, error: 'Pozvánku se nepodařilo vytvořit.' }
  }
}

export type { ClientSpaceInviteResult }

/**
 * „Pozvat klienta do prostoru" z detailu zakázky (KP11, R-121). Jádro je
 * v `lib/portal/client-space-invite.ts`, stejné volá i potvrzení poptávky
 * (R-161). E-mail odchází z krystof@vizeon.cz po 10 s, do té doby jde všechno
 * vrátit. Heslo si klient nastaví sám; nikdo jiný ho nezná (D-K12).
 */
export async function inviteToClientSpace(
  projectId: string,
  input: { company?: string; email: string; confirmClientId?: string; newSpace?: boolean },
): Promise<ClientSpaceInviteResult> {
  await requireAuth()
  return inviteProjectToClientSpace(projectId, input)
}

/**
 * „Zpět" u pozvání: zruší pozvánku (e-mail pak neodejde, `deliverPortalInvite`
 * si stav přečte znovu) a odpojí zakázku, kterou propojilo až pozvání. Klienta,
 * kterého pozvání před chvílí založilo a nic dalšího nemá, smaže, ať se při
 * opakovaném „Zpět" nehromadí prázdné prostory.
 */
export async function undoClientSpaceInvite(
  projectId: string,
  inviteId: string | null,
  unlink: boolean,
): Promise<Result> {
  await requireAuth()
  const p = idSchema.safeParse(projectId)
  const i = inviteId === null ? null : idSchema.safeParse(inviteId)
  if (!p.success || (i && !i.success)) return { success: false, error: 'Neplatná data.' }

  const linked = await sql`SELECT client_id FROM portal.projects WHERE id = ${p.data}`
  const clientId = (linked[0] as { client_id: string } | undefined)?.client_id ?? null
  if (i?.success) {
    await sql`
      UPDATE portal.invites SET revoked_at = now()
      WHERE id = ${i.data} AND used_at IS NULL AND revoked_at IS NULL
    `
  }
  // Odložený e-mail se zruší rovnou ve frontě (Z6); doručení by ho i tak nepustilo.
  await cancelDeferred('portal_invite', p.data)
  if (unlink && clientId) {
    await sql`SELECT portal.unlink_project(${p.data})`
    await sql`
      DELETE FROM portal.clients c
      WHERE c.id = ${clientId} AND c.created_at > now() - interval '10 minutes'
        AND NOT EXISTS (SELECT 1 FROM portal.projects x WHERE x.client_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM portal.members x WHERE x.client_id = c.id)
        AND NOT EXISTS (
          SELECT 1 FROM portal.invites x WHERE x.client_id = c.id AND x.used_at IS NULL AND x.revoked_at IS NULL
        )
    `
  }
  revalidatePath(`/dashboard/${p.data}`)
  if (clientId) revalidatePath(`${PATH}/${clientId}`)
  return { success: true }
}

export async function revokeInvite(clientId: string, inviteId: string): Promise<Result> {
  await requireAuth()
  const c = idSchema.safeParse(clientId)
  const i = idSchema.safeParse(inviteId)
  if (!c.success || !i.success) return { success: false, error: 'Neplatná data.' }
  await sql`UPDATE portal.invites SET revoked_at = now() WHERE id = ${i.data} AND client_id = ${c.data} AND used_at IS NULL`
  revalidatePath(`${PATH}/${c.data}`)
  return { success: true }
}

export async function removeMember(clientId: string, memberId: string): Promise<Result> {
  await requireAuth()
  const c = idSchema.safeParse(clientId)
  const m = idSchema.safeParse(memberId)
  if (!c.success || !m.success) return { success: false, error: 'Neplatná data.' }
  await sql`UPDATE portal.members SET removed_at = now() WHERE id = ${m.data} AND client_id = ${c.data}`
  revalidatePath(`${PATH}/${c.data}`)
  return { success: true }
}

/** Odpověď klientovi do jeho prostoru (zpráva ve vlákně u zakázky). */
export async function replyToClient(projectId: string, body: string): Promise<Result> {
  await requireAuth()
  const p = idSchema.safeParse(projectId)
  const text = z.string().trim().min(1, 'Napište prosím zprávu.').max(2000, 'Zpráva může mít nejvýše 2000 znaků.').safeParse(body)
  if (!p.success) return { success: false, error: 'Neplatná zakázka.' }
  if (!text.success) return { success: false, error: text.error.issues[0].message }
  const linked = await sql`SELECT client_id FROM portal.projects WHERE id = ${p.data}`
  const clientId = (linked[0] as { client_id: string } | undefined)?.client_id
  if (!clientId) return { success: false, error: 'Zakázka není propojená s klientským prostorem.' }
  await sql`
    INSERT INTO portal.messages (client_id, project_id, author, body)
    VALUES (${clientId}, ${p.data}, 'admin', ${text.data})
  `
  revalidatePath(`/klient/projekt/${p.data}`)
  return { success: true }
}
