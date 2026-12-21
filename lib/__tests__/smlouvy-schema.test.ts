import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

/**
 * Smlouvy (R-205, SM01): migrace 190 proti Postgresu (PGlite) — idempotence,
 * omezení, pojistky podepsané verze, záznamu podpisu a podepsané smlouvy,
 * výjimka pro úklid po retenci a práva role admin_app.
 */

const ROOT = path.resolve(__dirname, '../..')
const sql = fs.readFileSync(path.join(ROOT, 'migrations', '190_smlouvy.sql'), 'utf8')

let db: PGlite

async function one<T>(text: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(text, params)).rows[0]
}

async function newContract(over: Record<string, unknown> = {}): Promise<string> {
  const c: Record<string, unknown> = { kind: 'dilo', title: 'Smlouva o dílo — web', ...over }
  const row = await one<{ id: string }>(
    `INSERT INTO contracts (kind, title, status, signed_at) VALUES ($1, $2, $3, $4) RETURNING id`,
    [c.kind, c.title, c.status ?? 'draft', c.signed_at ?? null],
  )
  return row.id
}

async function newVersion(contractId: string, n = 1, sha: string | null = null): Promise<string> {
  const row = await one<{ id: string }>(
    `INSERT INTO contract_versions (contract_id, n, articles, content_sha256) VALUES ($1, $2, '[{"key":"predmet"}]', $3) RETURNING id`,
    [contractId, n, sha],
  )
  return row.id
}

/** Podepsaná smlouva: verze se zamrazí otiskem a vznikne záznam podpisu. */
async function signedContract(): Promise<{ id: string; versionId: string }> {
  const id = await newContract()
  const versionId = await newVersion(id, 1, 'a'.repeat(64))
  await db.query(
    `UPDATE contracts SET status = 'signed', signed_at = now(), signed_version_id = $2, current_version_id = $2 WHERE id = $1`,
    [id, versionId],
  )
  await db.query(`INSERT INTO contract_signatures (contract_id, version_id, content_sha256) VALUES ($1, $2, $3)`, [id, versionId, 'a'.repeat(64)])
  return { id, versionId }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app;
    CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text);
    CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text);
    CREATE TABLE offer_proposals (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  `)
  // Idempotence: 190 dvakrát po sobě.
  await db.exec(sql)
  await db.exec(sql)
})

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    BEGIN;
    SET LOCAL zakaziq.contract_purge = 'on';
    DELETE FROM contract_signatures;
    UPDATE contracts SET signed_version_id = NULL, current_version_id = NULL;
    DELETE FROM contracts;
    DELETE FROM signature_assets;
    DELETE FROM contract_templates;
    COMMIT;
  `)
})

