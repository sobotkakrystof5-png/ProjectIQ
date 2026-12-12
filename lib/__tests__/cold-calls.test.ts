import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Volací režim cold callingu (R-179, CC02) proti skutečnému Postgresu se SQL
 * z migrace 165: výsledek hovoru → stav a příští hovor, Zpět, návrh Vzdát po
 * pěti Nezvedl, pořadí fronty, vynechané stavy, Nevolat, úprava firmy.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
const sendPlainEmail = vi.fn(async (_m: { to: string; subject: string; text: string }) => true)
vi.mock('@/lib/email', () => ({ sendPlainEmail: (m: { to: string; subject: string; text: string }) => sendPlainEmail(m) }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setAdminSessionForTests } from '@/lib/auth'
import { cityFromAddress, giveUpColdLead, recordColdCall, saveColdLead, undoColdCall, undoGiveUpColdLead } from '@/lib/admin/cold/calls'
import { loadColdQueue } from '@/lib/admin/cold/queue'
import { loadColdFirms, loadColdLead, COLD_FIRM_SORT } from '@/lib/admin/cold/firms'
import { commitColdImport } from '@/lib/admin/cold/import'
import { addWorkdays, coldTransition, COLD_OUTCOMES_DIRECT, type ColdOutcome } from '@/lib/admin/cold/model'
import { parseTableParams } from '@/lib/admin-table'
import { recordColdCallAction, returnColdLaterAction, sendColdPortfolioAction } from '@/app/cold-calling-actions'
import { loadColdLater, returnColdLater, undoReturnColdLater } from '@/lib/admin/cold/later'
import { aroundTime, coldPortfolioBody } from '@/lib/admin/cold/portfolio-mail'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const BASE = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, phone text, email text,
  source text NOT NULL DEFAULT 'manual', merged_into uuid, last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text DEFAULT 'cold', next_action text, next_action_type text, notes text,
  next_action_date date, next_action_time time, portfolio_sent_at timestamptz,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
, updated_at timestamptz);
CREATE TABLE lead_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid, content text);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text);
`
const MIGRATION = ['165_cold_calling.sql', '172_cold_vysledky_portfolio.sql']
  .map((f) => fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8'))
  .join('\n')

/** Pátek 4. 12. 2026 v 10:00 v Praze (9:00 UTC). */
const NOW = new Date('2026-12-04T09:00:00Z')
const NO_FILTER = { industry: null, list: null }

async function lead(company: string, phone: string, extra: Record<string, unknown> = {}): Promise<string> {
  const cols = ['company', 'phone', ...Object.keys(extra)]
  const vals = [company, phone, ...Object.values(extra)]
  const res = await db.query<{ id: string }>(
    `INSERT INTO cold_leads (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    vals,
  )
  return res.rows[0].id
}

async function state(id: string) {
  const res = await db.query<{ status: string; attempts: number; next_call_at: Date | null; last_outcome: string | null }>(
    'SELECT status, attempts, next_call_at, last_outcome FROM cold_leads WHERE id = $1',
    [id],
  )
  return res.rows[0]
}

const call = (leadId: string, outcome: ColdOutcome, extra: Partial<Parameters<typeof recordColdCall>[0]> = {}) =>
  recordColdCall({ leadId, outcome, note: null, callbackAt: null, callerId: null, durationS: null, now: NOW, ...extra })

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  setAdminSessionForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('DELETE FROM cold_calls; DELETE FROM cold_leads; DELETE FROM cold_lists; DELETE FROM client_leads; DELETE FROM contacts;')
})

describe('model', () => {
  it('Nezvedl v pátek = další pokus v úterý v 9:00, víkend se nepočítá', () => {
    expect(addWorkdays('2026-12-04', 2)).toBe('2026-12-08')
    expect(addWorkdays('2026-12-07', 2)).toBe('2026-12-09')
    expect(coldTransition('no_answer', NOW, null)?.nextCallAt?.toISOString()).toBe('2026-12-08T08:00:00.000Z')
  })

  it('Zavolat jindy bez termínu odloží firmu mimo frontu (R-192)', () => {
    expect(coldTransition('callback', NOW, null)).toEqual({ status: 'later', nextCallAt: null })
  })

  it('adresa z ARES dá město', () => {
    expect(cityFromAddress('Na Příkopě 12, 110 00 Praha 1')).toBe('Praha 1')
    expect(cityFromAddress('Masarykova 5, 60200 Brno')).toBe('Brno')
  })
})

