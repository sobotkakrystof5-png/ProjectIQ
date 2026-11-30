import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePortalStudio } from '@/lib/__tests__/helpers/portal-studio'
import { preparePortalMoneyTables } from '@/lib/__tests__/helpers/portal-money-tables'
import { prepareConsultationTables } from '@/lib/__tests__/helpers/consultation-tables'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'

let db: PGlite
const afterFns: (() => unknown)[] = []

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, getAdminSession: async () => ({ email: 'admin@example.cz' }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => unknown) => void afterFns.push(fn) }))

import {
  createManualSummary,
  deleteSummaryDraft,
  saveSummary,
  sendSummary,
  undoSendSummary,
} from '@/app/client-summary-actions'
import { saveMeetingSummary, sendMeetingToPortal } from '@/app/meeting-summary-actions'
import { amountsIn, checkDraft, checkIntro } from '@/lib/admin/client-summary/check'
import { summaryEmail } from '@/lib/admin/client-summary/email'
import {
  clientChatBody,
  defaultSubject,
  normalizeContent,
  sendError,
  type SummaryContent,
} from '@/lib/admin/client-summary/model'
import {
  cancelSend,
  createSummary,
  deliverSummary,
  flushDueSummaries,
  loadSummary,
  loadSummaryTodos,
  portalProjectsForContact,
  purgeSummaries,
  saveSummaryContent,
  scheduleSend,
} from '@/lib/admin/client-summary/store'

// KP21 (R-162, D-K26): shrnutí po schůzce. Migrace 152 dvakrát po sobě nad
// PGlite; odeslání jednou, „Zpět", oddělení klienta a poznámky jen pro Kryštofa.

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PX = 'cccccccc-0000-4000-8000-0000000000c1' // zakázka mimo klientský prostor
const C1 = 'dddddddd-0000-4000-8000-0000000000d1'
const M1 = 'eeeeeeee-0000-4000-8000-0000000000e1'

const TRANSCRIPT = [
  '[0:05] Kryštof: Dobrý den, tak pojďme na web.',
  '[0:20] Klient: Chtěl bych e-shop, rozpočet mám do třiceti tisíc.',
  '[0:40] Kryštof: Návrh vám pošlu do středy.',
  '[1:10] Klient: A fotky produktů pošlu zítra.',
].join('\n')

const VOICE_SUMMARY = {
  title: 'Schůzka o e-shopu',
  summary: 'Probírali jsme nový e-shop.',
  agreements: ['Rozpočet je do 30 tisíc.'],
  mySteps: ['Pošlu návrh do středy.'],
  clientSteps: ['Pošlete fotky produktů.'],
  openQuestions: [],
  internalNotes: ['Klient je opatrný na cenu.'],
}

const FIELDS = {
  subject: 'Shrnutí schůzky z 3. prosince',
  intro: 'Probírali jsme nový e-shop.',
  agreements: ['Rozpočet je do 30 tisíc.'],
  mySteps: ['Pošlu návrh do středy.'],
  clientSteps: ['Pošlete fotky produktů.'],
  openQuestions: [] as string[],
  internalNotes: ['Klient je opatrný na cenu.'],
}

const content = (over: Partial<SummaryContent> = {}): SummaryContent =>
  normalizeContent({
    subject: 'Shrnutí schůzky z 3. prosince',
    intro: 'Probírali jsme nový e-shop.',
    agreements: ['Rozpočet je do 30 tisíc.'],
    mySteps: ['Pošlu návrh do středy.', 'Připravím cenovou nabídku.'],
    clientSteps: ['Pošlete fotky produktů.'],
    openQuestions: ['Zatím nevíme, kolik bude jazyků.'],
    internalNotes: ['TAJNÁ poznámka jen pro mě'],
    itemPicks: [0],
    ...over,
  })

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE contacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, email text, phone text,
      merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL
    );
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text,
      description text, focus text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )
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
  await preparePortalStudio(db)
  // Voice (138, 139) a shrnutí (152), vše dvakrát: druhý běh nic nerozbije.
  for (const m of ['138_zakaziq_voice.sql', '139_voice_schuzky.sql', '152_shrnuti_schuzek.sql']) {
    await db.exec(read('migrations', m))
    await db.exec(read('migrations', m))
  }
  for (const stmt of read('scripts', 'portal-grants.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt)
  }
  await db.query("INSERT INTO contacts (id, display_name) VALUES ($1, 'Jana Nováková')", [C1])
  await db.query(`INSERT INTO projects (id, client_name, contact_id) VALUES ($1, 'Web A', $2), ($3, 'Web bez prostoru', $2)`, [PA, C1, PX])
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A')", [A])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES ($1, $2, 'sb-a', 'jana@example.cz', 'Jana', 'owner')`,
    [MA, A],
  )
  setAdminDbForTests(pgliteAdminDriver(db))
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  afterFns.length = 0
  await db.exec('DELETE FROM meeting_summaries; DELETE FROM voice_meeting_turns; DELETE FROM voice_meetings; DELETE FROM portal.work_items; DELETE FROM portal.messages;')
})

