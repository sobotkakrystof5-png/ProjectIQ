import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { preparePortalStudio } from '@/lib/__tests__/helpers/portal-studio'
import { preparePortalMoneyTables } from '@/lib/__tests__/helpers/portal-money-tables'
import { prepareConsultationTables } from '@/lib/__tests__/helpers/consultation-tables'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { setPortalDriverForTests, type PortalDriver, type PortalRow } from '@/lib/portal/db'

let db: PGlite

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
// Limity na IP jsou samostatně otestované a potřebují tabulku api_requests.
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: async () => false, recordApiRequest: async () => undefined }))

import { GET as feedGet } from '@/app/api/public/klient-kalendar/[token]/route'
import { listClientSpaceProjects, setEventForClient } from '@/app/calendar-client-actions'
import {
  WEEKDAY_HEADS,
  buildCalendarItems,
  dayNumber,
  groupItemsByDay,
  itemTimeRange,
  longDay,
  monthTitle,
  monthWeeks,
  shiftAnchor,
  weekDays,
  weekStart,
  weekTitle,
  type CalendarItem,
} from '@/lib/client-calendar/model'
import { buildCalendarFeed, buildItemIcs, icsFileName } from '@/lib/client-calendar/ics'
import { loadClientCalendar, loadClientCalendarItem } from '@/lib/portal/calendar'
import { generateFeedToken, hashFeedToken, parseFeedToken } from '@/lib/portal/calendar-feed'
import { loadClientOverview } from '@/lib/portal/overview'

// KP22 (R-162, D-K21): společný kalendář. Čisté funkce bez databáze, migrace 153
// dvakrát po sobě nad PGlite, klient čte jako role portal_app, odběr přes
// skutečný route handler a admin akce „Vidí klient".

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const MB = 'bbbbbbbb-0000-4000-8000-000000000b01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const PX = 'cccccccc-0000-4000-8000-0000000000c1' // zakázka bez klientského prostoru

const portalDriver: PortalDriver = {
  async transaction(queries) {
    await db.exec('BEGIN')
    try {
      await db.exec('SET LOCAL ROLE portal_app')
      const out: PortalRow[][] = []
      for (const q of queries) out.push((await db.query(q.text, [...q.params])).rows as PortalRow[])
      await db.exec('COMMIT')
      return out
    } catch (err) {
      await db.exec('ROLLBACK')
      throw err
    }
  },
}