describe('výsledek hovoru', () => {
  const expected: Record<ColdOutcome, string> = {
    no_answer: 'no_answer',
    callback: 'callback',
    later: 'later',
    warm: 'warm',
    not_interested: 'not_interested',
    no_point: 'no_point',
    bad_number: 'bad_number',
    do_not_call: 'do_not_call',
    meeting: 'meeting',
  }

  it('Schůzka bez formuláře schůzky nic nezapíše (jde přes službu schůzek, CC03)', async () => {
    const id = await lead('Firma', '+420777000001')
    expect((await call(id, 'meeting')).ok).toBe(false)
    expect((await state(id)).attempts).toBe(0)
  })

  it.each(COLD_OUTCOMES_DIRECT)('%s zapíše hovor a přepne stav', async (outcome) => {
    const id = await lead('Firma', '+420777000001', { industry_key: 'kadernictvi' })
    const callbackAt = new Date('2026-12-07T13:00:00Z')
    const res = await call(id, outcome, { callbackAt: outcome === 'callback' ? callbackAt : null, note: 'pozn', durationS: 42 })
    expect(res.ok).toBe(true)
    const s = await state(id)
    expect(s.status).toBe(expected[outcome])
    expect(s.attempts).toBe(1)
    expect(s.last_outcome).toBe(outcome)
    if (outcome === 'no_answer') expect(s.next_call_at?.toISOString()).toBe('2026-12-08T08:00:00.000Z')
    else if (outcome === 'callback') expect(s.next_call_at?.toISOString()).toBe(callbackAt.toISOString())
    else expect(s.next_call_at).toBeNull()
    const calls = await db.query<{ note: string; industry_key: string; duration_s: number; caller: string }>(
      `SELECT c.note, c.industry_key, c.duration_s, cc.name AS caller FROM cold_calls c LEFT JOIN cold_callers cc ON cc.id = c.caller_id`,
    )
    expect(calls.rows).toEqual([{ note: 'pozn', industry_key: 'kadernictvi', duration_s: 42, caller: 'Kryštof' }])
  })

  it('Zavolat jindy bez termínu zapíše hovor a firmu odloží (R-192)', async () => {
    const id = await lead('Firma', '+420777000001')
    const res = await call(id, 'callback')
    expect(res).toMatchObject({ ok: true, status: 'later', nextCallAt: null })
    expect(await state(id)).toMatchObject({ status: 'later', next_call_at: null, attempts: 1 })
    const out = await db.query<{ outcome: string }>(`SELECT outcome FROM cold_calls WHERE lead_id = $1`, [id])
    // Hovor je Zavolat jindy (Rozjednané), ne Odloženo (nedovoláno).
    expect(out.rows).toEqual([{ outcome: 'callback' }])
  })

  it('Nevolat se už volat nedá a ve frontě není', async () => {
    const id = await lead('Firma', '+420777000001')
    expect((await call(id, 'do_not_call')).ok).toBe(true)
    expect((await call(id, 'no_answer')).ok).toBe(false)
    expect((await state(id)).attempts).toBe(1)
    const q = await loadColdQueue(NO_FILTER, new Date('2027-06-01T09:00:00Z'))
    expect(q.available && q.queue).toEqual([])
  })

  it('po pěti Nezvedl navrhne Vzdát, dřív ne', async () => {
    const id = await lead('Firma', '+420777000001')
    for (let i = 1; i <= 5; i++) {
      const res = await call(id, 'no_answer', { now: new Date(NOW.getTime() + i * 60_000) })
      expect(res.ok && res.suggestGiveUp).toBe(i >= 5)
    }
  })
})