async function meeting(): Promise<void> {
  await db.query(
    `INSERT INTO voice_meetings (id, title, started_at, status, contact_id) VALUES ($1, 'Schůzka', now() - interval '2 hours', 'done', $2)`,
    [M1, C1],
  )
  await db.query(
    `INSERT INTO voice_meeting_turns (meeting_id, track, idx, start_ms, duration_ms, status, text) VALUES ($1, 'other', 0, 0, 5000, 'ok', 'rozpočet mám do třiceti tisíc')`,
    [M1],
  )
}

/** Odeslání teď, ne za 15 s: čas odeslání se přesune do minulosti. */
async function dueNow(id: string) {
  await db.query("UPDATE meeting_summaries SET send_at = now() - interval '1 second' WHERE id = $1", [id])
}

const okSend = vi.fn(async () => ({ ok: true as const, id: 'resend-1' }))

describe('KP21 — kontrola návrhu od modelu', () => {
  it('částky: čísla, tisíce, miliony, koruny', () => {
    expect(amountsIn('Cena je 30 000 Kč a záloha 30 tisíc.')).toEqual([30000, 30000])
    expect(amountsIn('Rozpočet 1,5 milionu, doprava 250 korun.')).toEqual([1_500_000, 250])
    expect(amountsIn('Sejdeme se ve středu 3. 12.')).toEqual([])
  })

  it('bod bez citace v přepisu a bod s vymyšlenou částkou zmizí', () => {
    const res = checkDraft(
      {
        summary: 'Probírali jsme e-shop. Rozpočet je 80 tisíc.',
        agreements: [
          { text: 'Rozpočet je do 30 tisíc.', quote: 'rozpočet mám do třiceti tisíc' },
          { text: 'Web bude hotový za týden.', quote: 'hotovo bude za týden' },
          { text: 'Rozpočet je 80 tisíc.', quote: 'Rozpočet mám do třiceti tisíc' },
        ],
        my_steps: [{ text: 'Pošlu návrh do středy.', quote: 'Návrh vám pošlu do středy' }],
        client_steps: [{ text: 'Pošlete fotky produktů.', quote: 'fotky produktů pošlu zítra' }],
        open_questions: [],
        internal_notes: ['Klient váhá.'],
      },
      TRANSCRIPT,
      '2026-12-03T10:00:00Z',
    )
    expect(res.content.agreements).toEqual(['Rozpočet je do 30 tisíc.'])
    expect(res.content.mySteps).toEqual(['Pošlu návrh do středy.'])
    expect(res.content.clientSteps).toEqual(['Pošlete fotky produktů.'])
    expect(res.content.internalNotes).toEqual(['Klient váhá.'])
    // Dva vyřazené body a jedna věta úvodu s částkou, která nezazněla.
    expect(res.dropped).toBe(3)
    expect(res.content.intro).toBe('Probírali jsme e-shop.')
    // Nic není předzaškrtnuté a předmět je z data schůzky, ne od modelu.
    expect(res.content.itemPicks).toEqual([])
    expect(res.content.subject).toBe('Shrnutí schůzky z 3. prosince')
  })

  it('úvod: věta s doloženou částkou zůstane', () => {
    const r = checkIntro('Rozpočet je do 30 tisíc. Cena je 90 tisíc.', TRANSCRIPT)
    expect(r.text).toBe('Rozpočet je do 30 tisíc.')
    expect(r.dropped).toBe(1)
  })
})