describe('smlouvy — migrace 190', () => {
  it('založí všechny tabulky modelu', async () => {
    const { rows } = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'contract%' OR table_name = 'signature_assets' ORDER BY 1`,
    )
    expect(rows.map((r) => r.table_name)).toEqual([
      'contract_ai_calls', 'contract_chat', 'contract_examples', 'contract_files', 'contract_obligations',
      'contract_rule_suggestions', 'contract_rules', 'contract_signatures', 'contract_templates',
      'contract_versions', 'contracts', 'signature_assets',
    ])
  })

  it('hlídá druh, stav a podepsanou smlouvu bez data podpisu', async () => {
    await expect(newContract({ kind: 'najem' })).rejects.toThrow(/contracts_kind_check/)
    await expect(newContract({ status: 'neco', signed_at: '2026-12-20' })).rejects.toThrow(/contracts_status_check/)
    await expect(newContract({ status: 'active' })).rejects.toThrow(/contracts_signed_check/)
    await expect(newContract({ title: '' })).rejects.toThrow(/contracts_title_check/)
  })

  it('číslo smlouvy je jedinečné, koncept číslo mít nemusí', async () => {
    const a = await newContract()
    const b = await newContract()
    await db.query(`UPDATE contracts SET number = 'S2026001' WHERE id = $1`, [a])
    await expect(db.query(`UPDATE contracts SET number = 'S2026001' WHERE id = $1`, [b])).rejects.toThrow(/contracts_number_key/)
  })

  it('verze se číslují v rámci smlouvy, koncept jde upravit i smazat', async () => {
    const id = await newContract()
    const v1 = await newVersion(id, 1)
    await expect(newVersion(id, 1)).rejects.toThrow(/duplicate key/)
    await db.query(`UPDATE contract_versions SET summary = 'Úprava ceny' WHERE id = $1`, [v1])
    await db.query(`DELETE FROM contracts WHERE id = $1`, [id])
    expect((await db.query(`SELECT 1 FROM contract_versions WHERE id = $1`, [v1])).rows).toHaveLength(0)
  })

  it('podepsanou verzi nejde změnit ani smazat', async () => {
    const { versionId } = await signedContract()
    await expect(db.query(`UPDATE contract_versions SET articles = '[]' WHERE id = $1`, [versionId])).rejects.toThrow(/Podepsanou verzi/)
    await expect(db.query(`DELETE FROM contract_versions WHERE id = $1`, [versionId])).rejects.toThrow(/Podepsanou verzi/)
  })

  it('záznam podpisu jde jen přidat', async () => {
    const { id } = await signedContract()
    await expect(db.query(`UPDATE contract_signatures SET ip = '1.2.3.4' WHERE contract_id = $1`, [id])).rejects.toThrow(/Záznam podpisu/)
    await expect(db.query(`DELETE FROM contract_signatures WHERE contract_id = $1`, [id])).rejects.toThrow(/Záznam podpisu/)
  })

  it('podepsanou smlouvu nejde smazat, úklid po retenci ano', async () => {
    const { id } = await signedContract()
    await expect(db.query(`DELETE FROM contracts WHERE id = $1`, [id])).rejects.toThrow(/Podepsanou smlouvu/)
    await db.exec(`BEGIN; SET LOCAL zakaziq.contract_purge = 'on';`)
    await db.query(`DELETE FROM contract_signatures WHERE contract_id = $1`, [id])
    await db.query(`UPDATE contracts SET signed_version_id = NULL, current_version_id = NULL WHERE id = $1`, [id])
    await db.query(`DELETE FROM contracts WHERE id = $1`, [id])
    await db.exec(`COMMIT;`)
    expect((await db.query(`SELECT 1 FROM contracts WHERE id = $1`, [id])).rows).toHaveLength(0)
  })

  it('jen jedna platná šablona na druh a jen jeden aktivní podpis', async () => {
    await db.query(`INSERT INTO contract_templates (kind, title) VALUES ('nda', 'NDA v1')`)
    await expect(db.query(`INSERT INTO contract_templates (kind, title) VALUES ('nda', 'NDA v2')`)).rejects.toThrow(/contract_templates_active_kind_key/)
    await db.query(`INSERT INTO contract_templates (kind, title, active) VALUES ('nda', 'NDA v0', false)`)

    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L10 10"/></svg>'
    await db.query(`INSERT INTO signature_assets (svg, sha256) VALUES ($1, 'x')`, [svg])
    await expect(db.query(`INSERT INTO signature_assets (svg, sha256) VALUES ($1, 'y')`, [svg])).rejects.toThrow(/signature_assets_active_key/)
    await expect(db.query(`INSERT INTO signature_assets (svg, sha256, active) VALUES ('<script>alert(1)</script>xxxxxx', 'z', false)`)).rejects.toThrow(/signature_assets_svg_check/)
  })

  it('povinnost: opakování měsíčně potřebuje den, soubory jen pod smlouvy/', async () => {
    const id = await newContract()
    await db.query(`INSERT INTO contract_obligations (contract_id, title, recurrence, recurrence_day) VALUES ($1, 'Měsíční report', 'monthly', 5)`, [id])
    await expect(db.query(`INSERT INTO contract_obligations (contract_id, title, recurrence) VALUES ($1, 'Bez dne', 'monthly')`, [id])).rejects.toThrow(/recurrence_check/)
    const { remind_days } = await one<{ remind_days: number[] }>(`SELECT remind_days FROM contract_obligations WHERE contract_id = $1`, [id])
    expect(remind_days).toEqual([7, 1])
    await expect(db.query(
      `INSERT INTO contract_files (contract_id, kind, storage_path, mime, size_bytes, sha256) VALUES ($1, 'original', 'naklady/x.pdf', 'application/pdf', 10, 'h')`,
      [id],
    )).rejects.toThrow(/contract_files_path_check/)
  })

  it('admin_app smí pracovat se smlouvami, podpis jen číst a přidávat', async () => {
    const priv = async (table: string, p: string) =>
      (await one<{ ok: boolean }>(`SELECT has_table_privilege('admin_app', $1, $2) AS ok`, [table, p])).ok
    for (const t of ['contracts', 'contract_versions', 'contract_rules', 'contract_obligations', 'signature_assets']) {
      expect(await priv(t, 'SELECT')).toBe(true)
      expect(await priv(t, 'UPDATE')).toBe(true)
    }
    expect(await priv('contract_signatures', 'INSERT')).toBe(true)
    expect(await priv('contract_signatures', 'UPDATE')).toBe(false)
    expect(await priv('contract_signatures', 'DELETE')).toBe(false)
  })

  it('opakovaná migrace odebere UPDATE a DELETE na podpis i po výchozích právech jako v produkci (R-200)', async () => {
    const priv = async (p: string) =>
      (await one<{ ok: boolean }>(`SELECT has_table_privilege('admin_app', 'contract_signatures', $1) AS ok`, [p])).ok
    await db.exec('GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON contract_signatures TO admin_app')
    expect(await priv('UPDATE')).toBe(true)
    await db.exec(sql)
    expect(await priv('INSERT')).toBe(true)
    expect(await priv('UPDATE')).toBe(false)
    expect(await priv('DELETE')).toBe(false)
    expect(await priv('TRUNCATE')).toBe(false)
  })
})