describe('Zpět', () => {
  it('vrátí stav, počet pokusů i termín a smaže hovor', async () => {
    const id = await lead('Firma', '+420777000001')
    await call(id, 'no_answer')
    const before = await state(id)
    const res = await call(id, 'not_interested', { now: new Date(NOW.getTime() + 60_000) })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(await undoColdCall(res.callId, new Date(NOW.getTime() + 70_000))).toEqual({ ok: true, leadId: id })
    expect(await state(id)).toEqual(before)
    const n = await db.query('SELECT 1 FROM cold_calls')
    expect(n.rows).toHaveLength(1)
    // Podruhé už není co vracet.
    expect((await undoColdCall(res.callId, new Date(NOW.getTime() + 80_000))).ok).toBe(false)
  })

  it('starší hovor nevrátí, když po něm přišel další, ani po uplynutí okna', async () => {
    const id = await lead('Firma', '+420777000001')
    const first = await call(id, 'no_answer')
    await call(id, 'no_answer', { now: new Date(NOW.getTime() + 60_000) })
    expect(first.ok && (await undoColdCall(first.callId, new Date(NOW.getTime() + 90_000))).ok).toBe(false)
    const id2 = await lead('Jiná', '+420777000002')
    const late = await call(id2, 'warm')
    expect(late.ok && (await undoColdCall(late.callId, new Date(NOW.getTime() + 60 * 60_000))).ok).toBe(false)
  })
})

describe('fronta', () => {
  it('Zavolat znovu na řadě → Nové v pořadí seznamu → Nedovoláno po termínu; ostatní vynechá', async () => {
    const at = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString()
    await lead('Callback pozdě', '+420777000011', { status: 'callback', next_call_at: at(-10) })
    await lead('Callback dřív', '+420777000012', { status: 'callback', next_call_at: at(-120) })
    await lead('Callback odpoledne', '+420777000013', { status: 'callback', next_call_at: at(240) })
    await lead('Nedovoláno po termínu', '+420777000014', { status: 'no_answer', next_call_at: at(-1) })
    await lead('Nedovoláno později', '+420777000015', { status: 'no_answer', next_call_at: at(60 * 24) })
    for (const [i, s] of ['warm', 'meeting', 'won', 'not_interested', 'bad_number', 'do_not_call', 'gave_up'].entries()) {
      await lead(`Pryč ${s}`, `+42077700010${i}`, { status: s })
    }
    // Starší seznam dřív, uvnitř v pořadí řádků ze souboru.
    const older = await commitColdImport({
      bytes: new TextEncoder().encode('Firma;Telefon;Obor\nZebra;777 000 021;Barber\nAlfa;777 000 022;Kadeřnictví'),
      fileName: 'starsi.csv', hasHeader: null, mapping: null, listName: 'Starší', defaultIndustry: null,
    })
    await db.query(`UPDATE cold_lists SET created_at = now() - interval '1 day' WHERE name = 'Starší'`)
    await commitColdImport({
      bytes: new TextEncoder().encode('Firma;Telefon\nNovější seznam;777 000 023'),
      fileName: 'novejsi.csv', hasHeader: null, mapping: null, listName: 'Novější', defaultIndustry: null,
    })

    const q = await loadColdQueue(NO_FILTER, NOW)
    expect(q.available).toBe(true)
    if (!q.available) return
    expect(q.queue.map((l) => l.company)).toEqual([
      'Callback dřív',
      'Callback pozdě',
      'Zebra',
      'Alfa',
      'Novější seznam',
      'Nedovoláno po termínu',
    ])
    expect(q.remaining).toBe(6)
    expect(q.callers.map((c) => c.label)).toEqual(['Kryštof'])

    // Filtr obor a seznam.
    const barber = await loadColdQueue({ industry: 'barber', list: null }, NOW)
    expect(barber.available && barber.queue.map((l) => l.company)).toEqual(['Zebra'])
    const list = older.ok ? older.listId : null
    const byList = await loadColdQueue({ industry: null, list }, NOW)
    expect(byList.available && byList.queue.map((l) => l.company)).toEqual(['Zebra', 'Alfa'])
  })

  it('u firmy ukáže minulé hovory, nejnovější nahoře', async () => {
    const id = await lead('Firma', '+420777000001')
    await call(id, 'no_answer', { note: 'první' })
    await call(id, 'callback', { note: 'druhý', now: new Date(NOW.getTime() + 60_000), callbackAt: new Date(NOW.getTime() + 120_000) })
    const q = await loadColdQueue(NO_FILTER, new Date(NOW.getTime() + 180_000))
    expect(q.available && q.queue[0].calls.map((c) => c.note)).toEqual(['druhý', 'první'])
  })
})

