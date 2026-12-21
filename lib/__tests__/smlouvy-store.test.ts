import fs from 'fs'
import path from 'path'
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const issuer = vi.hoisted(() => ({
  configured: true,
  profile: {
    name: 'Kryštof Sobotka',
    tradeName: 'VIZEON',
    ico: '29977231',
    dic: '',
    address: 'Zkušební 1, Praha',
    registry: 'Zapsán v živnostenském rejstříku',
    email: 'k@example.cz',
    vatPayer: false,
  },
}))

vi.mock('@/lib/admin/invoice-issue', () => ({
  loadIssuerProfile: async () => issuer,
}))

vi.mock('@/lib/chat/storage', () => ({
  chatStorageConfigured: () => false,
  putObject: async () => {},
  deleteStoredFiles: async () => {},
  downloadFile: async () => null,
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import {
  createContract,
  deleteContractDraft,
  ensureDefaultTemplates,
  ensureRules,
  listContracts,
  loadContract,
  loadRules,
  loadTemplate,
  resetContractsReadyForTests,
  restoreContractVersion,
  saveContractMeta,
  saveContractVersion,
  saveRules,
  undoContractVersion,
  undoRulesSave,
} from '@/lib/admin/contracts/store'
import { loadActiveSignature, saveSignature, signBlockers, signContract, undoSignatureSave } from '@/lib/admin/contracts/sign'
import { addRuleSuggestion, decideRuleSuggestion, loadRuleSuggestions } from '@/lib/admin/contracts/learn'
import { EMPTY_PARTY } from '@/lib/admin/contracts/model'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Smlouvy (R-205): Pravidla s verzemi, výchozí vzory, koncept s verzemi
 * a Zpět, souběžné úpravy, podpis (otisk, číslo, zamrazení) a návrhy
 * z oprav — tentýž SQL jako v produkci, jen nad PGlite.
 */

const M190 = fs.readFileSync(path.join(process.cwd(), 'migrations/190_smlouvy.sql'), 'utf8')
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><path d="M1 1 L50 30" stroke="#000" fill="none"/></svg>'

let db: PGlite

const party = { ...EMPTY_PARTY, name: 'Salon Jana s.r.o.', address: 'Hlavní 1, Praha', ico: '12345678' }

async function draft(over: Partial<Parameters<typeof createContract>[0]> = {}) {
  const r = await createContract({
    kind: 'vlastni',
    title: 'Zkušební smlouva',
    contactId: null,
    projectId: null,
    offerId: null,
    templateId: null,
    rulesVersionId: null,
    counterparty: party,
    articles: [{ key: 'predmet', title: 'Předmět', body: 'Předmětem je {{predmet}}.' }],
    values: { predmet: 'web' },
    ...over,
  })
  if (!r.ok) throw new Error(r.error)
  return r
}

async function fakeSigned(contractId: string, versionId: string) {
  const pdf = new TextEncoder().encode('%PDF-zkouska')
  const stored: string[] = []
  const removed: string[] = []
  const res = await signContract({
    contractId,
    versionId,
    ip: '203.0.113.5',
    userAgent: 'vitest',
    authUserId: null,
    now: new Date('2026-12-21T09:00:00Z'),
    renderPdf: async () => pdf,
    store: { put: async (p) => void stored.push(p), remove: async (p) => void removed.push(p) },
  })
  return { res, stored, removed, pdf }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app;
    CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL DEFAULT '');
    CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL DEFAULT '');
    CREATE TABLE offer_proposals (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  `)
  await db.exec(M190)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
  resetContractsReadyForTests()
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    BEGIN;
    SET LOCAL zakaziq.contract_purge = 'on';
    DELETE FROM contract_signatures;
    DELETE FROM contract_files;
    UPDATE contracts SET signed_version_id = NULL, current_version_id = NULL;
    DELETE FROM contracts;
    DELETE FROM signature_assets;
    DELETE FROM contract_rule_suggestions;
    DELETE FROM contract_rules;
    DELETE FROM contract_templates;
    COMMIT;
  `)
})

