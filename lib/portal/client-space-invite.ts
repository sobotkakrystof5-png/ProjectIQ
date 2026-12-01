import 'server-only'

import { randomUUID } from 'crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { adminActorEmail } from '@/lib/auth'
import { sql } from '@/lib/db'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { vizeonMailConfigured } from '@/lib/admin/vizeon-mail'
import { generateInviteCode, inviteExpiry, InviteConfigError } from '@/lib/portal/invite'
import { PORTAL_INVITE_DELAY_MS } from '@/lib/portal/invite-delay'
import { type PortalInviteDelivery } from '@/lib/portal/project-access'
import { deferAfterUndo, sealInvite } from '@/lib/admin/deferred-jobs'
import { isAdminEmail } from '@/lib/supabase/config'
import { withPeriod } from '@/lib/ws/sentence'

// Pozvání klienta do prostoru k jedné zakázce (KP11, R-121). Volá ho tlačítko
// „Pozvat do prostoru" v detailu zakázky (`app/portal-admin-actions.ts`)
// a potvrzení poptávky (`confirmWebLead`, R-161). Přihlášení admina ověřuje
// volající; tady se běží vlastníkem tabulek (`lib/db`, `lib/admin/db`).

const nameSchema = z.string().trim().min(1, 'Napište prosím název firmy.').max(200, 'Název může mít nejvýše 200 znaků.')
export const inviteEmailSchema = z.string().trim().toLowerCase().email('Zadejte platný e-mail.').max(320)
const idSchema = z.string().uuid()

const PATH = '/dashboard/klientsky-prostor'

export function portalAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || '').replace(/\/+$/, '')
}

/** Pozvánka vázaná na e-mail. Kód se vrací jen tady, v databázi je jen jeho HMAC. */
export function prepareInvite(
  clientId: string,
  email: string,
  role: 'owner' | 'member',
  createdBy: string,
): { query: AdminQuery; url: string; expiresAt: Date } {
  const { code, hash } = generateInviteCode()
  const expires = inviteExpiry()
  return {
    query: q`
      INSERT INTO portal.invites (client_id, code_hash, email, role, created_by, expires_at)
      VALUES (${clientId}, ${hash}, ${email}, ${role}, ${createdBy}, ${expires.toISOString()})
      RETURNING id
    `,
    url: `${portalAppUrl()}/klient/pozvanka/${code}`,
    expiresAt: expires,
  }
}

export type ClientSpaceInviteResult =
  | {
      success: true
      mode: 'invite' | 'new_project'
      email: string
      inviteId: string | null
      /** Odkaz pro ruční poslání; u pozvánky obsahuje kód a víc už ho nikdo nezjistí. */
      url: string
      /** `false` = e-mail neodejde (chybí klíč Resendu), odkaz je potřeba poslat ručně. */
      emailScheduled: boolean
      /** Zakázku propojila až tahle akce, takže „Zpět" ji zase odpojí. */
      unlinkOnUndo: boolean
    }
  | {
      success: false
      error: string
      /** E-mail už patří do prostoru této firmy: připojit zakázku tam smí jen výslovné potvrzení. */
      confirmClient?: { id: string; name: string }
    }

export type ClientSpaceInviteOptions = {
  /** Text e-mailu: obyčejná pozvánka, nebo potvrzení poptávky s pozvánkou (R-161). */
  variant?: 'invite' | 'confirmed'
  /** Odklad e-mailu kvůli „Zpět" v toastu. Potvrzení poptávky „Zpět" nemá. */
  delayMs?: number
  /** Název zakázky v e-mailu místo popisu z databáze. */
  projectTitle?: string
}

/**
 * Jedním krokem najde klienta (podle propojení zakázky, člena nebo čekající
 * pozvánky se stejným e-mailem), jinak ho založí; propojí zakázku a vytvoří
 * pozvánku vázanou na e-mail. Kdo už v prostoru je, pozvánku nedostane, jen
 * zprávu o nové zakázce. Heslo si klient nastaví sám; nikdo jiný ho nezná (D-K12).
 */