describe('Vzdát a úprava údajů', () => {
  it('Vzdát schová firmu, Zpět ji vrátí do původního stavu', async () => {
    const next = new Date('2026-12-08T08:00:00Z')
    const id = await lead('Firma', '+420777000001', { status: 'no_answer', attempts: 5, next_call_at: next.toISOString() })
    const res = await giveUpColdLead(id)
    expect(res).toEqual({ ok: true, previous: { status: 'no_answer', nextCallAt: next.toISOString() } })
    expect((await state(id)).status).toBe('gave_up')
    expect((await giveUpColdLead(id)).ok).toBe(false)
    expect(await undoGiveUpColdLead(id, 'no_answer', next)).toEqual({ ok: true })
    expect((await state(id)).status).toBe('no_answer')
    // Warm vzdát nejde.
    const warm = await lead('Warm', '+420777000002', { status: 'warm' })
    expect((await giveUpColdLead(warm)).ok).toBe(false)
  })

  it('úprava normalizuje údaje a nepustí cizí telefon', async () => {
    const id = await lead('Firma', '+420777000001')
    await lead('Jiná', '+420777000002')
    const fields = { company: ' Kadeřnictví Eva ', contactName: 'Eva', phone: '777 000 001', email: 'EVA@Example.cz', website: 'eva.cz', ico: '27074358', city: 'Praha', industry: 'Kadeřnictví', note: null }
    expect(await saveColdLead(id, fields)).toEqual({ ok: true })
    const detail = await loadColdLead(id)
    expect(detail).toMatchObject({ company: 'Kadeřnictví Eva', email: 'eva@example.cz', website: 'https://eva.cz/', ico: '27074358', industry: 'Kadeřnictví' })
    const key = await db.query<{ industry_key: string }>('SELECT industry_key FROM cold_leads WHERE id = $1', [id])
    expect(key.rows[0].industry_key).toBe('kadernictvi')
    expect(await saveColdLead(id, { ...fields, phone: '777 000 002' })).toEqual({ ok: false, error: 'Tohle číslo už má jiná firma v cold callingu.' })
    expect((await saveColdLead(id, { ...fields, email: 'nesmysl' })).ok).toBe(false)
    expect((await saveColdLead(id, { ...fields, ico: '12345678901' })).ok).toBe(false)
  })

  it('Firmy: filtr stavu a hledání podle telefonu', async () => {
    await lead('Kadeřnictví Eva', '+420777000001', { status: 'callback' })
    await lead('Barber Kuba', '+420777000002')
    const table = parseTableParams({}, { allowed: COLD_FIRM_SORT, defaultSort: 'firma', tiebreak: 'l.id' })
    const all = { industry: null, list: null, status: null, caller: null, q: null }
    const byStatus = await loadColdFirms(table, { ...all, status: 'callback' })
    expect(byStatus.available && byStatus.rows.map((r) => r.company)).toEqual(['Kadeřnictví Eva'])
    const byPhone = await loadColdFirms(table, { ...all, q: '000 002' })
    expect(byPhone.available && byPhone.rows.map((r) => r.company)).toEqual(['Barber Kuba'])
    const byName = await loadColdFirms(table, { ...all, q: 'eva' })
    expect(byName.available && byName.total).toBe(1)
  })
})

describe('akce', () => {
  it('bez přihlášení nic nezapíše; termín v minulosti odmítne', async () => {
    const id = await lead('Firma', '+420777000001')
    setAdminSessionForTests(async () => null)
    await expect(recordColdCallAction({ leadId: id, outcome: 'warm' })).rejects.toThrow()
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    const past = await recordColdCallAction({ leadId: id, outcome: 'warm', warmAt: '2020-01-01T09:00:00Z' })
    expect(past).toEqual({ ok: false, error: 'Termín hovoru je v minulosti.' })
    // Nezvedl je zase první krok (R-192), Špatné číslo tlačítko nemá (R-187).
    expect((await recordColdCallAction({ leadId: id, outcome: 'bad_number' })).ok).toBe(false)
    expect((await recordColdCallAction({ leadId: id, outcome: 'no_answer' })).ok).toBe(true)
    expect((await state(id)).status).toBe('no_answer')
    const tooFar = await recordColdCallAction({ leadId: id, outcome: 'callback', callbackAt: '2099-01-01T09:00:00Z' })
    expect(tooFar.ok).toBe(false)
    expect((await recordColdCallAction({ leadId: id, outcome: 'warm', note: 'Má zájem' })).ok).toBe(true)
    expect((await state(id)).status).toBe('warm')
  })
})

