import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Přijatá nabídka → zakázka a koncept zálohy (R-188, NZ01) proti skutečnému
 * Postgresu (PGlite) s migracemi faktur (053, 107, 117, 132), navrhovače
 * (136, 137, 142), etapami ze 121 a novou 174. Nic se neposílá ven.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite
const notifications = vi.hoisted(() => [] as { type: string; title: string; link?: string; body?: string }[])

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: async () => false, recordApiRequest: async () => {} }))
vi.mock('@/lib/auth', () => ({
  getAdminSession: async () => ({ email: 'admin@example.cz' }),
  adminActorEmail: async () => 'admin@example.cz',
  requireAuth: async () => ({ user: { email: 'admin@example.cz' } }),
}))
vi.mock('@/lib/notifications', () => ({
  createNotification: async (n: { type: string; title: string; link?: string; body?: string }) => {
    notifications.push(n)
  },
}))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { resetIssuingReadyForTests, saveIssuerProfile } from '@/lib/admin/invoice-issue'
import { resetDraftsReadyForTests } from '@/lib/admin/invoice-drafts'
import { resetKindsReadyForTests } from '@/lib/admin/project-billing'
import { acceptOfferToProject, chosenVariant, projectTexts, resetOfferAcceptReadyForTests } from '@/lib/admin/offers/accept'
import { chooseVariant, getProposal, listProposalsForContact, loadPublicOffer, publishProposal, updateProposal } from '@/lib/admin/offers/proposals'
import { submitResult } from '@/lib/admin/offers/research'
import type { ProposalVariant } from '@/lib/admin/offers/proposal-model'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/* ------------------------------------------------------------------ */
/* Bez databáze                                                        */
/* ------------------------------------------------------------------ */

const V = (key: 'zaklad' | 'doporucena' | 'plus', price: number, includes: string[] = []): ProposalVariant =>
  ({ key, name: key, includes, price, proposed: price, needsConfirmation: false }) as ProposalVariant

describe('cena a texty zakázky z nabídky', () => {
  it('cena z odeslaného snímku, u starší nabídky z variant', () => {
    const variants = [V('zaklad', 20_000), V('doporucena', 30_000)]
    const sent = [V('zaklad', 22_000), V('doporucena', 33_000)]
    expect(chosenVariant({ chosen_variant: 'doporucena', variants, sent_variants: sent })?.price).toBe(33_000)
    expect(chosenVariant({ chosen_variant: 'doporucena', variants, sent_variants: null })?.price).toBe(30_000)
    expect(chosenVariant({ chosen_variant: 'plus', variants, sent_variants: sent })).toBeNull()
    expect(chosenVariant({ chosen_variant: null, variants, sent_variants: sent })).toBeNull()
  })

  it('krátký popis pro fakturu, rozsah a správa v poznámce', () => {
    const offer = {
      id: 'x', contact_id: 'c', company: 'Studny Novák', kind: 'web' as const, status: 'accepted',
      chosen_variant: 'doporucena' as const, chosen_management: true, management_monthly: 999, deposit_percent: 30,
      variants: [], sent_variants: null,
    }
    const t = projectTexts(offer, V('doporucena', 38_000, ['Pět stránek', 'Formulář poptávky']))
    expect(t.description).toBe('Web – varianta Doporučená')
    expect(t.notes).toContain('• Pět stránek')
    expect(t.notes).toContain('správu webu za 999 Kč měsíčně')
    expect(projectTexts({ ...offer, kind: 'eshop', chosen_management: false }, V('plus', 60_000)).notes).not.toContain('správu')
  })
})

/* ------------------------------------------------------------------ */
/* Databáze                                                            */
/* ------------------------------------------------------------------ */

const ISSUER = {
  name: 'Kryštof Sobotka', address: 'Kamenice 64, 294 04 Dobšín', ico: '29977231', dic: '',
  bank: 'CZ6508000000192000145399', email: 'krystof@example.cz', vatPayer: false, tradeName: 'VIZEON',
  registry: 'Fyzická osoba zapsaná v živnostenském rejstříku', phone: '', web: 'vizeon.cz',
}