/** Dotaz rolí portal_app v kontextu klienta (`null` = bez klienta). */
async function asClient<T = Record<string, unknown>>(clientId: string | null, sqlText: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE portal_app')
    if (clientId) await db.query("SELECT set_config('app.client_id', $1, true)", [clientId])
    const res = await db.query<T>(sqlText, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

/** Okamžik za `days` dní od teď v celou hodinu (ať nezáleží na minutách běhu testu). */
const inDays = (days: number, hour = 10): string => {
  const d = new Date(Date.now() + days * 86_400_000)
  d.setUTCHours(hour, 0, 0, 0)
  return d.toISOString()
}

let eventSeq = 0
/** Událost v kalendáři adminu; každá o hodinu dál, ať ji nezastaví překryvový guard. */
async function addEvent(over: Partial<{
  title: string
  description: string | null
  projectId: string | null
  visible: boolean
  clientTitle: string | null
  clientNote: string | null
  eventType: 'manual' | 'block'
  meetUrl: string | null
  startsAt: string
}> = {}): Promise<string> {
  eventSeq += 1
  const startsAt = over.startsAt ?? inDays(3 + eventSeq, 8 + (eventSeq % 8))
  const endsAt = new Date(new Date(startsAt).getTime() + 3_600_000).toISOString()
  const rows = await db.query<{ id: string }>(
    `INSERT INTO calendar_events (title, description, starts_at, ends_at, event_type, project_id, client_visible, client_title, client_note, meet_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id::text AS id`,
    [
      over.title ?? 'INTERNÍ název události',
      over.description === undefined ? 'TAJNÝ interní popis' : over.description,
      startsAt,
      endsAt,
      over.eventType ?? 'manual',
      over.projectId === undefined ? PA : over.projectId,
      over.visible ?? true,
      over.clientTitle === undefined ? 'Schůzka k návrhu' : over.clientTitle,
      over.clientNote === undefined ? 'Připravte si loga' : over.clientNote,
      over.meetUrl ?? null,
    ],
  )
  return rows.rows[0].id
}

/** Rezervace z prostoru a její zrcadlená událost v kalendáři (admin_slot_ensure_event, 105). */
async function mirrorEvent(startsAt: string): Promise<string> {
  const slot = await db.query<{ id: string }>(
    'INSERT INTO consultation_slots (project_id, scheduled_at, client_wish) VALUES ($1, $2, $3) RETURNING id::text AS id',
    [PA, startsAt, 'Návrh'],
  )
  const event = await db.query<{ id: string }>('SELECT admin_slot_ensure_event($1::uuid)::text AS id', [slot.rows[0].id])
  return event.rows[0].id
}

const portalEvents = async () =>
  (await db.query<Record<string, unknown>>('SELECT * FROM portal.events ORDER BY starts_at')).rows

beforeAll(async () => {
  process.env.PORTAL_INVITE_PEPPER = 'p'.repeat(40)
  process.env.NEXT_PUBLIC_APP_URL = 'https://www.zakaziq.example'
  db = new PGlite()
  await db.exec(`
    CREATE TABLE contacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL,
      merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL
    );
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text,
      description text, focus text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      survey_token uuid DEFAULT gen_random_uuid(), project_type text NOT NULL DEFAULT 'client',
      lead_pending boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE project_surveys (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
      nps smallint, completed_at timestamptz
    );
  `)
  await db.exec('CREATE TABLE client_feedback (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, nps integer NOT NULL, content text, created_at timestamptz DEFAULT now())')
  await db.exec(read('migrations', '092_client_requests.sql'))
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  await preparePortalMoneyTables(db)
  await prepareConsultationTables(db)
  for (const m of [
    '096_portal_requests_messages.sql', '113_portal_supabase_auth.sql', '121_sluzby_a_etapy.sql', '122_portal_penize_faktury.sql',
    '123_konzultace_z_volna.sql', '124_chat_s_klientem.sql', '125_prehled_klienta.sql', '126_poptavky_z_webu.sql',
    '146_portal_prihlaseni_emailem.sql',
  ]) {
    await db.exec(read('migrations', m))
  }
  await db.exec('CREATE ROLE portal_app NOLOGIN')
  await preparePortalStudio(db) // 149, 150, 151 a 153 poprvé
  // Migrace 153 podruhé a potřetí: druhý běh nic nerozbije.
  await db.exec(read('migrations', '153_portal_kalendar.sql'))
  await db.exec(read('migrations', '153_portal_kalendar.sql'))
  for (const stmt of read('scripts', 'portal-grants.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt)
  }
  await db.query(
    `INSERT INTO projects (id, client_name, description, status) VALUES
      ($1, 'Web A', 'Web pro kavárnu', 'in_progress'), ($2, 'Web B', 'Web B', 'in_progress'), ($3, 'Web bez prostoru', 'X', 'in_progress')`,
    [PA, PB, PX],
  )
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A'), ($2, 'Klient B')", [A, B])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query('SELECT portal.link_project($1, $2)', [B, PB])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES
      ($1, $2, 'sb-a', 'jana@example.cz', 'Jana', 'owner'), ($3, $4, 'sb-b', 'eva@example.cz', 'Eva', 'owner')`,
    [MA, A, MB, B],
  )
  setAdminDbForTests(pgliteAdminDriver(db))
  setPortalDriverForTests(portalDriver)
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setPortalDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    DELETE FROM calendar_events; DELETE FROM consultation_slots; DELETE FROM client_leads;
    DELETE FROM portal.calendar_feeds; DELETE FROM portal.consultations; DELETE FROM portal.phases;
    UPDATE portal.members SET removed_at = NULL; UPDATE portal.clients SET archived_at = NULL;
  `)
})

/* ─── Čisté funkce ────────────────────────────────────────────────────────── */

describe('KP22 — mřížka a řazení', () => {
  it('měsíc se skládá z plných týdnů od pondělí (listopad 2026 má šest týdnů)', () => {
    const weeks = monthWeeks('2026-11-15')
    expect(weeks).toHaveLength(6)
    expect(weeks[0][0]).toBe('2026-10-26')
    expect(weeks[5][6]).toBe('2026-12-06')
    expect(weeks.every((w) => w.length === 7)).toBe(true)
  })

  it('únor 2026 začíná v neděli a má pět týdnů, všechny dny jsou v mřížce', () => {
    const flat = monthWeeks('2026-02-10').flat()
    expect(flat).toHaveLength(35)
    for (let d = 1; d <= 28; d++) expect(flat).toContain(`2026-02-${String(d).padStart(2, '0')}`)
  })

  it('týden začíná pondělím, neděle patří k předchozímu', () => {
    expect(weekStart('2026-11-29')).toBe('2026-11-23')
    expect(weekStart('2026-11-30')).toBe('2026-11-30')
    expect(weekDays('2026-12-02')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
  })

  it('posun kotvy: měsíc o měsíc (i přes rok), týden o sedm dní', () => {
    expect(shiftAnchor('2026-12-15', 'mesic', -1)).toBe('2026-11-01')
    expect(shiftAnchor('2026-01-20', 'mesic', -1)).toBe('2025-12-01')
    expect(shiftAnchor('2026-12-31', 'mesic', 1)).toBe('2027-01-01')
    expect(shiftAnchor('2026-11-30', 'tyden', 1)).toBe('2026-12-07')
  })

  it('nadpisy po česku', () => {
    expect(monthTitle('2026-11-15')).toBe('listopad 2026')
    expect(weekTitle('2026-11-25')).toBe('23. – 29. listopadu 2026')
    expect(weekTitle('2026-12-02')).toBe('30. listopadu – 6. prosince 2026')
    expect(weekTitle('2026-12-30')).toBe('28. prosince 2026 – 3. ledna 2027')
    expect(longDay('2026-11-26')).toBe('čtvrtek 26. listopadu')
    expect(dayNumber('2026-11-05')).toBe(5)
    expect(WEEKDAY_HEADS[0]).toBe('po')
  })

  const base = { projectId: PA, projectName: 'Web A' }
  const items = (): CalendarItem[] =>
    buildCalendarItems({
      consultations: [{ id: 'c1', startsAt: '2026-12-03T14:00:00.000Z', endsAt: '2026-12-03T14:30:00.000Z', topic: 'Návrh', meetUrl: null, ...base }],
      events: [{ id: 'e1', startsAt: '2026-12-03T09:00:00.000Z', endsAt: '2026-12-03T10:00:00.000Z', title: 'Schůzka', note: null, meetUrl: null, ...base }],
      deadlines: [{ key: 'phase-1', day: '2026-12-03', title: 'Návrh úvodní stránky', who: 'my', state: 'planned', href: '/klient/projekt/x', ...base }],
    })

  it('termín bez času je před časovanými, ty podle začátku', () => {
    expect(items().map((i) => i.kind)).toEqual(['deadline', 'event', 'consultation'])
  })

  it('den položky je pražský den, ne UTC (23:30 UTC je už další den)', () => {
    const [it0] = buildCalendarItems({
      consultations: [],
      events: [{ id: 'e2', startsAt: '2026-11-30T23:30:00.000Z', endsAt: '2026-12-01T00:30:00.000Z', title: 'Pozdě', note: null, meetUrl: null, ...base }],
      deadlines: [],
    })
    expect(it0.day).toBe('2026-12-01')
  })

  it('seskupení podle dne a čas „od–do" jen v rámci jednoho dne', () => {
    const grouped = groupItemsByDay(items())
    expect([...grouped.keys()]).toEqual(['2026-12-03'])
    expect(grouped.get('2026-12-03')).toHaveLength(3)
    const consult = items().find((i) => i.kind === 'consultation')!
    expect(itemTimeRange(consult)).toBe('15:00–15:30')
    expect(itemTimeRange({ startsAt: '2026-12-03T22:30:00.000Z', endsAt: '2026-12-04T00:30:00.000Z' })).toBe('23:30')
    expect(itemTimeRange({ startsAt: null, endsAt: null })).toBeNull()
  })
})

/* ─── .ics ────────────────────────────────────────────────────────────────── */

describe('KP22 — soubor do kalendáře', () => {
  const NOW = new Date('2026-11-30T10:00:00Z')
  const item = (over: Partial<CalendarItem> = {}): CalendarItem => ({
    key: 'consultation-c1',
    kind: 'consultation',
    id: 'c1',
    day: '2026-12-03',
    startsAt: '2026-12-03T14:00:00.000Z',
    endsAt: '2026-12-03T14:30:00.000Z',
    title: 'Konzultace: Návrh',
    note: null,
    projectId: PA,
    projectName: 'Web A',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    who: 'spolu',
    state: null,
    href: null,
    ...over,
  })

  it('konzultace: UTC čas, stálé UID, Meet jako místo, připomínka 15 minut', () => {
    const ics = buildItemIcs(item(), { now: NOW })
    expect(ics).toContain('UID:klient-consultation-c1@zakaziq.cz')
    expect(ics).toContain('DTSTART:20261203T140000Z')
    expect(ics).toContain('DTEND:20261203T143000Z')
    expect(ics).toContain('LOCATION:https://meet.google.com/abc-defg-hij')
    expect(ics).toContain('TRIGGER:-PT15M')
    expect(ics.endsWith('\r\n')).toBe(true)
  })

  it('termín je celodenní a konec je den po termínu (i přes rok)', () => {
    const ics = buildItemIcs(item({ kind: 'deadline', startsAt: null, endsAt: null, day: '2026-12-31', meetUrl: null, href: '/klient/faktury' }), {
      now: NOW,
      baseUrl: 'https://www.zakaziq.example',
    })
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231')
    expect(ics).toContain('DTEND;VALUE=DATE:20270101')
    expect(ics).toContain('URL:https://www.zakaziq.example/klient/faktury')
    expect(ics).not.toContain('VALARM')
  })

  it('texty se escapují a dlouhé řádky se zalamují na 75 bajtů', () => {
    const ics = buildItemIcs(item({ title: 'Schůzka, návrh; "úvod"\nnový ' + 'dlouhý '.repeat(30), note: 'Poznámka; s čárkou, a\nzalomením' }), { now: NOW })
    expect(ics).toContain('Schůzka\\, návrh\\; "úvod"\\nnový')
    expect(ics).toContain('Poznámka\\; s čárkou\\, a\\nzalomením')
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75)
  })

  it('odkaz, který není https (javascript:, http:), se do souboru nedostane', () => {
    for (const meetUrl of ['javascript:alert(1)', 'http://meet.google.com/abc', 'data:text/html,x']) {
      const ics = buildItemIcs(item({ meetUrl }), { now: NOW })
      expect(ics).not.toContain('LOCATION')
      expect(ics).not.toContain('javascript')
    }
  })

  it('odběr: všechny položky, název kalendáře, obnova, bez připomínek; zakázka v názvu u víc zakázek', () => {
    const feed = buildCalendarFeed('ZakazIQ · Klient A', [item(), item({ key: 'event-e1', kind: 'event', id: 'e1', title: 'Schůzka' })], {
      now: NOW,
      showProject: true,
    })
    expect(feed.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(feed).toContain('X-WR-CALNAME:ZakazIQ · Klient A')
    expect(feed).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT6H')
    expect(feed).toContain('SUMMARY:Schůzka · Web A')
    expect(feed).not.toContain('VALARM')
  })

  it('název souboru je jen písmena a číslice, nikdy cesta ani znak řádku', () => {
    expect(icsFileName({ title: 'Návrh: úvodní stránka!' })).toBe('Navrh-uvodni-stranka.ics')
    expect(icsFileName({ title: '../../etc/passwd' })).toBe('etc-passwd.ics')
    expect(icsFileName({ title: '"\r\nSet-Cookie: x=1' })).toBe('Set-Cookie-x-1.ics')
    expect(icsFileName({ title: '' })).toBe('udalost.ics')
  })
})

/* ─── Odkaz na odběr ──────────────────────────────────────────────────────── */

describe('KP22 — token odběru', () => {
  it('token má 256 bitů, v databázi je jen otisk, který se tokenu nerovná', () => {
    const { token, hash } = generateFeedToken()
    expect(token).toMatch(/^zkal_[A-Za-z0-9_-]{43}$/)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).toBe(hashFeedToken(token))
    expect(hash).not.toContain(token)
    expect(generateFeedToken().token).not.toBe(token)
  })

  it('z adresy se přijme token i s příponou .ics, cokoli jiného ne', () => {
    const { token } = generateFeedToken()
    expect(parseFeedToken(token)).toBe(token)
    expect(parseFeedToken(`${token}.ics`)).toBe(token)
    for (const bad of ['', 'zkal_kratky', `x${token}`, `${token}x`, `${token}/..`, token.slice(0, -1), `${token}.ics.ics`, 'zi_' + 'a'.repeat(32)]) {
      expect(parseFeedToken(bad)).toBeNull()
    }
  })

  it('bez pepře odkaz nejde vytvořit', () => {
    const saved = process.env.PORTAL_INVITE_PEPPER
    process.env.PORTAL_INVITE_PEPPER = ''
    try {
      expect(() => generateFeedToken()).toThrow()
    } finally {
      process.env.PORTAL_INVITE_PEPPER = saved
    }
  })
})

/* ─── Migrace 153: viditelné události ─────────────────────────────────────── */

describe('migrace 153 — události pro klienta', () => {
  it('projekce nenese nic z interních polí', async () => {
    const cols = await db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = 'portal' AND table_name = 'events' ORDER BY ordinal_position",
    )
    expect(cols.rows.map((c) => c.column_name)).toEqual(['id', 'client_id', 'project_id', 'starts_at', 'ends_at', 'title', 'note', 'meet_url'])
  })

  it('neviditelná událost se do prostoru nedostane', async () => {
    await addEvent({ visible: false })
    expect(await portalEvents()).toHaveLength(0)
  })

  it('viditelná událost nese jen text pro klienta, ne interní název a popis', async () => {
    await addEvent({ visible: true })
    const rows = await portalEvents()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ title: 'Schůzka k návrhu', note: 'Připravte si loga', client_id: A, project_id: PA })
    expect(JSON.stringify(rows[0])).not.toContain('INTERNÍ')
    expect(JSON.stringify(rows[0])).not.toContain('TAJNÝ')
  })

  it('bez názvu pro klienta je „Schůzka", interní název se klientovi nikdy neukáže sám', async () => {
    await addEvent({ clientTitle: null, clientNote: null })
    const [row] = await portalEvents()
    expect(row.title).toBe('Schůzka')
    expect(row.note).toBeNull()
  })

  it('změna textu, času a skrytí se propíše; smazání události ji odstraní', async () => {
    const id = await addEvent()
    await db.query("UPDATE calendar_events SET client_title = 'Nový název' WHERE id = $1", [id])
    expect((await portalEvents())[0].title).toBe('Nový název')
    await db.query("UPDATE calendar_events SET starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' WHERE id = $1", [id])
    expect(await portalEvents()).toHaveLength(1)
    await db.query('UPDATE calendar_events SET client_visible = false WHERE id = $1', [id])
    expect(await portalEvents()).toHaveLength(0)
    await db.query('UPDATE calendar_events SET client_visible = true WHERE id = $1', [id])
    expect(await portalEvents()).toHaveLength(1)
    await db.query('DELETE FROM calendar_events WHERE id = $1', [id])
    expect(await portalEvents()).toHaveLength(0)
  })

  it('blokace, událost bez zakázky a zakázka bez prostoru se nezobrazí', async () => {
    await addEvent({ eventType: 'block' })
    await addEvent({ projectId: null })
    await addEvent({ projectId: PX })
    expect(await portalEvents()).toHaveLength(0)
  })

  it('zakázka propojená s prostorem později: viditelné události se doplní', async () => {
    await addEvent({ projectId: PX })
    expect(await portalEvents()).toHaveLength(0)
    await db.query('SELECT portal.link_project($1, $2)', [A, PX])
    const rows = await portalEvents()
    expect(rows).toHaveLength(1)
    expect(rows[0].project_id).toBe(PX)
    await db.query('DELETE FROM portal.projects WHERE id = $1', [PX]) // odpojení smaže projekci
    expect(await portalEvents()).toHaveLength(0)
  })

  it('zrcadlo konzultace (z rezervace) se nezobrazí podruhé, konzultaci klient vidí jinak', async () => {
    const mirrorId = await mirrorEvent(inDays(20, 9))
    await db.query("UPDATE calendar_events SET client_visible = true, client_title = 'Duplicita' WHERE id = $1", [mirrorId])
    expect(await portalEvents()).toHaveLength(0)
    expect((await db.query('SELECT 1 FROM portal.consultations')).rows).toHaveLength(1)
  })

  it('odkaz na schůzku jen z Google Meet (cizí adresu nepustí už samotný kalendář, projekce ji nikdy nepřevezme)', async () => {
    const id = await addEvent()
    expect((await portalEvents())[0].meet_url).toBeNull()
    await db.query("UPDATE calendar_events SET meet_url = 'https://meet.google.com/abc-defg-hij' WHERE id = $1", [id])
    expect((await portalEvents())[0].meet_url).toBe('https://meet.google.com/abc-defg-hij')
    expect(await code(db.query("UPDATE calendar_events SET meet_url = 'https://evil.example/x' WHERE id = $1", [id]))).toBe('23514')
    expect(await code(db.query("INSERT INTO portal.events (id, client_id, project_id, starts_at, ends_at, title, meet_url) VALUES (gen_random_uuid(), $1, $2, now(), now(), 'x', 'https://evil.example/x')", [A, PA]))).toBe('23514')
  })

  it('klient A vidí jen svoje, klient B své, bez klienta nikdo nic a zapisovat nejde', async () => {
    await addEvent({ projectId: PA, clientTitle: 'Pro A' })
    await addEvent({ projectId: PB, clientTitle: 'Pro B' })
    expect((await asClient<{ title: string }>(A, 'SELECT title FROM portal.events')).map((r) => r.title)).toEqual(['Pro A'])
    expect((await asClient<{ title: string }>(B, 'SELECT title FROM portal.events')).map((r) => r.title)).toEqual(['Pro B'])
    expect(await asClient(null, 'SELECT * FROM portal.events')).toHaveLength(0)
    expect(await code(asClient(A, `INSERT INTO portal.events (id, client_id, project_id, starts_at, ends_at, title) VALUES (gen_random_uuid(), $1, $2, now(), now(), 'x')`, [A, PA]))).toBe('42501')
    expect(await code(asClient(A, 'SELECT client_visible FROM calendar_events'))).toBe('42501')
  })
})