describe('smlouvy — Pravidla', () => {
  it('první otevření založí výchozí text, uložení přidá verzi a Zpět ji smaže', async () => {
    const first = await ensureRules()
    expect(first.body).toContain('[DOPLNIT]')
    expect((await ensureRules()).id).toBe(first.id)
    const saved = await saveRules('## Platby\nZáloha podle nabídky.', null)
    expect(saved.ok).toBe(true)
    if (!saved.ok) return
    expect((await loadRules()).current?.id).toBe(saved.id)
    await undoRulesSave(saved.id)
    expect((await loadRules()).current?.id).toBe(first.id)
  })
})

describe('smlouvy — vzory', () => {
  it('výchozí vzory se založí jednou', async () => {
    await ensureDefaultTemplates()
    await ensureDefaultTemplates()
    const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM contract_templates WHERE kind = 'dilo'`)
    expect(rows[0].n).toBe(1)
    const t = await loadTemplate('dilo')
    expect(t?.articles.length).toBeGreaterThan(3)
  })
})

describe('smlouvy — koncept a verze', () => {
  it('uložení nad poslední verzí, souběh odmítne, Zpět vrátí předchozí', async () => {
    const c = await draft()
    const v2 = await saveContractVersion(c.id, {
      baseVersionId: c.versionId,
      articles: [{ key: 'predmet', title: 'Předmět', body: 'Nový text' }],
      values: {},
      author: 'krystof',
      summary: 'Úprava',
    })
    expect(v2).toMatchObject({ ok: true, n: 2, previousVersionId: c.versionId })
    // Druhé okno ukládá nad starou verzí.
    const stale = await saveContractVersion(c.id, { baseVersionId: c.versionId, articles: [], values: {}, author: 'krystof', summary: null })
    expect(stale.ok).toBe(false)
    if (!v2.ok) return
    await undoContractVersion(c.id, v2.versionId, c.versionId)
    const after = await loadContract(c.id)
    expect(after?.current?.id).toBe(c.versionId)
    expect(after?.versions.map((v) => v.n)).toEqual([1])
  })

  it('obnovení starší verze = nová verze se stejným obsahem', async () => {
    const c = await draft()
    const v2 = await saveContractVersion(c.id, { baseVersionId: c.versionId, articles: [{ key: 'x', title: 'X', body: 'y' }], values: {}, author: 'krystof', summary: null })
    if (!v2.ok) throw new Error(v2.error)
    const r = await restoreContractVersion(c.id, c.versionId, v2.versionId)
    expect(r.ok).toBe(true)
    const after = await loadContract(c.id)
    expect(after?.current?.n).toBe(3)
    expect(after?.current?.articles[0].key).toBe('predmet')
  })

  it('archiv: koncept je v Konceptech, hledání podle klienta', async () => {
    await draft()
    const drafts = await listContracts({ view: 'koncepty' })
    expect(drafts.items).toHaveLength(1)
    expect(drafts.counts.koncepty).toBe(1)
    expect((await listContracts({ view: 'vse', query: 'salon' })).items).toHaveLength(1)
    expect((await listContracts({ view: 'vse', query: '%' })).items).toHaveLength(0)
    expect((await listContracts({ view: 'platne' })).items).toHaveLength(0)
  })

  it('koncept jde smazat', async () => {
    const c = await draft()
    expect((await deleteContractDraft(c.id)).ok).toBe(true)
    expect(await loadContract(c.id)).toBeNull()
  })
})

describe('smlouvy — podpis', () => {
  it('bez podpisu v Profilu a s [DOPLNIT] podepsat nejde', async () => {
    const c = await draft({ values: {} })
    const blockers = await signBlockers(c.id)
    expect(blockers.join(' ')).toMatch(/\[DOPLNIT\]/)
    expect(blockers.join(' ')).toMatch(/podpis/)
    const { res } = await fakeSigned(c.id, c.versionId)
    expect(res.ok).toBe(false)
  })

  it('podpis zamrazí verzi, přidělí číslo, zapíše otisk a záznam', async () => {
    expect((await saveSignature(SVG)).ok).toBe(true)
    const c = await draft()
    const { res, stored, pdf } = await fakeSigned(c.id, c.versionId)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.number).toBe('S2026001')
    expect(res.pdfSha256).toBe(createHash('sha256').update(pdf).digest('hex'))
    expect(stored).toEqual([res.pdfPath])

    const after = await loadContract(c.id)
    expect(after?.status).toBe('active')
    expect(after?.signedVersionId).toBe(c.versionId)
    expect(after?.ourParty?.name).toContain('VIZEON')
    const sig = await db.query<{ ip: string; content_sha256: string }>(`SELECT ip, content_sha256 FROM contract_signatures WHERE contract_id = $1`, [c.id])
    expect(sig.rows[0]).toMatchObject({ ip: '203.0.113.5', content_sha256: res.contentSha256 })

    // Podepsanou smlouvu nejde upravit ani podepsat znovu, verze je zamrazená i v DB.
    const edit = await saveContractVersion(c.id, { baseVersionId: c.versionId, articles: [], values: {}, author: 'krystof', summary: null })
    expect(edit.ok).toBe(false)
    expect((await fakeSigned(c.id, c.versionId)).res.ok).toBe(false)
    await expect(db.query(`UPDATE contract_versions SET articles = '[]' WHERE id = $1`, [c.versionId])).rejects.toThrow()

    // Druhá smlouva dostane další číslo.
    const c2 = await draft()
    const second = await fakeSigned(c2.id, c2.versionId)
    expect(second.res.ok && second.res.number).toBe('S2026002')
  })

  it('u podepsané smlouvy jde měnit jen platnost a viditelnost', async () => {
    await saveSignature(SVG)
    const c = await draft()
    await fakeSigned(c.id, c.versionId)
    const meta = await saveContractMeta(c.id, {
      title: 'Jiný název',
      validFrom: '2026-12-01',
      validTo: '2027-12-31',
      noticeDays: 30,
      autoRenew: false,
      clientVisible: false,
      clientReminders: false,
      counterparty: { ...party, name: 'Někdo jiný' },
      contactId: null,
      projectId: null,
    })
    expect(meta.ok).toBe(true)
    const after = await loadContract(c.id)
    expect(after?.title).toBe('Zkušební smlouva')
    expect(after?.counterparty.name).toBe('Salon Jana s.r.o.')
    expect(after?.validTo).toBe('2027-12-31')
    expect(after?.clientVisible).toBe(false)
  })

  it('výměna podpisu a Zpět', async () => {
    const a = await saveSignature(SVG)
    const b = await saveSignature(SVG.replace('L50 30', 'L60 20'))
    if (!a.ok || !b.ok) throw new Error('podpis')
    expect(b.previousId).toBe(a.id)
    await undoSignatureSave(b.id, b.previousId)
    expect((await loadActiveSignature())?.svg).toContain('L50 30')
    expect((await saveSignature('<svg viewBox="0 0 1 1"><script/></svg>')).ok).toBe(false)
  })
})

describe('smlouvy — učení z oprav', () => {
  it('návrh se neopakuje a přijatý se zapíše do Pravidel', async () => {
    await ensureRules()
    expect(await addRuleSuggestion('Záloha vždy 30 %.', null)).toBe(true)
    expect(await addRuleSuggestion('záloha vždy 30 %.', null)).toBe(false)
    const open = await loadRuleSuggestions()
    expect(open).toHaveLength(1)
    const r = await decideRuleSuggestion(open[0].id, 'accepted')
    expect(r.ok).toBe(true)
    expect((await loadRules()).current?.body).toContain('Záloha vždy 30 %.')
    expect(await loadRuleSuggestions()).toHaveLength(0)
    expect((await decideRuleSuggestion(open[0].id, 'accepted')).ok).toBe(false)
  })
})
