import fs from 'fs'
import path from 'path'
import type { PGlite } from '@electric-sql/pglite'

/**
 * Kontakt na Kryštofa v prostoru (migrace 149, KP18). `scripts/portal-grants.sql`
 * dává právo na `portal.studio`, takže ji potřebuje každý test, který práva
 * pouští celá. Bez `admin_settings` (testy, které ji nemají) se založí ta
 * nejmenší z migrace 107.
 */
export async function preparePortalStudio(db: PGlite): Promise<void> {
  await db.exec('CREATE TABLE IF NOT EXISTS admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now())')
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../../../migrations/149_portal_kontakt.sql'), 'utf8'))
}