describe('KP21 — obsah, chat a e-mail', () => {
  it('odeslat jde jen s předmětem a něčím pro klienta', () => {
    expect(sendError(normalizeContent({ subject: '', intro: 'Ahoj, tady shrnutí.' }))).toMatch(/předmět/i)
    expect(sendError(normalizeContent({ subject: 'X', intro: '' }))).toMatch(/aspoň/i)
    expect(sendError(content())).toBeNull()
    expect(sendError(normalizeContent({ subject: 'X', intro: 'a'.repeat(2000), agreements: Array(12).fill('x'.repeat(390)).map((s, i) => `${s}${i}`) }))).toMatch(/dlouhé/)
  })

  it('výběr položek Procesu drží jen platné indexy', () => {
    expect(normalizeContent({ mySteps: ['Jedna věc', 'Druhá věc'], itemPicks: [1, 1, 7, -1, 0.5] }).itemPicks).toEqual([1])
    expect(defaultSubject(null)).toBe('Shrnutí schůzky')
  })

  it('poznámky jen pro Kryštofa nejsou v chatu ani v e-mailu; HTML se escapuje', () => {
    const c = content({ agreements: ['<script>alert(1)</script> & "uvozovky"'] })
    const chat = clientChatBody(c, '2026-12-03T10:00:00Z')
    expect(chat).not.toContain('TAJNÁ')
    const mail = summaryEmail({ content: c, projectName: 'Web <A>', meetingAt: '2026-12-03T10:00:00Z', link: 'https://www.zakaziq.cz/klient/zpravy/x' })
    expect(mail.text).not.toContain('TAJNÁ')
    expect(mail.html).not.toContain('TAJNÁ')
    expect(mail.html).not.toContain('<script>')
    expect(mail.html).toContain('&lt;script&gt;')
    expect(mail.html).toContain('Web &lt;A&gt;')
    expect(mail.subject).toBe('Shrnutí schůzky z 3. prosince')
  })

  it('odkaz mimo http(s) se do tlačítka nedostane', () => {
    const mail = summaryEmail({ content: content(), projectName: 'Web', meetingAt: null, link: 'javascript:alert(1)' })
    expect(mail.html).not.toContain('javascript:')
  })
})

