import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Fronta odložených zpráv kvůli „Zpět" (plán Z6, audit K1, migrace 158)
 * proti skutečnému Postgresu.
 *
 * Hlavní věc, kterou hlídá: záměr zapsaný akcí odejde, i když `after()`
 * nikdy neproběhne (funkce skončila dřív) — doručí ho spouštěč. „Zpět"
 * před odesláním zprávu zastaví a dva souběžné běhy ji nepošlou dvakrát.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

const sqlMock = vi.fn()
const sendBrandedMock = vi.fn(async (_mail: unknown) => true)
const createNotificationMock = vi.fn(async (_n: unknown) => {})
const afterCallbacks: (() => unknown)[] = []

vi.mock('@/lib/db', () => ({ sql: (...args: unknown[]) => sqlMock(...args) }))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, adminActorEmail: async () => 'admin@example.cz' }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
// `after()` se zaznamená, ale v testech fronty se **nespustí** — přesně to,
// co se stane, když funkce skončí dřív.
vi.mock('next/server', () => ({ after: (cb: () => unknown) => void afterCallbacks.push(cb) }))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: (m: unknown) => sendBrandedMock(m) }))
vi.mock('@/lib/notifications', () => ({ createNotification: (n: unknown) => createNotificationMock(n) }))
vi.mock('@/lib/invoices', () => ({ parseInvoiceForm: vi.fn(), insertInvoice: vi.fn() }))

import { setAdminDbForTests } from '@/lib/admin/db'
import {
  cancelDeferred,
  enqueueDeferred,
  processDeferred,
  processDueDeferred,
  purgeDoneDeferred,
  type DeferredHandlers,
  type DeferredJob,
} from '@/lib/admin/deferred'
import { processDueDeferredJobs } from '@/lib/admin/deferred-jobs'
import { setProjectStatus, undoProjectStatus } from '@/app/actions'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL, progress int NOT NULL DEFAULT 0,
  client_name text NOT NULL, client_email text, project_url text,
  public_token uuid NOT NULL DEFAULT gen_random_uuid()
);
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
`

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations', '158_fronta_odkladu.sql'), 'utf8')

const ID = '11111111-1111-4111-8111-111111111111'
const ID2 = '22222222-2222-4222-8222-222222222222'

const calls: DeferredJob[] = []
const notify = vi.fn(async () => {})
let behaviour: 'ok' | 'throw' | 'cancel' = 'ok'

/** Falešná obsluha: všechny druhy zapisují do `calls`. */
function fakeHandlers(): DeferredHandlers {
  const h = async (job: DeferredJob) => {
    calls.push(job)
    if (behaviour === 'throw') throw new Error('poskytovatel neodpovídá')
    return behaviour === 'cancel' ? ('cancelled' as const) : ('sent' as const)
  }
  return {
    project_email: h, survey_request: h, invoice_draft_done: h, detractor_alert: h,
    phase_email: h, portal_invite: h, google_event_delete: h, meeting_cancel_notice: h, meeting_invite: h, contract_send: h, site_report_send: h, team_invite: h, team_task_notice: h,
  }
}

async function rows() {
  return (
    await db.query<{ id: string; kind: string; status: string; attempts: number; payload: Record<string, unknown>; last_error: string | null }>(
      `SELECT id::text, kind, status, attempts, payload, last_error FROM admin_deferred ORDER BY created_at`,
    )
  ).rows
}

/** Záměr „po čase" — jako by uplynul odklad i 20 s, po kterých ho bere spouštěč. */
async function makeDue(id?: string) {
  await db.query(
    `UPDATE admin_deferred SET send_after = now() - interval '1 minute' WHERE status = 'pending' AND ($1::uuid IS NULL OR id = $1::uuid)`,
    [id ?? null],
  )
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION) // idempotence
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('DELETE FROM admin_deferred; DELETE FROM projects; DELETE FROM calendar_events;')
  calls.length = 0
  afterCallbacks.length = 0
  behaviour = 'ok'
  notify.mockClear()
  sendBrandedMock.mockClear()
  createNotificationMock.mockClear()
  sqlMock.mockReset()
})

describe('migrace 158', () => {
  it('projde dvakrát po sobě a založí tabulku s indexy', async () => {
    const idx = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'admin_deferred' ORDER BY indexname`,
    )
    expect(idx.rows.map((r) => r.indexname)).toEqual([
      'admin_deferred_done_idx',
      'admin_deferred_due_idx',
      'admin_deferred_pending_key',
      'admin_deferred_pkey',
    ])
  })

  it('odmítne neznámý druh i nesmyslný stav', async () => {
    await expect(
      db.query(`INSERT INTO admin_deferred (kind, ref_id, dedupe_key, send_after) VALUES ('spam', $1, 'x', now())`, [ID]),
    ).rejects.toThrow()
    await expect(
      db.query(
        `INSERT INTO admin_deferred (kind, ref_id, dedupe_key, send_after, status) VALUES ('phase_email', $1, 'x', now(), 'hotovo')`,
        [ID],
      ),
    ).rejects.toThrow()
  })
})