export async function inviteProjectToClientSpace(
  projectId: string,
  input: { company?: string; email: string; confirmClientId?: string; newSpace?: boolean },
  options: ClientSpaceInviteOptions = {},
): Promise<ClientSpaceInviteResult> {
  const p = idSchema.safeParse(projectId)
  if (!p.success) return { success: false, error: 'Neplatná zakázka.' }
  const e = inviteEmailSchema.safeParse(input?.email ?? '')
  if (!e.success) return { success: false, error: 'Zadejte e-mail klienta, na který pozvánka půjde.' }
  if (isAdminEmail(e.data)) return { success: false, error: 'Tenhle e-mail patří administraci. Zadejte e-mail klienta.' }
  const email = e.data
  const base = portalAppUrl()
  if (!/^https?:\/\//.test(base)) {
    return { success: false, error: 'Chybí adresa aplikace (NEXT_PUBLIC_APP_URL), odkaz v pozvánce by nefungoval.' }
  }

  try {
    const projectRows = await sql`
      SELECT client_name, coalesce(nullif(btrim(coalesce(description, '')), ''), client_name) AS title
      FROM projects WHERE id = ${p.data}
    `
    const project = projectRows[0] as { client_name: string; title: string } | undefined
    if (!project) return { success: false, error: 'Zakázka nebyla nalezena.' }
    const projectTitle = options.projectTitle?.trim() || project.title

    const linked = await sql`SELECT client_id FROM portal.projects WHERE id = ${p.data}`
    let clientId = (linked[0] as { client_id: string } | undefined)?.client_id ?? null
    let unlinkOnUndo = false
    let newClient: { id: string; name: string } | null = null

    if (!clientId) {
      if (!input?.newSpace) {
        // Stejný člověk = stejný klient, ať se jedna firma nerozpadne na víc prostorů.
        // Výjimka je jen výslovná volba „Nový prostor" (člověk pracuje pro dvě firmy, Z2).
        const known = await sql`
          SELECT client_id FROM (
            SELECT m.client_id, m.created_at FROM portal.members m
            JOIN portal.clients c ON c.id = m.client_id AND c.archived_at IS NULL
            WHERE lower(m.email) = ${email} AND m.removed_at IS NULL
            UNION ALL
            SELECT i.client_id, i.created_at FROM portal.invites i
            JOIN portal.clients c ON c.id = i.client_id AND c.archived_at IS NULL
            WHERE lower(i.email) = ${email} AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
          ) k ORDER BY created_at DESC LIMIT 1
        `
        clientId = (known[0] as { client_id: string } | undefined)?.client_id ?? null
        // Nikdy potichu: zakázka v cizím prostoru = uvidí ji lidé z jiné firmy.
        if (clientId && input?.confirmClientId !== clientId) {
          const named = await sql`SELECT name FROM portal.clients WHERE id = ${clientId}`
          const name = String((named[0] as { name: string } | undefined)?.name ?? '')
          return {
            success: false,
            error: `Tenhle e-mail už má prostor firmy ${withPeriod(name)} Zakázku tam uvidí všichni lidé z toho prostoru.`,
            confirmClient: { id: clientId, name },
          }
        }
      }
      if (!clientId) {
        const name = nameSchema.safeParse(input?.company?.trim() || project.client_name)
        if (!name.success) return { success: false, error: name.error.issues[0].message }
        newClient = { id: randomUUID(), name: name.data }
        clientId = newClient.id
      }
      unlinkOnUndo = true
    }

    // Nový klient ještě nikoho nemá, takže se na členy nemusí ptát.
    const [member, owners] = newClient
      ? [[], []]
      : await Promise.all([
          sql`SELECT 1 FROM portal.members WHERE client_id = ${clientId} AND lower(email) = ${email} AND removed_at IS NULL`,
          sql`SELECT 1 FROM portal.members WHERE client_id = ${clientId} AND removed_at IS NULL`,
        ])
    if (member.length && !unlinkOnUndo) return { success: false, error: 'Tenhle člověk už v prostoru je a zakázku vidí.' }

    // Založení klienta, propojení zakázky a pozvánka jdou jednou transakcí:
    // když cokoli selže, nezůstane po pokusu prázdný prostor ani napůl
    // propojená zakázka.
    const writes: AdminQuery[] = []
    if (newClient) writes.push(q`INSERT INTO portal.clients (id, name) VALUES (${newClient.id}, ${newClient.name})`)
    if (unlinkOnUndo) writes.push(q`SELECT portal.link_project(${clientId}, ${p.data})`)
    const invite = member.length ? null : prepareInvite(clientId, email, owners.length ? 'member' : 'owner', await adminActorEmail())
    if (invite) {
      // Nová pozvánka nahradí starou na stejný e-mail; platí vždy jen poslední odkaz.
      writes.push(q`
        UPDATE portal.invites SET revoked_at = now()
        WHERE client_id = ${clientId} AND lower(email) = ${email} AND used_at IS NULL AND revoked_at IS NULL
      `)
      writes.push(invite.query)
    }
    const results = await adminDb.batch(writes)

    const delivery: PortalInviteDelivery = invite
      ? {
          mode: 'invite',
          variant: options.variant === 'confirmed' ? 'confirmed' : 'invite',
          projectId: p.data,
          clientId,
          inviteId: String((results[results.length - 1][0] as { id: string }).id),
          email,
          url: invite.url,
          projectTitle,
          expiresAt: invite.expiresAt,
        }
      : {
          mode: 'new_project',
          projectId: p.data,
          clientId,
          inviteId: null,
          email,
          url: `${base}/klient/projekt/${p.data}`,
          projectTitle,
          expiresAt: null,
        }

    const emailScheduled = vizeonMailConfigured()
    if (emailScheduled) {
      // Výchozí odklad je o 3 s delší než odpočet „Zpět" v toastu, ať kliknutí
      // v poslední vteřině stihne dojít na server.
      const delay = options.delayMs ?? PORTAL_INVITE_DELAY_MS + 3_000
      // Záměr jde do fronty (Z6). Odkaz s kódem zná jen paměť téhle funkce
      // a zašifrovaná kopie v řádku (`sealInvite`); po doručení se smaže.
      await deferAfterUndo({
        kind: 'portal_invite',
        refId: p.data,
        delayMs: delay,
        payload: sealInvite(delivery),
        memo: delivery,
      })
    }

    revalidatePath(`/dashboard/${p.data}`)
    revalidatePath(`${PATH}/${clientId}`)
    return {
      success: true,
      mode: delivery.mode,
      email,
      inviteId: delivery.inviteId,
      url: delivery.url,
      emailScheduled,
      unlinkOnUndo,
    }
  } catch (err) {
    if (err instanceof InviteConfigError) {
      return { success: false, error: 'Chybí nastavení PORTAL_INVITE_PEPPER. Doplňte ho do prostředí a zkuste to znovu.' }
    }
    const code = (err as { code?: string }).code
    if (code === '23505') return { success: false, error: 'Zakázka už patří jinému klientovi.' }
    if (code === '42P01' || code === '3F000') {
      return { success: false, error: 'Klientský prostor v databázi ještě není (chybí migrace 095).' }
    }
    console.error('[portal] pozvání do prostoru selhalo:', err instanceof Error ? err.name : 'unknown')
    return { success: false, error: 'Klienta se nepodařilo pozvat. Zkuste to prosím znovu.' }
  }
}