describe('KP21 — databáze (migrace 152)', () => {
  it('zakázky kontaktu jsou jen ty v klientském prostoru', async () => {
    const list = await portalProjectsForContact(C1)
    expect(list.map((p) => p.id)).toEqual([PA])
  })

  it('ze schůzky nejvýš jedno shrnutí; opakované založení vrátí to první', async () => {
    await meeting()
    const a = await createSummary({ projectId: PA, source: 'voice', voiceMeetingId: M1, meetingAt: null, content: content() })
    const b = await createSummary({ projectId: PA, source: 'voice', voiceMeetingId: M1, meetingAt: null, content: content() })
    expect(a.created).toBe(true)
    expect(b).toEqual({ id: a.id, created: false })
  })

  it('upravit jde jen koncept, „Zpět" jen před časem odeslání', async () => {
    const { id } = await createSummary({ projectId: PA, source: 'manual', meetingAt: null, content: content() })
    expect(await saveSummaryContent(id, content({ intro: 'Jiný úvod.' }))).toBe(true)
    expect((await loadSummary(id))?.content.intro).toBe('Jiný úvod.')

    expect(await scheduleSend(id)).not.toBeNull()
    expect(await scheduleSend(id)).toBeNull() // podruhé nejde
    expect(await saveSummaryContent(id, content())).toBe(false) // odesílá se
    expect(await deliverSummary(id, { send: okSend })).toBe('skipped') // čas ještě nenadešel
    expect(await cancelSend(id)).toBe(true)
    expect((await loadSummary(id))?.status).toBe('draft')

    await scheduleSend(id)
    await dueNow(id)
    expect(await cancelSend(id)).toBe(false) // čas nadešel, zpět už ne
  })

  it('odeslání: zpráva v chatu, e-mail členům, vybrané položky; jednou a bez poznámek', async () => {
    okSend.mockClear()
    const { id } = await createSummary({ projectId: PA, source: 'manual', meetingAt: '2026-12-03T10:00:00Z', content: content() })
    await scheduleSend(id)
    await dueNow(id)
    expect(await deliverSummary(id, { send: okSend })).toBe('sent')
    expect(await deliverSummary(id, { send: okSend })).toBe('skipped') // podruhé nic

    const s = await loadSummary(id)
    expect(s?.status).toBe('sent')
    expect(s?.hasMessage).toBe(true)
    expect(s?.emailsSent).toBe(1)
    expect(s?.recipients).toBe(1)
    expect(s?.itemCount).toBe(1)

    expect(okSend).toHaveBeenCalledTimes(1)
    const mail = okSend.mock.calls[0] as unknown as [{ to: string; text: string; html: string; idempotencyKey: string }]
    expect(mail[0].to).toBe('jana@example.cz')
    expect(mail[0].idempotencyKey).toMatch(/^shrnuti-/)
    expect(mail[0].text).not.toContain('TAJNÁ')

    const msgs = (await db.query<{ author: string; body: string }>('SELECT author, body FROM portal.messages WHERE project_id = $1', [PA])).rows
    expect(msgs).toHaveLength(1)
    expect(msgs[0].author).toBe('admin')
    expect(msgs[0].body).toContain('Rozpočet je do 30 tisíc.')
    expect(msgs[0].body).not.toContain('TAJNÁ')

    // Jen zaškrtnutá položka, ve stavu „čeká na potvrzení klientem".
    const items = (await db.query<{ body: string; status: string; proposed_by: string }>('SELECT body, status, proposed_by FROM portal.work_items')).rows
    expect(items).toEqual([{ body: 'Pošlu návrh do středy.', status: 'pending', proposed_by: 'admin' }])
  })

  it('e-mail se nepovedl, chat ano: shrnutí je odeslané a ukáže, že e-mail nedošel', async () => {
    const { id } = await createSummary({ projectId: PA, source: 'manual', meetingAt: null, content: content({ itemPicks: [] }) })
    await scheduleSend(id)
    await dueNow(id)
    const failing = vi.fn(async () => ({ ok: false as const, error: 'boom' }))
    expect(await deliverSummary(id, { send: failing })).toBe('sent')
    const s = await loadSummary(id)
    expect(s?.hasMessage).toBe(true)
    expect(s?.emailsSent).toBe(0)
    expect(s?.itemCount).toBe(0)
  })

  it('cron dožene shrnutí, které mělo odejít před víc než 20 s', async () => {
    const { id } = await createSummary({ projectId: PA, source: 'manual', meetingAt: null, content: content() })
    await scheduleSend(id)
    await dueNow(id)
    expect(await flushDueSummaries({ send: okSend })).toBe(0) // je to čerstvé, počká na after()
    await db.query("UPDATE meeting_summaries SET send_at = now() - interval '1 minute' WHERE id = $1", [id])
    expect(await flushDueSummaries({ send: okSend })).toBe(1)
    expect((await loadSummary(id))?.status).toBe('sent')
  })

  it('klient přečte jen zprávu v chatu, ne tabulku shrnutí ani poznámky', async () => {
    const { id } = await createSummary({ projectId: PA, source: 'manual', meetingAt: null, content: content() })
    await scheduleSend(id)
    await dueNow(id)
    await deliverSummary(id, { send: okSend })

    await db.exec('BEGIN')
    await db.exec('SET LOCAL ROLE portal_app')
    await db.query("SELECT set_config('app.client_id', $1, true)", [A])
    const bodies = (await db.query<{ body: string }>('SELECT body FROM portal.messages')).rows
    expect(bodies.some((m) => m.body.includes('Rozpočet je do 30 tisíc.'))).toBe(true)
    expect(bodies.some((m) => m.body.includes('TAJNÁ'))).toBe(false)
    await db.exec('SAVEPOINT s')
    const err = await db.query('SELECT * FROM public.meeting_summaries').then(() => 'ok', (e: { code?: string }) => e.code)
    await db.exec('ROLLBACK')
    expect(err).toBe('42501')
  })

  it('retence smaže shrnutí starší než 3 roky', async () => {
    const { id } = await createSummary({ projectId: PA, source: 'manual', meetingAt: null, content: content() })
    await db.query("UPDATE meeting_summaries SET created_at = now() - interval '4 years' WHERE id = $1", [id])
    expect(await purgeSummaries()).toBe(1)
    expect(await loadSummary(id)).toBeNull()
  })

  it('co čeká na Kryštofa: schůzka bez shrnutí, pak koncept', async () => {
    await meeting()
    expect((await loadSummaryTodos()).map((t) => t.kind)).toEqual(['meeting'])
    await createSummary({ projectId: PA, source: 'voice', voiceMeetingId: M1, meetingAt: null, content: content() })
    expect((await loadSummaryTodos()).map((t) => t.kind)).toEqual(['draft'])
  })

  it('schůzka, jejíž shrnutí už odešlo e-mailem, na klienta nečeká', async () => {
    await meeting()
    await db.query(`UPDATE voice_meetings SET summary = $2::jsonb WHERE id = $1`, [
      M1,
      JSON.stringify({ ...VOICE_SUMMARY, shares: [{ at: new Date().toISOString(), to: 'jana@example.cz', pdf: true }] }),
    ])
    expect(await loadSummaryTodos()).toEqual([])
  })
})