/* ─── Migrace 153: odběr ──────────────────────────────────────────────────── */

describe('migrace 153 — odběr kalendáře', () => {
  const hashOf = () => generateFeedToken().hash
  const create = (clientId: string | null, member: string, hash: string) =>
    asClient(clientId, 'SELECT portal.create_calendar_feed($1, $2)', [member, hash])
  const lookup = (hash: string) => asClient<{ client_id: string; member_id: string }>(null, 'SELECT * FROM portal.calendar_feed_lookup($1)', [hash])

  it('odkaz najde klienta a člena a zapíše čtení', async () => {
    const h = hashOf()
    await create(A, MA, h)
    const rows = await lookup(h)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ client_id: A, member_id: MA })
    const feed = await db.query<{ last_read_at: Date | null }>('SELECT last_read_at FROM portal.calendar_feeds')
    expect(feed.rows[0].last_read_at).not.toBeNull()
  })

  it('nový odkaz nahradí starý, jeden odkaz na člena', async () => {
    const h1 = hashOf()
    const h2 = hashOf()
    await create(A, MA, h1)
    await create(A, MA, h2)
    expect(await lookup(h1)).toHaveLength(0)
    expect(await lookup(h2)).toHaveLength(1)
    expect((await db.query('SELECT 1 FROM portal.calendar_feeds')).rows).toHaveLength(1)
  })

  it('člena cizího klienta, špatný otisk ani chybějící klient nejdou', async () => {
    expect(await code(create(B, MA, hashOf()))).toBe('P0002')
    expect(await code(create(A, MA, 'neni-hash'))).toBe('P0002')
    expect(await code(create(A, MA, 'A'.repeat(64)))).toBe('P0002')
    expect(await code(create(null, MA, hashOf()))).toBe('P0002')
    expect(await lookup('neni-hash')).toHaveLength(0)
  })

  it('zrušit cizí odkaz nejde, vlastní ano', async () => {
    const h = hashOf()
    await create(A, MA, h)
    await asClient(B, 'SELECT portal.revoke_calendar_feed($1)', [MA])
    expect(await lookup(h)).toHaveLength(1)
    await asClient(A, 'SELECT portal.revoke_calendar_feed($1)', [MA])
    expect(await lookup(h)).toHaveLength(0)
  })

  it('odebraný člen a archivovaný klient odkaz nepoužijí', async () => {
    const h = hashOf()
    await create(A, MA, h)
    await db.query('UPDATE portal.members SET removed_at = now() WHERE id = $1', [MA])
    expect(await lookup(h)).toHaveLength(0)
    expect(await code(create(A, MA, hashOf()))).toBe('P0002')
    await db.query('UPDATE portal.members SET removed_at = NULL WHERE id = $1', [MA])
    expect(await lookup(h)).toHaveLength(1)
    await db.query('UPDATE portal.clients SET archived_at = now() WHERE id = $1', [A])
    expect(await lookup(h)).toHaveLength(0)
  })

  it('klient nepřečte otisk odkazu ani cizí odkazy, vidí jen že existuje', async () => {
    await create(A, MA, hashOf())
    await create(B, MB, hashOf())
    expect(await code(asClient(A, 'SELECT token_hash FROM portal.calendar_feeds'))).toBe('42501')
    const mine = await asClient<{ member_id: string }>(A, 'SELECT member_id FROM portal.calendar_feeds')
    expect(mine.map((r) => r.member_id)).toEqual([MA])
  })

  it('smazání člena smaže i jeho odkaz', async () => {
    await db.query(`INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES ('aaaaaaaa-0000-4000-8000-000000000a02', $1, 'sb-a2', 'petr@example.cz', 'Petr', 'member')`, [A])
    await create(A, 'aaaaaaaa-0000-4000-8000-000000000a02', hashOf())
    await db.query("DELETE FROM portal.members WHERE id = 'aaaaaaaa-0000-4000-8000-000000000a02'")
    expect((await db.query('SELECT 1 FROM portal.calendar_feeds')).rows).toHaveLength(0)
  })
})

