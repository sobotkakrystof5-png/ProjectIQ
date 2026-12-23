import { z } from 'zod'

// Tým na straně adminu (R-214, TM01): typy, ověření vstupů a texty.
// Čisté funkce bez databáze, ať jdou testovat bez sítě.

export const TEAM_STATUSES = ['invited', 'active', 'disabled'] as const
export type TeamStatus = (typeof TEAM_STATUSES)[number]

export const TEAM_STATUS_LABEL: Record<TeamStatus, string> = {
  invited: 'Pozvaný',
  active: 'Aktivní',
  disabled: 'Vypnutý',
}

export const teamIdSchema = z.string().uuid()

export const inviteMemberSchema = z.object({
  name: z.string().trim().min(1, 'Napište jméno člověka.').max(120, 'Jméno může mít nejvýše 120 znaků.'),
  email: z.string().trim().toLowerCase().email('Zadejte platný e-mail.').max(320, 'E-mail je moc dlouhý.'),
})
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>

export const ndaSchema = z.object({
  id: teamIdSchema,
  // Den podpisu `YYYY-MM-DD`, nebo null = NDA chybí.
  on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Zadejte datum podpisu.')
    .nullable(),
})

export const assignSchema = z.object({
  projectId: teamIdSchema,
  memberId: teamIdSchema.nullable(),
})

export type TeamMemberRow = {
  id: string
  name: string
  email: string
  status: TeamStatus
  ndaOn: string | null
  createdAt: string
  activatedAt: string | null
  /** Rozpracované přidělené zakázky (bez uzavřených). */
  openProjects: number
  /** Do kdy platí poslední nepoužitá pozvánka; null = žádná. */
  inviteExpiresAt: string | null
}

export type TeamResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

/** Věta pod jménem v seznamu lidí: co se s člověkem právě děje. */
export function memberLine(m: Pick<TeamMemberRow, 'status' | 'openProjects' | 'inviteExpiresAt'>, now: Date = new Date()): string {
  if (m.status === 'disabled') {
    return m.openProjects > 0
      ? `Vypnutý, pořád má ${projectsWord(m.openProjects)}. Přeřaďte je jinému.`
      : 'Vypnutý, do týmu se nedostane.'
  }
  if (m.status === 'invited') {
    if (!m.inviteExpiresAt) return 'Pozvánka propadla. Pošlete novou.'
    return new Date(m.inviteExpiresAt).getTime() > now.getTime()
      ? 'Pozvánka čeká na přijetí.'
      : 'Pozvánka propadla. Pošlete novou.'
  }
  return m.openProjects > 0 ? `Má na starost ${projectsWord(m.openProjects)}.` : 'Zatím nemá žádnou zakázku.'
}

export function projectsWord(n: number): string {
  if (n === 1) return '1 zakázku'
  if (n >= 2 && n <= 4) return `${n} zakázky`
  return `${n} zakázek`
}

/** Zobrazené jméno pro klienta (D-T12): jméno v chatu, jinak celé jméno. */
export function displayName(m: { name: string; chatName?: string | null }): string {
  return (m.chatName ?? '').trim() || m.name.trim()
}