const PHASES_SQL = (() => {
  const m = read('121_sluzby_a_etapy.sql')
  const start = m.indexOf('CREATE TABLE IF NOT EXISTS public.service_templates')
  const endMarker = 'CREATE INDEX IF NOT EXISTS project_phase_tasks_project_idx ON public.project_phase_tasks (project_id);'
  return m.slice(start, m.indexOf(endMarker) + endMarker.length)
})()

const OFFER_MIGRATIONS = ['136_navrhovac_rozbor.sql', '137_navrhovac_fronta.sql', '142_navrhovac_nabidky.sql']

async function contact(name = 'Studny Novák'): Promise<string> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO contacts (display_name, company, email) VALUES ($1, $1, 'novak@example.cz') RETURNING id::text`,
    [name],
  )
  return res.rows[0].id
}

/** Stejný rozbor jako v testu navrhovače (N1–N4). */
function researchInput(extra: Record<string, unknown> = {}) {
  return {
    sources: [
      { url: 'https://studny-novak.cz/', title: 'Web firmy' },
      { url: 'https://ares.gov.cz/firma/12345678', title: 'ARES' },
    ],
    web: { url: 'https://studny-novak.cz', exists: true, state: 'outdated', tech: 'Webnode', findings: [], gaps: [] },
    company: {
      summary: 'Rodinná firma, která vrtá studny na Kroměřížsku.',
      industry: 'Studny',
      city: 'Kroměříž',
      ico: null,
      legal_form: 's.r.o.',
      founded_year: 2008,
      findings: [{ text: 'Obrat 20 milionů.', sources: [1] }],
    },
    reviews: { count: null, rating: null, sources: [], praised: [], criticized: [] },
    typical_job: { min_czk: 60_000, max_czk: 180_000, confidence: 'medium', reasoning: 'Z ceníku.', sources: [0] },
    competitors: [],
    signals: [],
    warnings: [],
    ask_client: ['Kolik vrtů ročně uděláte?'],
    value: {
      inquiries_per_month_min: 6,
      inquiries_per_month_max: 3,
      win_rate: 0.3,
      current_loss: 'Lidé hledající vrt v okolí najdou konkurenci s ceníkem.',
      assumptions: ['V okolí hledá vrt studny měsíčně kolem 100 lidí.'],
      confidence: 'high',
      sources: [],
    },
    offer: {
      kind: 'web',
      position: 'high',
      position_reason: 'Tři vrtné soupravy a obrat přes 20 milionů.',
      plus_system: 'rezervace',
      extras: {
        zaklad: [],
        doporucena: ['Stránka pro vrtání studní, čištění a revize', 'Kalkulačka ceny vrtu viz https://zle.cz', 'X', 'Y'],
        plus: [],
      },
      client_intro:
        'Nový web vám bude nosit poptávky od lidí z okolí, kteří hledají vrt studny. Napište mi na info@zle.cz nebo navštivte www.zle.cz.',
    },
    ...extra,
  }
}

/** Odeslaná nabídka pro kontakt; vrací id a token. */
async function sentOffer(contactId: string): Promise<{ id: string; token: string }> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO offer_research (contact_id, status, brief, claimed_at) VALUES ($1, 'running', $2::jsonb, now()) RETURNING id::text`,
    [contactId, JSON.stringify({ company: 'Studny Novák', prior: [] })],
  )
  expect(await submitResult(res.rows[0].id, researchInput())).toEqual({ ok: true })
  const [proposal] = await listProposalsForContact(contactId)
  const p = (await getProposal(proposal.id))!
  await updateProposal(
    proposal.id,
    { inputs: { ...p.inputs }, variants: p.variants.map((v) => ({ key: v.key, price: v.price, includes: v.includes })), recommended: p.recommended, intro: p.intro },
    true,
  )
  const out = await publishProposal(proposal.id)
  if (!out.ok) throw new Error(out.error)
  return { id: proposal.id, token: out.token }
}