/* ─── Načtení kalendáře klienta ───────────────────────────────────────────── */

describe('KP22 — kalendář klienta', () => {
  async function overviewFor(clientId: string, memberId: string) {
    return loadClientOverview(clientId, memberId, [])
  }

  it('složí konzultace, události a termíny; starší než 45 dní vynechá', async () => {
    await db.query(
      `INSERT INTO portal.consultations (id, client_id, project_id, starts_at, ends_at, topic, channel)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'Návrh', 'meet'), (gen_random_uuid(), $1, $2, $5, $6, 'Stará', 'meet')`,
      [A, PA, inDays(5, 9), inDays(5, 10), inDays(-70, 9), inDays(-70, 10)],
    )
    await addEvent({ clientTitle: 'Schůzka k návrhu' })
    await addEvent({ projectId: PB, clientTitle: 'Cizí' })
    await db.query(
      `INSERT INTO portal.phases (id, client_id, project_id, position, name, due_date, status)
       VALUES (gen_random_uuid(), $1, $2, 1, 'Návrh úvodní stránky', (now() + interval '9 days')::date, 'in_progress')`,
      [A, PA],
    )
    const calendar = await loadClientCalendar(A, MA, await overviewFor(A, MA))
    expect(calendar.eventsAvailable).toBe(true)
    expect(calendar.items.map((i) => i.kind).sort()).toEqual(['consultation', 'deadline', 'event'])
    expect(calendar.items.map((i) => i.title)).toEqual(expect.arrayContaining(['Konzultace: Návrh', 'Schůzka k návrhu', 'Návrh úvodní stránky']))
    expect(calendar.items.map((i) => i.title)).not.toContain('Cizí')
    expect(calendar.items.find((i) => i.kind === 'deadline')?.who).toBe('my')
    expect(calendar.items.every((i) => i.projectName === 'Web A')).toBe(true)
  })

  it('stav odběru: nejdřív vypnutý, po zapnutí zapnutý, odkaz nikdy', async () => {
    const overview = await overviewFor(A, MA)
    expect((await loadClientCalendar(A, MA, overview)).feed).toMatchObject({ available: true, active: false, createdAt: null })
    await asClient(A, 'SELECT portal.create_calendar_feed($1, $2)', [MA, generateFeedToken().hash])
    const feed = (await loadClientCalendar(A, MA, overview)).feed
    expect(feed.active).toBe(true)
    expect(feed.createdAt).not.toBeNull()
    expect(JSON.stringify(feed)).not.toContain('token')
  })

  it('jedna položka ke stažení: vlastní ano, cizí klient, neplatné id i blokace ne', async () => {
    const own = await addEvent({ clientTitle: 'Moje' })
    expect(await loadClientCalendarItem(A, 'udalost', own)).toMatchObject({ kind: 'event', title: 'Moje', projectName: 'Web A' })
    expect(await loadClientCalendarItem(B, 'udalost', own)).toBeNull()
    expect(await loadClientCalendarItem(A, 'udalost', 'neni-uuid')).toBeNull()
    expect(await loadClientCalendarItem(A, 'konzultace', own)).toBeNull()
    const blocked = await addEvent({ eventType: 'block' })
    expect(await loadClientCalendarItem(A, 'udalost', blocked)).toBeNull()
  })
})