describe('fronta', () => {
  it('záměr bez `after()` odejde při běhu spouštěče, a jen jednou', async () => {
    await enqueueDeferred({ kind: 'survey_request', refId: ID, delayMs: 15_000 })
    // Dokud neuplyne odklad (a 20 s navíc), spouštěč ho nechá být.
    expect((await processDueDeferred({ handlers: fakeHandlers(), notify })).sent).toBe(0)
    await makeDue()
    expect((await processDueDeferred({ handlers: fakeHandlers(), notify })).sent).toBe(1)
    expect((await processDueDeferred({ handlers: fakeHandlers(), notify })).sent).toBe(0)
    expect(calls).toHaveLength(1)
    expect((await rows())[0]).toMatchObject({ status: 'sent', attempts: 1 })
  })

  it('`after()` po odkladu záměr doručí, před odkladem ne', async () => {
    const early = await enqueueDeferred({ kind: 'phase_email', refId: ID, delayMs: 60_000 })
    expect(await processDeferred(early!, { handlers: fakeHandlers(), notify })).toBe('skipped')
    const now = await enqueueDeferred({ kind: 'phase_email', refId: ID2, delayMs: 0 })
    expect(await processDeferred(now!, { handlers: fakeHandlers(), notify })).toBe('sent')
    expect(await processDeferred(now!, { handlers: fakeHandlers(), notify })).toBe('skipped')
    expect(calls.map((c) => c.refId)).toEqual([ID2])
  })

  it('„Zpět" před odesláním: nic neodejde', async () => {
    const id = await enqueueDeferred({ kind: 'project_email', refId: ID, delayMs: 15_000, payload: { mode: 'stage', status: 'done' } })
    expect(await cancelDeferred('project_email', ID)).toBe(1)
    await db.query(`UPDATE admin_deferred SET send_after = now() - interval '1 minute'`)
    expect(await processDeferred(id!, { handlers: fakeHandlers(), notify })).toBe('skipped')
    expect((await processDueDeferred({ handlers: fakeHandlers(), notify })).sent).toBe(0)
    expect(calls).toHaveLength(0)
    expect((await rows())[0].status).toBe('cancelled')
  })

  it('dva souběžné běhy (spouštěč a `after()`) pošlou zprávu jednou', async () => {
    const ids = await Promise.all([
      enqueueDeferred({ kind: 'survey_request', refId: ID, delayMs: 0 }),
      enqueueDeferred({ kind: 'detractor_alert', refId: ID2, delayMs: 0 }),
    ])
    await makeDue()
    const handlers = fakeHandlers()
    await Promise.all([
      processDueDeferred({ handlers, notify }),
      processDueDeferred({ handlers, notify }),
      processDeferred(ids[0]!, { handlers, notify }),
      processDeferred(ids[1]!, { handlers, notify }),
    ])
    expect(calls.map((c) => c.refId).sort()).toEqual([ID, ID2])
    expect((await rows()).every((r) => r.status === 'sent')).toBe(true)
  })

  it('druhý záměr se stejným klíčem jen posune čas a přepíše payload', async () => {
    const a = await enqueueDeferred({ kind: 'project_email', refId: ID, delayMs: 15_000, payload: { mode: 'stage', status: 'review' } })
    const b = await enqueueDeferred({ kind: 'project_email', refId: ID, delayMs: 15_000, payload: { mode: 'stage', status: 'done' } })
    expect(b).toBe(a)
    const all = await rows()
    expect(all).toHaveLength(1)
    expect(all[0].payload).toEqual({ mode: 'stage', status: 'done' })
  })

  it('přechodná chyba: tři pokusy, pak „neodešlo" a jedno upozornění', async () => {
    behaviour = 'throw'
    await enqueueDeferred({ kind: 'phase_email', refId: ID, delayMs: 0 })
    for (let i = 1; i <= 3; i++) {
      await makeDue()
      await processDueDeferred({ handlers: fakeHandlers(), notify })
      expect((await rows())[0].attempts).toBe(i)
    }
    const [row] = await rows()
    expect(row.status).toBe('failed')
    expect(row.last_error).toContain('poskytovatel neodpovídá')
    expect(notify).toHaveBeenCalledTimes(1)
    // Selhaný záměr už nikdo nezkouší.
    await makeDue()
    await processDueDeferred({ handlers: fakeHandlers(), notify })
    expect(calls).toHaveLength(3)
  })

  it('záměr, který zůstal rozeslaný napůl, se znovu neposílá', async () => {
    await enqueueDeferred({ kind: 'survey_request', refId: ID, delayMs: 0 })
    await db.query(`UPDATE admin_deferred SET status = 'sending', attempts = 1, updated_at = now() - interval '11 minutes'`)
    const res = await processDueDeferred({ handlers: fakeHandlers(), notify })
    expect(res.stuck).toBe(1)
    expect(calls).toHaveLength(0)
    expect((await rows())[0].status).toBe('failed')
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('pozvánku bez zašifrovaného odkazu nechá spouštěč dvě minuty `after()`', async () => {
    await enqueueDeferred({ kind: 'portal_invite', refId: ID, delayMs: 0 })
    await db.query(`UPDATE admin_deferred SET send_after = now() - interval '30 seconds'`)
    await processDueDeferred({ handlers: fakeHandlers(), notify })
    expect(calls).toHaveLength(0)
    await db.query(`UPDATE admin_deferred SET send_after = now() - interval '3 minutes'`)
    await processDueDeferred({ handlers: fakeHandlers(), notify })
    expect(calls).toHaveLength(1)
  })

  it('zašifrovaný odkaz po doručení z řádku zmizí', async () => {
    await enqueueDeferred({ kind: 'portal_invite', refId: ID, delayMs: 0, payload: { sealed: 'v1.x.y.z' } })
    await makeDue()
    await processDueDeferred({ handlers: fakeHandlers(), notify })
    expect((await rows())[0].payload).toEqual({})
  })

  it('úklid smaže jen hotové řádky starší 30 dní', async () => {
    await enqueueDeferred({ kind: 'survey_request', refId: ID, delayMs: 0 })
    await enqueueDeferred({ kind: 'survey_request', refId: ID2, delayMs: 0 })
    await db.query(`UPDATE admin_deferred SET status = 'sent', updated_at = now() - interval '31 days' WHERE ref_id = $1`, [ID])
    expect(await purgeDoneDeferred()).toBe(1)
    expect((await rows()).map((r) => r.status)).toEqual(['pending'])
  })

  it('bez migrace 158 vrátí `null` (akce pak pošle zprávu postaru)', async () => {
    const bare = new PGlite()
    setAdminDbForTests(pgliteAdminDriver(bare))
    try {
      expect(await enqueueDeferred({ kind: 'survey_request', refId: ID, delayMs: 0 })).toBeNull()
      expect(await cancelDeferred('survey_request', ID)).toBe(0)
      expect(await processDueDeferred({ handlers: fakeHandlers(), notify })).toMatchObject({ sent: 0 })
    } finally {
      setAdminDbForTests(pgliteAdminDriver(db))
      await bare.close()
    }
  }, 60_000) // nová PGlite startuje pod zátěží celé sady i přes 5 s
})

describe('změna stavu zakázky přes frontu', () => {
  const zakazka = {
    status: 'in_progress',
    client_name: 'Novák',
    client_email: 'novak@example.cz',
    progress: 40,
    project_url: null,
    public_token: 'tok',
  }

  async function insertProject(status: string) {
    await db.query(
      `INSERT INTO projects (id, status, progress, client_name, client_email) VALUES ($1, $2, 40, 'Novák', 'novak@example.cz')`,
      [ID, status],
    )
  }

  it('e-mail odejde spouštěčem, i když `after()` neproběhl', async () => {
    await insertProject('review')
    sqlMock.mockImplementationOnce(async () => [zakazka]).mockImplementation(async () => [])
    await setProjectStatus(ID, 'review')
    expect(afterCallbacks.length).toBeGreaterThan(0) // naplánované, ale nespuštěné
    expect(sendBrandedMock).not.toHaveBeenCalled()

    await makeDue()
    const res = await processDueDeferredJobs()
    expect(res.sent).toBe(1)
    expect(sendBrandedMock).toHaveBeenCalledTimes(1)
    expect(sendBrandedMock.mock.calls[0][0]).toMatchObject({
      to: 'novak@example.cz',
      fields: [{ label: 'Stav', value: 'Čeká na schválení' }, { label: 'Postup', value: '40%' }],
    })
  })

  it('po „Zpět" e-mail neodejde ani spouštěčem', async () => {
    await insertProject('in_progress')
    sqlMock.mockImplementationOnce(async () => [zakazka]).mockImplementation(async () => [])
    const { previousStatus } = await setProjectStatus(ID, 'review')
    await undoProjectStatus(ID, previousStatus)

    await db.query(`UPDATE admin_deferred SET send_after = now() - interval '1 minute'`)
    await processDueDeferredJobs()
    expect(sendBrandedMock).not.toHaveBeenCalled()
    expect((await rows()).map((r) => r.status)).toEqual(['cancelled'])
  })

  it('když „Zpět" zrušení nestihne, doručení si stav přečte znovu a mlčí', async () => {
    await insertProject('in_progress') // v databázi už je zase starý stav
    sqlMock.mockImplementationOnce(async () => [zakazka]).mockImplementation(async () => [])
    await setProjectStatus(ID, 'review')

    await makeDue()
    const res = await processDueDeferredJobs()
    expect(res.cancelled).toBe(1)
    expect(sendBrandedMock).not.toHaveBeenCalled()
  })
})