async function projectsOf(offerId: string) {
  return (
    await db.query<{ id: string; price: number; deposit_amount: number; description: string; notes: string; contact_id: string; status: string; service_type: string }>(
      `SELECT id::text, price::float AS price, deposit_amount::float AS deposit_amount, description, notes, contact_id::text, status, service_type
         FROM projects WHERE offer_proposal_id = $1`,
      [offerId],
    )
  ).rows
}

async function draftsOf(projectId: string) {
  return (
    await db.query<{ id: string; status: string; invoice_kind: string; share_percent: number; items: { description: string; unitPrice: number }[] }>(
      `SELECT id::text, status, invoice_kind, share_percent::float AS share_percent, items
         FROM invoice_drafts WHERE project_id = $1 AND source = 'offer_accepted'`,
      [projectId],
    )
  ).rows
}

describe('nabídka → zakázka nad databází (migrace 174)', () => {
  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      CREATE TABLE contacts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text, phone text,
        ico text, dic text, merged_into uuid REFERENCES contacts(id)
      );
      CREATE TABLE projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        client_name text NOT NULL, client_email text, client_phone text, service_type text, description text, notes text,
        status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0, price numeric,
        deposit_amount numeric, deposit_paid boolean NOT NULL DEFAULT false, paid boolean NOT NULL DEFAULT false,
        lead_origin text, project_type text NOT NULL DEFAULT 'client',
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
        public_token uuid NOT NULL DEFAULT gen_random_uuid(),
        created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
      );
      CREATE TABLE finance_transactions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, amount numeric NOT NULL, type text NOT NULL,
        category text NOT NULL, note text, date date NOT NULL DEFAULT current_date, declared boolean NOT NULL DEFAULT false,
        source_project_id uuid, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE outreach_leads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_updated_at timestamptz NOT NULL DEFAULT now(),
        company_name text NOT NULL, website text, industry text, city text, research jsonb,
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL
      );
      CREATE TABLE project_web_keys (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
      );
      CREATE TABLE project_web_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        key_id uuid, kind text NOT NULL, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
      );
    `)
    await db.exec(read('053_invoices.sql'))
    await db.exec(`ALTER TABLE finance_transactions ADD COLUMN source_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL;`)
    await db.exec(read('107_fakturace_vystavovani.sql'))
    await db.exec(read('117_faktury_koncepty.sql'))
    await db.exec(read('132_faktura_druh.sql'))
    for (const name of OFFER_MIGRATIONS) await db.exec(read(name))
    await db.exec(PHASES_SQL)
    // Idempotence: 174 dvakrát po sobě.
    await db.exec(read('174_nabidka_zakazka.sql'))
    await db.exec(read('174_nabidka_zakazka.sql'))

    setAdminDbForTests(pgliteAdminDriver(db))
    resetIssuingReadyForTests()
    resetDraftsReadyForTests()
    resetKindsReadyForTests()
    resetOfferAcceptReadyForTests()
    await saveIssuerProfile(ISSUER)

    const svc = await db.query<{ id: string }>(`INSERT INTO service_templates (name, position) VALUES ('Web', 1) RETURNING id::text`)
    await db.query(
      `INSERT INTO service_phase_templates (service_id, position, name, typical_days, client_tasks)
       VALUES ($1, 1, 'Podklady', 7, ARRAY['Pošlete logo']), ($1, 2, 'Návrh', 10, '{}')`,
      [svc.rows[0].id],
    )
  })

  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })

  beforeEach(() => {
    notifications.length = 0
  })

  it('výběr varianty založí jednu zakázku s cenou, kontaktem, etapami a koncept zálohy 30 %', async () => {
    const c = await contact()
    const { id, token } = await sentOffer(c)
    const sent = (await getProposal(id))!.sent_variants!
    const price = sent.find((v) => v.key === 'doporucena')!.price

    notifications.length = 0
    expect(await chooseVariant(token, 'doporucena', true)).toEqual({ ok: true })

    const [project] = await projectsOf(id)
    expect(project).toMatchObject({ price, contact_id: c, status: 'new', service_type: 'Web', description: 'Web – varianta Doporučená' })
    expect(project.deposit_amount).toBe(Math.round(price * 0.3))
    expect(project.notes).toContain('správu webu')

    const offer = (await getProposal(id))!
    expect(offer).toMatchObject({ status: 'accepted', project_id: project.id, final_price_czk: price, outcome_source: 'client' })

    const phases = await db.query(`SELECT name FROM project_phases WHERE project_id = $1 ORDER BY position`, [project.id])
    expect(phases.rows.map((r) => (r as { name: string }).name)).toEqual(['Podklady', 'Návrh'])

    const [draft] = await draftsOf(project.id)
    expect(draft).toMatchObject({ status: 'draft', invoice_kind: 'deposit', share_percent: 30 })
    expect(draft.items[0].unitPrice).toBe(Math.round(price * 0.3))
    expect(draft.items[0].description).toBe('Web – varianta Doporučená — záloha 30 %')

    expect(notifications.map((n) => n.type)).toEqual(['offer_accepted_project'])
    expect(notifications[0].link).toBe(`/dashboard/${project.id}`)
    expect(notifications[0].body).toContain('záloha 30 % je připravená')
  })

  it('dvojí výběr téže varianty = pořád jedna zakázka, jedny etapy a jeden koncept', async () => {
    const c = await contact('Dvojklik s.r.o.')
    const { id, token } = await sentOffer(c)
    await chooseVariant(token, 'zaklad', false)
    notifications.length = 0
    expect(await chooseVariant(token, 'zaklad', false)).toEqual({ ok: true })
    expect(notifications).toHaveLength(0)
    expect(await acceptOfferToProject(id)).toMatchObject({ ok: true, state: 'updated' })

    const projects = await projectsOf(id)
    expect(projects).toHaveLength(1)
    expect(await draftsOf(projects[0].id)).toHaveLength(1)
    const phases = await db.query(`SELECT count(*)::int AS n FROM project_phases WHERE project_id = $1`, [projects[0].id])
    expect((phases.rows[0] as { n: number }).n).toBe(2)
  })

  it('změna varianty před odesláním zálohy přepočítá zakázku i koncept, po odeslání už nejde', async () => {
    const c = await contact('Změna s.r.o.')
    const { id, token } = await sentOffer(c)
    const sent = (await getProposal(id))!.sent_variants!
    const plus = sent.find((v) => v.key === 'plus')!.price

    await chooseVariant(token, 'zaklad', false)
    expect(await chooseVariant(token, 'plus', false)).toEqual({ ok: true })
    const [project] = await projectsOf(id)
    expect(project.price).toBe(plus)
    expect((await draftsOf(project.id))[0].items[0].unitPrice).toBe(Math.round(plus * 0.3))
    expect(notifications.at(-1)?.title).toContain('změnil variantu')

    // Kryštof zálohu poslal → volba je zamčená a nic se nepřepíše.
    await db.query(`UPDATE invoice_drafts SET status = 'issued' WHERE project_id = $1 AND source = 'offer_accepted'`, [project.id])
    expect(await chooseVariant(token, 'zaklad', false)).toEqual({ ok: false, error: 'locked' })
    expect((await projectsOf(id))[0].price).toBe(plus)
    expect((await getProposal(id))!.chosen_variant).toBe('plus')
  })

  it('stránka nabídky: po výběru volba zůstane otevřená a slíbí zálohovou fakturu, po odeslání zálohy se zamkne', async () => {
    const c = await contact('Stránka s.r.o.')
    const { token } = await sentOffer(c)
    expect((await loadPublicOffer(token))!.offer).toMatchObject({ locked: false, autoDeposit: true })
    await chooseVariant(token, 'zaklad', false)
    const page = (await loadPublicOffer(token))!
    expect(page.offer).toMatchObject({ locked: false, chosen: { variant: 'zaklad' } })
    const [project] = await projectsOf(page.id)
    await db.query(`UPDATE invoice_drafts SET status = 'sending' WHERE project_id = $1 AND source = 'offer_accepted'`, [project.id])
    expect((await loadPublicOffer(token))!.offer.locked).toBe(true)
  })

  it('zaplacená záloha zakázku zamkne i bez konceptu', async () => {
    const c = await contact('Zaplaceno s.r.o.')
    const { id, token } = await sentOffer(c)
    await chooseVariant(token, 'zaklad', false)
    const [project] = await projectsOf(id)
    await db.query(`UPDATE projects SET deposit_paid = true WHERE id = $1`, [project.id])
    expect(await chooseVariant(token, 'plus', false)).toEqual({ ok: false, error: 'locked' })
  })

  it('zahozený koncept se při změně varianty nevrátí', async () => {
    const c = await contact('Zahozeno s.r.o.')
    const { id, token } = await sentOffer(c)
    await chooseVariant(token, 'zaklad', false)
    const [project] = await projectsOf(id)
    await db.query(`UPDATE invoice_drafts SET status = 'dismissed' WHERE project_id = $1 AND source = 'offer_accepted'`, [project.id])
    notifications.length = 0
    expect(await chooseVariant(token, 'plus', false)).toEqual({ ok: true })
    const drafts = await draftsOf(project.id)
    expect(drafts).toHaveLength(1)
    expect(drafts[0].status).toBe('dismissed')
    expect(notifications[0].body).toContain('zálohu připravte ručně')
  })

  it('zakázka z nabídky se naváže na svou nabídku, ne na novější nabídku téhož kontaktu', async () => {
    const c = await contact('Dvě nabídky s.r.o.')
    const older = await sentOffer(c)
    const newer = await sentOffer(c)
    await db.query(`UPDATE offer_proposals SET sent_at = now() - interval '2 days' WHERE id = $1`, [older.id])
    expect(await chooseVariant(older.token, 'zaklad', false)).toEqual({ ok: true })
    const [project] = await projectsOf(older.id)
    expect((await getProposal(older.id))!.project_id).toBe(project.id)
    expect((await getProposal(newer.id))!.project_id).toBeNull()
  })

  it('ruční zakázka u kontaktu dál zamkne nabídku jako dřív (trigger 142)', async () => {
    const c = await contact('Ručně s.r.o.')
    const { id, token } = await sentOffer(c)
    await db.query(`INSERT INTO projects (client_name, contact_id, price) VALUES ('Ručně s.r.o.', $1, 40000)`, [c])
    expect((await getProposal(id))!).toMatchObject({ status: 'accepted', outcome_source: 'project', final_price_czk: 40_000 })
    expect(await chooseVariant(token, 'plus', false)).toEqual({ ok: false, error: 'locked' })
    expect(await projectsOf(id)).toHaveLength(0)
  })

  it('selhání zakázky nechá výběr klienta uložený a do zvonku přijde výzva založit ji ručně', async () => {
    const c = await contact('Rozbitá s.r.o.')
    const { id, token } = await sentOffer(c)
    // Rozbitá nabídka bez variant: zakázka bez ceny vzniknout nesmí.
    await db.query(`UPDATE offer_proposals SET variants = '[]'::jsonb, sent_variants = '[]'::jsonb WHERE id = $1`, [id])
    notifications.length = 0
    expect(await chooseVariant(token, 'doporucena', false)).toEqual({ ok: true })
    expect((await getProposal(id))!).toMatchObject({ status: 'accepted', chosen_variant: 'doporucena' })
    expect(await projectsOf(id)).toHaveLength(0)
    expect(notifications.map((n) => n.type)).toEqual(['offer_chosen'])
    expect(notifications[0].body).toContain('založte ji ručně')
  })

  it('smazaná zakázka vezme koncept zálohy s sebou', async () => {
    const c = await contact('Smazáno s.r.o.')
    const { id, token } = await sentOffer(c)
    await chooseVariant(token, 'zaklad', false)
    const [project] = await projectsOf(id)
    await db.query(`DELETE FROM projects WHERE id = $1`, [project.id])
    expect(await draftsOf(project.id)).toHaveLength(0)
    expect((await getProposal(id))!.project_id).toBeNull()
  })
})
