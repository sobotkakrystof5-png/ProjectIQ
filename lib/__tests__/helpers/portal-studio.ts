import fs from 'fs'
import path from 'path'
import type { PGlite } from '@electric-sql/pglite'

/**
 * Migrace prostoru po 146, na které odkazuje `scripts/portal-grants.sql`:
 * kontakt na Kryštofa (149, KP18), Proces (150, KP19), záznam práce (151, KP20) a společný kalendář (153, KP22) obrázky projektu (154, KP23), dokumenty s podklady (155, KP24) a novinky ZakazIQ (183, R-195). Potřebuje je každý
 * test, který práva pouští celá (a má už 124). Bez `admin_settings` (testy,
 * které ji nemají) se založí ta nejmenší z migrace 107.
 */
export async function preparePortalStudio(db: PGlite): Promise<void> {
  await db.exec('CREATE TABLE IF NOT EXISTS admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now())')
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../../../migrations/149_portal_kontakt.sql'), 'utf8'))
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../../../migrations/150_portal_proces.sql'), 'utf8'))
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../../../migrations/151_cas_prace.sql'), 'utf8'))
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../../../migrations/153_portal_kalendar.sql'), 'utf8'))
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../../../migrations/154_obrazky_projektu.sql'), 'utf8'))
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../../../migrations/155_dokumenty_a_podklady.sql'), 'utf8'))
  await db.exec(fs.readFileSync(path.resolve(__dirname, '../../../migrations/183_portal_novinky.sql'), 'utf8'))
}
