import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/**
 * Rozbor schůzek v ZakazIQ Voice (R-195) proti Postgresu se SQL z migrací 138
 * a 139. Hlídá: rozbor za období jednou dávkou (schůzky, promluvy, Učení),
 * schůzky mimo období vynechá, čísla sedí s rozborem v detailu schůzky
 * (`loadMeeting(…, { withAnalysis })`) a Mac rozbor nedostává.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite
let rounds = 0

import { setAdminDbForTests, type AdminDriver } from '@/lib/admin/db'
import { loadMeetingsOverview } from '@/lib/admin/voice/meeting-overview-load'
import { loadMeeting } from '@/lib/admin/voice/meetings'
import { summarizeMeetings, type AnalyzedMeeting } from '@/lib/admin/voice/meeting-overview'
import { analyzeMeeting } from '@/lib/admin/voice/meeting-analysis'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, company text, email text, phone text,
  merged_into uuid REFERENCES contacts(id)
);`

const TODAY = '2026-12-12'
const M1 = '11111111-1111-4111-8111-111111111111'
const M2 = '22222222-2222-4222-8222-222222222222'
const OLD = '33333333-3333-4333-8333-333333333333'
const CONTACT = '44444444-4444-4444-8444-444444444444'

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of ['138_zakaziq_voice.sql', '139_voice_schuzky.sql']) {
    await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', m), 'utf8'))
  }
  const driver = pgliteAdminDriver(db)
  const counting: AdminDriver = {
    transaction(queries) {
      rounds++
      return driver.transaction(queries)
    },
  }
  setAdminDbForTests(counting)

  await db.query(`INSERT INTO contacts (id, display_name) VALUES ($1, 'Salon Jana')`, [CONTACT])
  await db.exec(`
    INSERT INTO voice_meetings (id, title, started_at, duration_ms, status, contact_id) VALUES
      ('${M1}', 'Web pro salon', '2026-12-10T09:00:00Z', 600000, 'done', '${CONTACT}'),
      ('${M2}', NULL, '2026-12-11T14:00:00Z', NULL, 'recording', NULL),
      ('${OLD}', 'Stará schůzka', '2026-06-01T09:00:00Z', 300000, 'done', NULL);
    INSERT INTO voice_meeting_turns (meeting_id, track, idx, start_ms, duration_ms, speech_ms, status, text) VALUES
      ('${M1}', 'me', 0, 0, 20000, 18000, 'ok', 'Dobrý den, jak vám chodí rezervace?'),
      ('${M1}', 'other', 0, 22000, 30000, 25000, 'ok', 'Telefonem. Kolik by stál web? A do kdy?'),
      ('${M1}', 'me', 1, 55000, 60000, 50000, 'ok', 'Web vychází na 25 000 Kč a hotový je do tří týdnů.'),
      ('${M1}', 'me', 2, 200000, 5000, NULL, 'error', NULL),
      ('${M2}', 'me', 0, 0, 10000, 9000, 'ok', 'Zkouška zvuku.'),
      ('${OLD}', 'me', 0, 0, 10000, 9000, 'ok', 'Stará schůzka mimo období.');
  `)
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

describe('rozbor schůzek za období', () => {
  it('jedna dávka, jen schůzky z období, součty z promluv', async () => {
    rounds = 0
    const res = await loadMeetingsOverview('90', TODAY)
    expect(rounds).toBe(1)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const o = res.data
    expect(o.count).toBe(2)
    expect(o.recording).toBe(1)
    expect(o.rows.map((r) => r.id)).toEqual([M2, M1])
    // M1: vy 18 s + 50 s, klient 25 s; M2: vy 9 s.
    expect(o.meTalkMs).toBe(77_000)
    expect(o.otherTalkMs).toBe(25_000)
    expect(o.meShare).toBe(75)
    expect(o.clientQuestions).toBe(2)
    expect(o.myQuestions).toBe(1)
    expect(o.contacts.map((c) => c.name)).toEqual(['Salon Jana', 'Bez kontaktu'])
    expect(o.grouping).toBe('week')
    expect(o.bars.at(-1)?.meetings).toBe(2)
    // Běžící schůzka bez délky podle Macu: délka = konec poslední promluvy.
    expect(o.rows[0].durationMs).toBe(10_000)
  })

  it('rok počítá po měsících a starou schůzku zahrne', async () => {
    const res = await loadMeetingsOverview('rok', TODAY)
    if (!res.ok) throw new Error('missing')
    expect(res.data.count).toBe(3)
    expect(res.data.grouping).toBe('month')
    expect(res.data.bars[0].start).toBe('2025-12-01')
    expect(res.data.bars.find((b) => b.start === '2026-06-01')?.meetings).toBe(1)
  })

  it('čísla v detailu sedí s rozborem za období a Mac rozbor nedostane', async () => {
    const detail = await loadMeeting(M1, null, { withAnalysis: true })
    const res = await loadMeetingsOverview('30', TODAY)
    if (!detail?.analysis || !res.ok) throw new Error('chybí data')
    const row = res.data.rows.find((r) => r.id === M1)
    expect(row?.meShare).toBe(detail.analysis.stats.meShare)
    expect(detail.analysis.stats.failedTurns).toBe(1)
    expect(detail.analysis.moments.clientQuestions.map((q) => q.text)).toEqual(['Kolik by stál web?', 'A do kdy?'])
    expect(detail.analysis.moments.money).toHaveLength(1)
    expect(detail.analysis.stats.other.replyPauseMs).toBeNull()

    const forMac = await loadMeeting(M1, null)
    expect(forMac && 'analysis' in forMac).toBe(false)
  })

  it('bez tabulek schůzek řekne missing_tables', async () => {
    const empty = new PGlite()
    setAdminDbForTests(pgliteAdminDriver(empty))
    try {
      const res = await loadMeetingsOverview('90', TODAY)
      expect(res).toEqual({ ok: false, reason: 'missing_tables' })
    } finally {
      await empty.close()
      setAdminDbForTests(pgliteAdminDriver(db))
    }
  })
})

describe('součty bez databáze', () => {
  const meeting = (id: string, startedAt: string, meMs: number, otherMs: number, echo = false): AnalyzedMeeting => {
    const turns = [
      { track: 'me' as const, idx: 0, startMs: 0, durationMs: meMs, status: 'ok', text: 'Raz dva tři čtyři.' },
      { track: 'other' as const, idx: 0, startMs: meMs + 1000, durationMs: otherMs, status: 'ok', text: 'Pět šest? Sedm?' },
    ]
    const analysis = analyzeMeeting(turns, meMs + otherMs + 2000)
    return { id, title: null, startedAt, status: 'done', contactName: null, analysis: echo ? { ...analysis, echoTurns: 6 } : analysis }
  }

  it('věty: podíl, převaha, vývoj a sluchátka', () => {
    const list = [
      meeting('a', '2026-11-01T09:00:00Z', 80_000, 20_000),
      meeting('b', '2026-11-08T09:00:00Z', 80_000, 20_000),
      meeting('c', '2026-11-15T09:00:00Z', 40_000, 60_000, true),
      meeting('d', '2026-11-22T09:00:00Z', 40_000, 60_000),
    ]
    const o = summarizeMeetings(list, { period: '90', from: '2026-09-14', to: '2026-12-12' })
    expect(o.meShare).toBe(60)
    expect(o.insights).toContain('Za období mluvíte 60 % času řeči, klienti 40 %.')
    expect(o.insights).toContain('Na 2 z 4 schůzek mluvíte víc než 65 % času.')
    expect(o.insights).toContain('Váš podíl řeči klesá: u starších schůzek 80 %, u novějších 40 %.')
    expect(o.insights).toContain('Klienti se ptají v průměru 2× za schůzku, vy 0×.')
    expect(o.insights).toContain('Jedna schůzka byla nejspíš bez sluchátek, její čísla jsou méně přesná.')
  })

  it('z jedné schůzky žádné věty', () => {
    const o = summarizeMeetings([meeting('a', '2026-11-01T09:00:00Z', 80_000, 20_000)], { period: '30', from: '2026-11-13', to: '2026-12-12' })
    expect(o.insights).toEqual([])
  })
})