/* ─── Veřejný odběr přes skutečný route handler ───────────────────────────── */

describe('KP22 — veřejný odběr', () => {
  const call = (segment: string) =>
    feedGet(new NextRequest(`https://www.zakaziq.example/api/public/klient-kalendar/${segment}`, { headers: { 'x-forwarded-for': '203.0.113.7' } }), {
      params: Promise.resolve({ token: segment }),
    })

  async function subscribe() {
    const { token, hash } = generateFeedToken()
    await asClient(A, 'SELECT portal.create_calendar_feed($1, $2)', [MA, hash])
    return token
  }

  it('platný odkaz vrátí kalendář klienta bez cizích a interních údajů', async () => {
    const token = await subscribe()
    await addEvent({ projectId: PA, clientTitle: 'Schůzka k návrhu', clientNote: 'Připravte si loga' })
    await addEvent({ projectId: PB, clientTitle: 'Cizí schůzka' })
    await addEvent({ projectId: PA, visible: false, clientTitle: 'Neviditelná' })
    const res = await call(`${token}.ics`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/calendar')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-robots-tag')).toContain('noindex')
    const body = await res.text()
    expect(body).toContain('BEGIN:VCALENDAR')
    expect(body).toContain('X-WR-CALNAME:ZakazIQ · Klient A')
    expect(body).toContain('SUMMARY:Schůzka k návrhu')
    expect(body).toContain('Připravte si loga')
    for (const forbidden of ['Cizí schůzka', 'Neviditelná', 'INTERNÍ', 'TAJNÝ']) expect(body).not.toContain(forbidden)
  })

  it('odkaz bez přípony funguje taky', async () => {
    const token = await subscribe()
    expect((await call(token)).status).toBe(200)
  })

  it('zneplatněný, neznámý, špatně tvarovaný i prázdný odkaz je stejné 404', async () => {
    const token = await subscribe()
    await asClient(A, 'SELECT portal.revoke_calendar_feed($1)', [MA])
    const unknown = generateFeedToken().token
    for (const segment of [`${token}.ics`, `${unknown}.ics`, 'zkal_kratky', 'nesmysl', `${token}x`]) {
      const res = await call(segment)
      expect(res.status).toBe(404)
      expect(await res.text()).toBe('Kalendář neexistuje.')
    }
  })

  it('bez pepře server odběr nevydá', async () => {
    const token = await subscribe()
    const saved = process.env.PORTAL_INVITE_PEPPER
    process.env.PORTAL_INVITE_PEPPER = ''
    try {
      expect((await call(token)).status).toBe(404)
    } finally {
      process.env.PORTAL_INVITE_PEPPER = saved
    }
  })
})