describe('Již domluvená schůzka', () => {
  it('zapíše Schůzku bez termínu, přičte domluvenou, vyřadí z fronty; Zpět vrátí', async () => {
    const id = await lead('Kurach', '+420777000001')
    const res = await recordColdCallAction({ leadId: id, outcome: 'meeting_existing', note: 'domluveno minule' })
    if (!res.ok) throw new Error(res.error)
    expect(res.status).toBe('meeting')
    const l = await db.query<{ status: string; last_outcome: string; booked: boolean; meeting_at: string | null; meeting_event_id: string | null }>(
      `SELECT status, last_outcome, meeting_booked_at IS NOT NULL AS booked, meeting_at, meeting_event_id FROM cold_leads WHERE id = $1`,
      [id],
    )
    expect(l.rows).toEqual([{ status: 'meeting', last_outcome: 'meeting', booked: true, meeting_at: null, meeting_event_id: null }])
    const c = await db.query<{ outcome: string; calendar_event_id: string | null }>(`SELECT outcome, calendar_event_id FROM cold_calls`)
    expect(c.rows).toEqual([{ outcome: 'meeting', calendar_event_id: null }])
    const queue = await loadColdQueue(NO_FILTER, new Date(NOW.getTime() + 30 * 86_400_000))
    expect(queue.available && queue.queue.map((x) => x.id)).toEqual([])
    expect((await undoColdCall(res.callId)).ok).toBe(true)
    const back = await db.query<{ status: string; booked: boolean }>(`SELECT status, meeting_booked_at IS NOT NULL AS booked FROM cold_leads WHERE id = $1`, [id])
    expect(back.rows).toEqual([{ status: 'new', booked: false }])
  })

  it('bez příznaku zůstává Schůzka jen přes formulář schůzky', async () => {
    const id = await lead('Firma', '+420777000001')
    expect((await call(id, 'meeting', { existingMeeting: false })).ok).toBe(false)
    expect((await recordColdCallAction({ leadId: id, outcome: 'meeting' })).ok).toBe(false)
  })
})

describe('R-187: nové výsledky', () => {
  it('Warm call s termínem jde do Hovorů s pražským dnem a časem; Zpět řádek smaže', async () => {
    const id = await lead('Salon Eva', '+420777000001', { email: 'eva@salon.cz' })
    const res = await call(id, 'warm', { warmAt: new Date('2026-12-09T13:30:00Z'), note: 'Chce vidět ceník' })
    if (!res.ok) throw new Error(res.error)
    const row = await db.query<{ next_action_date: string; next_action_time: string; lead_status: string; next_action_type: string }>(
      `SELECT next_action_date::text, next_action_time::text, lead_status, next_action_type FROM client_leads`,
    )
    expect(row.rows).toEqual([{ next_action_date: '2026-12-09', next_action_time: '14:30:00', lead_status: 'warm', next_action_type: 'call' }])
    expect((await undoColdCall(res.callId, NOW)).ok).toBe(true)
    expect((await db.query('SELECT 1 FROM client_leads')).rows).toHaveLength(0)
  })

  it('Warm call bez termínu založí řádek bez data', async () => {
    const id = await lead('Salon Eva', '+420777000001')
    expect((await call(id, 'warm', { warmAt: null })).ok).toBe(true)
    const row = await db.query<{ next_action_date: string | null }>(`SELECT next_action_date FROM client_leads`)
    expect(row.rows[0].next_action_date).toBeNull()
  })

  it('Zavolat jindy a Nemá cenu volat vyřadí firmu z fronty', async () => {
    const later = await lead('Později', '+420777000001')
    const noPoint = await lead('Dobrý web', '+420777000002')
    await call(later, 'later')
    await call(noPoint, 'no_point')
    expect((await state(later)).status).toBe('later')
    expect((await state(noPoint)).status).toBe('no_point')
    const queue = await loadColdQueue(NO_FILTER, new Date(NOW.getTime() + 30 * 86_400_000))
    expect(queue.available && queue.queue.map((l) => l.id)).toEqual([])
  })

  it('vrácení ze Zavolat jindy: do fronty jako Zavolat znovu teď, Zpět vrátí; nejdéle čekající první', async () => {
    const a = await lead('Starší', '+420777000001')
    const b = await lead('Novější', '+420777000002')
    await call(a, 'later', { now: new Date(NOW.getTime() - 3_600_000) })
    await call(b, 'later')
    const list = await loadColdLater()
    expect(list.available && list.rows.map((r) => r.company)).toEqual(['Starší', 'Novější'])

    const back = await returnColdLater({ count: 1 }, NOW)
    if (!back.ok) throw new Error(back.error)
    expect(back.ids).toEqual([a])
    expect(await state(a)).toMatchObject({ status: 'callback', next_call_at: NOW })
    const queue = await loadColdQueue(NO_FILTER, NOW)
    expect(queue.available && queue.queue.map((l) => l.id)).toEqual([a])

    expect((await undoReturnColdLater(back.ids, back.at)).ok).toBe(true)
    expect(await state(a)).toMatchObject({ status: 'later', next_call_at: null })
    // Druhé vrácení téže firmy podle id nic nezdvojí.
    expect((await returnColdLater({ ids: [b] }, NOW)).ok).toBe(true)
    expect((await returnColdLater({ ids: [b] }, NOW)).ok).toBe(false)
  })

  it('akce vrácení chce přihlášení a platná id', async () => {
    setAdminSessionForTests(async () => null)
    await expect(returnColdLaterAction({ count: 1 })).rejects.toThrow()
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    expect((await returnColdLaterAction({ ids: ['x'] })).ok).toBe(false)
  })
})

