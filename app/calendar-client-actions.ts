'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { sql } from '@/lib/db'

// Události, které vidí klient v klientském prostoru (KP22, R-162, D-K21).
// V okně události v adminu Kryštof přepne „Ukázat klientovi" a vybere zakázku;
// klient pak vidí jen název a poznámku určené pro něj, čas a odkaz na Google
// Meet. Interní název a popis, kontakt, pozvánky ani ostatní události ne.
// Samostatná akce vedle `createCalendarEvent` / `updateCalendarEvent`: velký
// SQL těch dvou zůstává beze změny a událost se nikdy neztratí kvůli téhle části.

export type ClientSpaceProject = { id: string; name: string; clientName: string }

export type ForClientResult = { ok: true } | { ok: false; error: string }

const MISSING = 'Ukázat událost klientovi půjde po nasazení databázové změny (migrace 153).'

function pgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined
}

/** Zakázky, které už mají přístup do klientského prostoru — jen k těm lze událost ukázat. */
export async function listClientSpaceProjects(): Promise<ClientSpaceProject[]> {
  await requireAuth()
  try {
    const rows = await sql`
      SELECT p.id::text AS id, p.name, c.name AS client_name
      FROM portal.projects p JOIN portal.clients c ON c.id = p.client_id
      WHERE c.archived_at IS NULL
      ORDER BY p.name
      LIMIT 300
    `
    return rows.map((r) => ({ id: String(r.id), name: String(r.name), clientName: String(r.client_name) }))
  } catch (err) {
    // Bez schématu portal (nebo bez práv) nemá klientský prostor kdo používat.
    if (pgCode(err) === '42P01' || pgCode(err) === '42501' || pgCode(err) === '3F000') return []
    throw err
  }
}

const inputSchema = z.object({
  eventId: z.string().uuid(),
  projectId: z.string().uuid().nullable(),
  visible: z.boolean(),
  title: z.string().trim().max(120, 'Název pro klienta může mít nejvýš 120 znaků.'),
  note: z.string().trim().max(500, 'Poznámka pro klienta může mít nejvýš 500 znaků.'),
})

export type ForClientInput = z.input<typeof inputSchema>

export async function setEventForClient(raw: ForClientInput): Promise<ForClientResult> {
  await requireAuth()
  const parsed = inputSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím údaje pro klienta.' }
  const { eventId, projectId, visible, title, note } = parsed.data

  if (visible) {
    if (!projectId) return { ok: false, error: 'Vyberte zakázku, ke které událost patří.' }
    if (!title) return { ok: false, error: 'Napište, jak se událost jmenuje u klienta.' }
    let linked: unknown[] = []
    try {
      linked = await sql`SELECT 1 AS ok FROM portal.projects WHERE id = ${projectId} LIMIT 1`
    } catch (err) {
      if (pgCode(err) !== '42P01' && pgCode(err) !== '42501') throw err
    }
    if (linked.length === 0) {
      return { ok: false, error: 'Tahle zakázka zatím nemá přístup do klientského prostoru. Nejdřív u zakázky pozvěte klienta.' }
    }
  }

  try {
    const rows = await sql`
      UPDATE calendar_events
      SET project_id = ${projectId}::uuid,
          client_visible = ${visible},
          client_title = ${title || null},
          client_note = ${note || null}
      WHERE id = ${eventId} AND event_type = 'manual' AND consultation_slot_id IS NULL
      RETURNING id
    `
    if (rows.length === 0) return { ok: false, error: 'Tuhle událost nejde ukázat klientovi. Konzultace a blokace klient vidí jinak.' }
  } catch (err) {
    if (pgCode(err) === '42703') return { ok: false, error: MISSING }
    console.error('[kalendář] událost pro klienta se neuložila:', err instanceof Error ? err.name : 'unknown')
    return { ok: false, error: 'Nastavení pro klienta se nepodařilo uložit. Zkuste to prosím znovu.' }
  }

  revalidatePath('/dashboard/calendar')
  revalidatePath('/dashboard')
  return { ok: true }
}