/* ─── Admin: „Vidí klient" ────────────────────────────────────────────────── */

describe('KP22 — admin ukáže událost klientovi', () => {
  async function plainEvent(): Promise<string> {
    return addEvent({ visible: false, projectId: null, clientTitle: null, clientNote: null })
  }

  it('seznam zakázek s přístupem do prostoru', async () => {
    const list = await listClientSpaceProjects()
    expect(list.map((p) => p.name)).toEqual(['Web A', 'Web B'])
    expect(list[0]).toMatchObject({ id: PA, clientName: 'Klient A' })
  })

  it('uloží zakázku, název a poznámku, klient událost uvidí', async () => {
    const id = await plainEvent()
    expect(await setEventForClient({ eventId: id, projectId: PA, visible: true, title: ' Schůzka k návrhu ', note: 'Co si připravit' })).toEqual({ ok: true })
    const row = (await db.query<Record<string, unknown>>('SELECT project_id, client_visible, client_title, client_note FROM calendar_events WHERE id = $1', [id])).rows[0]
    expect(row).toMatchObject({ project_id: PA, client_visible: true, client_title: 'Schůzka k návrhu', client_note: 'Co si připravit' })
    expect((await portalEvents()).map((r) => r.title)).toEqual(['Schůzka k návrhu'])
    // Vypnutí: zakázka zůstane, klient událost nevidí.
    expect(await setEventForClient({ eventId: id, projectId: PA, visible: false, title: '', note: '' })).toEqual({ ok: true })
    expect(await portalEvents()).toHaveLength(0)
  })

  it('ukázat bez zakázky nebo bez názvu nejde, ani zakázku bez prostoru', async () => {
    const id = await plainEvent()
    expect(await setEventForClient({ eventId: id, projectId: null, visible: true, title: 'x', note: '' })).toMatchObject({ ok: false, error: expect.stringContaining('zakázku') })
    expect(await setEventForClient({ eventId: id, projectId: PA, visible: true, title: '  ', note: '' })).toMatchObject({ ok: false, error: expect.stringContaining('jmenuje') })
    expect(await setEventForClient({ eventId: id, projectId: PX, visible: true, title: 'x', note: '' })).toMatchObject({ ok: false, error: expect.stringContaining('klientského prostoru') })
    expect((await db.query<{ client_visible: boolean }>('SELECT client_visible FROM calendar_events WHERE id = $1', [id])).rows[0].client_visible).toBe(false)
  })

  it('blokace a zrcadlo konzultace nejdou, neplatný vstup taky', async () => {
    const block = await addEvent({ eventType: 'block', visible: false })
    expect(await setEventForClient({ eventId: block, projectId: PA, visible: true, title: 'x', note: '' })).toMatchObject({ ok: false })
    const mirrorId = await mirrorEvent(inDays(25, 9))
    expect(await setEventForClient({ eventId: mirrorId, projectId: PA, visible: true, title: 'x', note: '' })).toMatchObject({ ok: false })
    expect(await setEventForClient({ eventId: 'neni-uuid', projectId: PA, visible: true, title: 'x', note: '' })).toMatchObject({ ok: false })
    const id = await plainEvent()
    expect(await setEventForClient({ eventId: id, projectId: PA, visible: true, title: 'x'.repeat(121), note: '' })).toMatchObject({ ok: false, error: expect.stringContaining('120') })
    expect(await setEventForClient({ eventId: id, projectId: PA, visible: true, title: 'x', note: 'y'.repeat(501) })).toMatchObject({ ok: false, error: expect.stringContaining('500') })
  })
})