describe('KP21 — akce', () => {
  it('jedno shrnutí schůzky (R-170): úprava zůstane u schůzky i se záznamy o odeslání', async () => {
    await meeting()
    await db.query(`UPDATE voice_meetings SET summary = $2::jsonb WHERE id = $1`, [
      M1,
      JSON.stringify({ ...VOICE_SUMMARY, shares: [{ at: '2026-11-30T10:00:00.000Z', to: 'jana@example.cz', pdf: true }] }),
    ])
    const res = await saveMeetingSummary({ meetingId: M1, fields: { ...FIELDS, intro: 'Upravený úvod.' } })
    expect(res).toEqual({ success: true })
    const stored = (await db.query<{ summary: Record<string, unknown> }>('SELECT summary FROM voice_meetings WHERE id = $1', [M1])).rows[0].summary
    expect(stored.summary).toBe('Upravený úvod.')
    expect(stored.edited).toBe(true)
    expect(stored.title).toBe('Schůzka o e-shopu')
    expect(stored.shares).toHaveLength(1)
    expect(await saveMeetingSummary({ meetingId: M1, fields: { ...FIELDS, subject: '' } })).toMatchObject({ success: false })
  })

  it('do prostoru ze schůzky: jen zakázka kontaktu, stejný text, jedno shrnutí, Zpět', async () => {
    await meeting()
    await db.query(`UPDATE voice_meetings SET summary = $2::jsonb WHERE id = $1`, [M1, JSON.stringify(VOICE_SUMMARY)])
    const send = (over: Partial<typeof FIELDS> = {}, projectId = PA) =>
      sendMeetingToPortal({ meetingId: M1, projectId, fields: { ...FIELDS, ...over }, itemPicks: [0] })

    expect(await send({}, PX)).toMatchObject({ success: false })
    expect(await send({ intro: '', agreements: [], mySteps: [], clientSteps: [], openQuestions: [] })).toMatchObject({ success: false })
    expect((await db.query('SELECT 1 FROM meeting_summaries')).rows).toHaveLength(0)

    const first = await send({ intro: 'Probírali jsme e-shop, upraveno.' })
    expect(first.success).toBe(true)
    if (!first.success) return
    const s = await loadSummary(first.summaryId)
    expect(s?.status).toBe('sending')
    expect(s?.content.intro).toBe('Probírali jsme e-shop, upraveno.')
    expect(s?.content.itemPicks).toEqual([0])
    expect(s?.content.internalNotes).toEqual(['Klient je opatrný na cenu.'])
    // Text v prostoru je tentýž jako u schůzky.
    const stored = (await db.query<{ summary: Record<string, unknown> }>('SELECT summary FROM voice_meetings WHERE id = $1', [M1])).rows[0].summary
    expect(stored.summary).toBe('Probírali jsme e-shop, upraveno.')

    expect(await send()).toMatchObject({ success: false }) // právě se odesílá
    expect(await undoSendSummary(first.summaryId)).toEqual({ success: true })
    const again = await send({ intro: 'Třetí verze.' })
    expect(again.success && again.summaryId === first.summaryId).toBe(true)
    expect((await db.query('SELECT 1 FROM meeting_summaries')).rows).toHaveLength(1)
  })

  it('ručně: zakázka mimo prostor ne; poslat s prázdným textem ne; poslat a vzít zpět ano', async () => {
    expect(await createManualSummary({ projectId: PX })).toMatchObject({ success: false })
    const made = await createManualSummary({ projectId: PA })
    expect(made.success).toBe(true)
    if (!made.success) return

    const empty = await sendSummary({ id: made.id, content: { ...normalizeContent({ subject: 'Shrnutí' }), itemPicks: [] } })
    expect(empty).toMatchObject({ success: false })

    const sent = await sendSummary({ id: made.id, content: content() })
    expect(sent.success).toBe(true)
    expect(afterFns).toHaveLength(1) // odeslání čeká v after()
    expect((await loadSummary(made.id))?.status).toBe('sending')
    expect(await saveSummary({ id: made.id, content: content() })).toMatchObject({ success: false })

    expect(await undoSendSummary(made.id)).toEqual({ success: true })
    expect((await loadSummary(made.id))?.status).toBe('draft')
    expect(await deleteSummaryDraft(made.id)).toEqual({ success: true })
    expect(await loadSummary(made.id)).toBeNull()
  })
})