describe('R-187: portfolio e-mailem', () => {
  it('text: denní doba a čas kolem čtvrthodiny, domluva jen když je', () => {
    // 14:37 v Praze (13:37 UTC v prosinci)
    const now = new Date('2026-12-04T13:37:00Z')
    expect(aroundTime(now).label).toBe('14:30')
    const body = coldPortfolioBody({ now, agreed: 'Že se ozvete po prohlédnutí ukázek' })
    expect(body).toContain('děkuji za náš dnešní odpolední hovor kolem 14:30. Domluvili jsme se, že se ozvete po prohlédnutí ukázek.')
    expect(body).toContain('https://www.vizeon.cz/')
    expect(coldPortfolioBody({ now, agreed: '  ' })).not.toContain('Domluvili')
    expect(coldPortfolioBody({ now: new Date('2026-12-04T08:05:00Z'), agreed: '' })).toContain('dopolední hovor kolem 9:00')
  })

  it('odešle na e-mail uložený u firmy, nový e-mail k firmě uloží a zapíše značku', async () => {
    sendPlainEmail.mockClear()
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    const id = await lead('Salon Eva', '+420777000001')
    const res = await sendColdPortfolioAction({ leadId: id, email: ' Eva@Salon.cz ', subject: 'Portfolio', body: 'Dobrý den' })
    expect(res).toMatchObject({ ok: true, to: 'eva@salon.cz' })
    expect(sendPlainEmail).toHaveBeenCalledWith({ to: 'eva@salon.cz', subject: 'Portfolio', text: 'Dobrý den' })
    const row = await db.query<{ email: string; sent: boolean }>(`SELECT email, portfolio_sent_at IS NOT NULL AS sent FROM cold_leads WHERE id = $1`, [id])
    expect(row.rows[0]).toEqual({ email: 'eva@salon.cz', sent: true })
  })

  it('Nevolat a nedopsané místo neodešle', async () => {
    sendPlainEmail.mockClear()
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    const id = await lead('Firma', '+420777000001', { status: 'do_not_call' })
    expect((await sendColdPortfolioAction({ leadId: id, email: 'a@b.cz', subject: 'P', body: 'Text' })).ok).toBe(false)
    const ok = await lead('Firma 2', '+420777000002')
    expect((await sendColdPortfolioAction({ leadId: ok, email: 'a@b.cz', subject: 'P', body: 'Domluvili jsme [doplnit]' })).ok).toBe(false)
    expect(sendPlainEmail).not.toHaveBeenCalled()
  })
})