/* ─── Hlídání zdrojáků ────────────────────────────────────────────────────── */

describe('KP22 — hlídání zdrojáků', () => {
  it('práva pro portal_app: události jen čtení, odkaz bez otisku a jen úzké funkce', () => {
    const grants = read('scripts', 'portal-grants.sql')
    expect(grants).toContain('GRANT SELECT ON portal.events TO portal_app;')
    expect(grants).toContain('GRANT SELECT (id, client_id, member_id, created_at, last_read_at) ON portal.calendar_feeds TO portal_app;')
    expect(grants).not.toMatch(/GRANT[^;]*token_hash[^;]*portal_app/)
    expect(grants).not.toMatch(/GRANT (ALL|INSERT|UPDATE|DELETE)[^;]*portal\.(events|calendar_feeds)/)
  })

  it('migrace: funkce se SECURITY DEFINER mají pevný search_path a nejsou pro PUBLIC', () => {
    const m = read('migrations', '153_portal_kalendar.sql')
    const defs = m.match(/CREATE OR REPLACE FUNCTION portal\.\w+/g) ?? []
    expect(defs.length).toBe(6)
    expect(m.match(/SECURITY DEFINER SET search_path = pg_catalog, portal(, public)? AS/g)).toHaveLength(6)
    for (const fn of ['put_event(uuid)', 'sync_event()', 'backfill_events()', 'create_calendar_feed(uuid, text)', 'revoke_calendar_feed(uuid)', 'calendar_feed_lookup(text)']) {
      expect(m).toContain(`REVOKE ALL ON FUNCTION portal.${fn} FROM PUBLIC;`)
    }
  })

  it('veřejný odběr i stažení události: žádná zbytečná cesta, kontrola přihlášení a 404 pro cizí', () => {
    const feed = read('app', 'api', 'public', 'klient-kalendar', '[token]', 'route.ts')
    expect(feed).toContain('parseFeedToken')
    expect(feed).toContain('isApiRateLimited')
    expect(feed).toContain("'Cache-Control': 'no-store'")
    const one = read('app', 'api', 'klient', 'kalendar', '[typ]', '[id]', 'route.ts')
    expect(one).toContain('getPortalContext()')
    expect(one).toContain('icsFileName(item)')
  })
})
