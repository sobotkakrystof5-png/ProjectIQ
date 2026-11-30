import 'server-only'
import { cache } from 'react'
import { contactFromStored, type ClientContact } from '@/lib/client-contact/schema'
import { portalDb, pq } from './db'

// Kontakt na Kryštofa v klientském prostoru (KP18, migrace 150). Kopie
// z admin_settings v jednořádkové portal.studio; čte se jen s nastaveným
// klientem (RLS). Bez migrace nebo bez práv se vrátí `null` a karta s kontaktem
// se neukáže — prostor kvůli tomu nespadne.

const TOLERATED = new Set(['42P01', '42501'])

export const loadStudio = cache(async (clientId: string): Promise<ClientContact | null> => {
  try {
    const [rows] = await portalDb({ clientId }).batch([
      // to_jsonb(řádek): sloupec photo_at (migrace 155) chybět smí, karta se ukáže s iniciálami.
      pq`SELECT to_jsonb(s) AS row FROM portal.studio s WHERE s.id = true`,
    ])
    return contactFromStored((rows[0] as { row?: unknown } | undefined)?.row)
  } catch (err) {
    const code = (err as { code?: string })?.code ?? ''
    if (code === '42501') console.error('[klient] kontakt: portal_app nemá práva, pusťte scripts/portal-create-role.js')
    if (TOLERATED.has(code)) return null
    throw err
  }
})
