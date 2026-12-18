import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPortalDriverForTests, type PortalDriver, type PortalRow } from '@/lib/portal/db'

let db: PGlite

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))

import {
  availability,
  clientContactInputSchema,
  contactFromStored,
  formatHours,
  initials,
  pragueWeekTime,
  type ClientContact,
} from '@/lib/client-contact/schema'
import { loadClientContact, saveClientContact } from '@/lib/admin/client-contact'
import { loadStudio } from '@/lib/portal/studio'
import { buildDeadlines, handoverCountdown, newsFeed, statusLine } from '@/lib/portal/dashboard'
import type { OverviewProject, WaitingItem } from '@/lib/portal/overview'
import type { PortalPhase } from '@/lib/portal/phases'
import type { PortalInvoice } from '@/lib/portal/money'

// KP18 (R-162): kontakt na Kryštofa v klientském prostoru a nový Přehled.
// Čisté funkce bez databáze, migrace 149 dvakrát po sobě nad PGlite, klient
// čte jako role portal_app.

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

/* ─── Kontakt: formulář a uložený tvar ────────────────────────────────────── */

describe('kontakt pro klienty — formulář', () => {
  const ok = (input: unknown) => {
    const r = clientContactInputSchema.safeParse(input)
    if (!r.success) throw new Error(r.error.issues[0]?.message)
    return r.data
  }
  const err = (input: unknown) => {
    const r = clientContactInputSchema.safeParse(input)
    return r.success ? null : { path: r.error.issues[0]?.path[0], message: r.error.issues[0]?.message }
  }

  it('převede telefon na +420, e-mail na malá písmena a seřadí dny', () => {
    const c = ok({
      name: ' Kryštof Sobotka ',
      phone: '777 123 456',
      email: 'Krystof@Example.CZ',
      whatsapp: true,
      hours: [{ day: 3, from: '9:00', to: '17:00' }, { day: 1, from: '09:00', to: '17:00' }],
    })
    expect(c).toEqual({
      name: 'Kryštof Sobotka',
      phone: '+420777123456',
      email: 'krystof@example.cz',
      whatsapp: true,
      hours: [{ day: 1, from: '09:00', to: '17:00' }, { day: 3, from: '09:00', to: '17:00' }],
    })
  })

  it('prázdný formulář je prázdný kontakt', () => {
    expect(ok({})).toEqual({ name: null, phone: null, email: null, whatsapp: false, hours: [] })
  })

  it('odmítne nesmyslný telefon, e-mail s parametrem, WhatsApp bez telefonu a obrácené hodiny', () => {
    expect(err({ phone: '12' })?.path).toBe('phone')
    expect(err({ email: 'a@b.cz?bcc=x@y.cz' })?.path).toBe('email')
    expect(err({ whatsapp: true })?.path).toBe('whatsapp')
    expect(err({ hours: [{ day: 1, from: '17:00', to: '09:00' }] })?.path).toBe('hours')
    expect(err({ hours: [{ day: 1, from: '09:00', to: '12:00' }, { day: 1, from: '13:00', to: '17:00' }] })?.path).toBe('hours')
    expect(err({ hours: [{ day: 8, from: '09:00', to: '12:00' }] })?.path).toBe('hours')
    expect(err({ name: 'x'.repeat(81) })?.path).toBe('name')
  })

  it('uložený záznam s cizími hodnotami se přečte bezpečně', () => {
    expect(contactFromStored(null)).toBeNull()
    expect(contactFromStored('text')).toBeNull()
    expect(contactFromStored({ name: '', phone: '', email: '' })).toBeNull()
    expect(contactFromStored({ name: 'K', phone: 'nesmysl', email: 'javascript:alert(1)', whatsapp: true, hours: 'x' })).toEqual({
      name: 'K',
      phone: null,
      email: null,
      whatsapp: false,
      hours: [],
    })
  })
})

describe('dostupnost a popis hodin', () => {
  const hours = [1, 2, 3, 4, 5].map((day) => ({ day, from: '09:00', to: '17:00' }))

  it('pozná, kdy je k zastižení, a bez hodin nic netvrdí', () => {
    expect(availability(hours, { day: 2, minutes: 9 * 60 })).toBe('available')
    expect(availability(hours, { day: 2, minutes: 17 * 60 })).toBe('away')
    expect(availability(hours, { day: 2, minutes: 8 * 60 + 59 })).toBe('away')
    expect(availability(hours, { day: 6, minutes: 10 * 60 })).toBe('away')
    expect(availability([], { day: 2, minutes: 10 * 60 })).toBe('unknown')
  })

  it('počítá v pražském čase, i přes změnu času', () => {
    // 2026-11-30 je pondělí; 8:30 UTC = 9:30 v Praze (zimní čas).
    expect(pragueWeekTime(new Date('2026-11-30T08:30:00Z'))).toEqual({ day: 1, minutes: 9 * 60 + 30 })
    // 2026-07-05 je neděle; 22:15 UTC = 0:15 v pondělí (letní čas).
    expect(pragueWeekTime(new Date('2026-07-05T22:15:00Z'))).toEqual({ day: 1, minutes: 15 })
  })

  it('spojí po sobě jdoucí dny se stejnými hodinami', () => {
    expect(formatHours(hours)).toBe('Po–Pá 9:00–17:00')
    expect(formatHours([...hours, { day: 6, from: '09:00', to: '12:00' }])).toBe('Po–Pá 9:00–17:00, So 9:00–12:00')
    expect(formatHours([{ day: 1, from: '08:00', to: '12:00' }, { day: 2, from: '08:00', to: '12:00' }, { day: 4, from: '08:00', to: '12:00' }])).toBe(
      'Po, Út 8:00–12:00, Čt 8:00–12:00',
    )
    expect(formatHours([])).toBeNull()
  })

  it('iniciály', () => {
    expect(initials('Kryštof Sobotka')).toBe('KS')
    expect(initials('Kryštof')).toBe('K')
    expect(initials(null)).toBe('?')
  })
})

/* ─── Přehled: termíny, stavový řádek, odpočet, novinky ──────────────────── */

const TODAY = '2026-12-01'

function phase(id: string, name: string, status: PortalPhase['status'], dueDate: string | null, tasks: PortalPhase['tasks'] = [], doneAt: string | null = null): PortalPhase {
  return { id, name, description: null, dueDate, status, doneAt, tasks }
}

function invoice(id: string, state: PortalInvoice['state'], dueOn: string | null): PortalInvoice {
  return { id, number: `2026${id}`, title: 'Faktura', kind: 'issued', issuedOn: '2026-11-20', dueOn, paidOn: null, amount: 10000, currency: 'CZK', state, hasPdf: true, payment: null }
}

function project(id: string, over: Partial<OverviewProject> & { status?: string; deadline?: string | null; name?: string } = {}): OverviewProject {
  const phases = over.phases ?? []
  return {
    project: {
      id,
      name: over.name ?? `Zakázka ${id}`,
      description: null,
      status: (over.status ?? 'in_progress') as OverviewProject['project']['status'],
      statusLabel: 'V řešení',
      progress: 0,
      deadline: over.deadline ?? null,
      projectUrl: null,
      lastActivity: null,
    },
    phases,
    current: phases.find((p) => p.status === 'running') ?? phases.find((p) => p.status === 'waiting') ?? null,
    money: null,
    invoices: over.invoices ?? [],
    consultations: over.consultations ?? [],
    unread: 0,
    survey: null,
    webLeads: null,
  }
}

describe('termíny', () => {
  it('skládá etapy, úkoly klienta, předání, faktury a konzultace a řadí podle data', () => {
    const p = project('a', {
      deadline: '2026-12-19T23:00:00.000Z', // 20. 12. v Praze
      phases: [
        phase('1', 'Návrh', 'done', '2026-11-20'),
        phase('2', 'Vývoj', 'running', '2026-12-03', [{ id: 't1', body: 'Dodat fotky', doneAt: null }, { id: 't2', body: 'Hotový úkol', doneAt: '2026-11-25T10:00:00Z' }]),
        phase('3', 'Spuštění', 'waiting', null),
      ],
      invoices: [invoice('001', 'overdue', '2026-11-28'), invoice('002', 'paid', '2026-11-29'), invoice('003', 'open', '2026-12-10')],
      consultations: [{ id: 'c1', startsAt: '2026-12-02T13:30:00Z', endsAt: '2026-12-02T14:00:00Z', topic: 'Texty', channel: 'meet', meetUrl: null, meetPending: false }],
    })
    const d = buildDeadlines([p], TODAY)
    expect(d.map((x) => [x.kind, x.day, x.who, x.state])).toEqual([
      ['invoice', '2026-11-28', 'vy', 'overdue'],
      ['consultation', '2026-12-02', 'spolu', 'soon'],
      ['phase', '2026-12-03', 'my', 'soon'],
      ['task', '2026-12-03', 'vy', 'soon'],
      ['invoice', '2026-12-10', 'vy', 'planned'],
      ['handover', '2026-12-20', 'my', 'planned'],
    ])
    expect(d.find((x) => x.kind === 'task')?.title).toBe('Dodat fotky')
    expect(d.find((x) => x.kind === 'consultation')?.title).toBe('Konzultace: Texty')
  })

  it('u hotové zakázky zůstane jen nezaplacená faktura', () => {
    const p = project('b', { status: 'done', deadline: '2026-12-10T00:00:00Z', phases: [phase('1', 'Vývoj', 'running', '2026-12-05')], invoices: [invoice('004', 'open', '2026-12-15')] })
    expect(buildDeadlines([p], TODAY).map((x) => x.kind)).toEqual(['invoice'])
  })
})

describe('stavový řádek', () => {
  it('nejdřív to, co čeká na klienta', () => {
    const p = project('a', { phases: [phase('2', 'Vývoj', 'running', '2026-12-12')] })
    const waiting: WaitingItem[] = [{ kind: 'approval', projectId: 'a', projectName: 'Zakázka a', messageId: 'm', body: 'Návrh' }, { kind: 'survey', projectId: 'a', projectName: 'Zakázka a' }]
    const s = statusLine([p], buildDeadlines([p], TODAY), waiting, TODAY)
    expect(s).toEqual({ tone: 'signal', title: 'Čeká na vás 2 věci.', detail: 'Nejdřív: schválit návrh.' })
  })

  it('přizná náš zpožděný termín', () => {
    const p = project('a', { phases: [phase('2', 'Vývoj', 'running', '2026-11-28')] })
    const s = statusLine([p], buildDeadlines([p], TODAY), [], TODAY)
    expect(s.tone).toBe('late')
    expect(s.title).toBe('Etapa Vývoj je po plánovaném termínu.')
    expect(s.detail).toContain('sobota 28. 11.')
  })

  it('jinak řekne, co běží a kdy je další termín', () => {
    const p = project('a', { phases: [phase('1', 'Návrh', 'done', null), phase('2', 'vývoj webu', 'running', '2026-12-12')] })
    expect(statusLine([p], buildDeadlines([p], TODAY), [], TODAY)).toEqual({
      tone: 'info',
      title: 'Vývoj webu běží podle plánu.',
      detail: 'Další termín sobota 12. 12.: vývoj webu.',
    })
    const bare = project('b', { status: 'new' })
    expect(statusLine([bare], [], [], TODAY)).toEqual({ tone: 'info', title: 'Zakázku máme a brzy začneme.', detail: 'Termíny doplním po první konzultaci.' })
  })

  it('víc zakázek a všechno hotové', () => {
    const a = project('a', { phases: [phase('1', 'Vývoj', 'running', '2026-12-05')] })
    const b = project('b', { name: 'E-shop' })
    expect(statusLine([a, b], buildDeadlines([a, b], TODAY), [], TODAY).title).toBe('Pracujeme na 2 zakázkách podle plánu.')
    expect(statusLine([a, b], buildDeadlines([a, b], TODAY), [], TODAY).detail).toBe('Další termín sobota 5. 12.: Vývoj (Zakázka a).')
    expect(statusLine([project('c', { status: 'paid' })], [], [], TODAY).tone).toBe('success')
  })
})

describe('odpočet a novinky', () => {
  it('nejbližší předání v budoucnu', () => {
    const near = project('a', { deadline: '2026-12-04T23:00:00Z' }) // 5. 12.
    const far = project('b', { deadline: '2027-01-10T00:00:00Z' })
    const past = project('c', { deadline: '2026-11-20T00:00:00Z' })
    expect(handoverCountdown([far, near, past], TODAY)?.text).toBe('Do předání zbývají 4 dny')
    expect(handoverCountdown([project('d', { deadline: '2026-11-30T23:00:00Z' })], TODAY)?.text).toBe('Předání je dnes')
    expect(handoverCountdown([project('e', { deadline: '2026-12-01T23:00:00Z' })], TODAY)?.text).toBe('Předání je zítra')
    expect(handoverCountdown([project('f', { deadline: '2026-12-10T23:00:00Z' })], TODAY)?.text).toBe('Do předání zbývá 10 dní')
    expect(handoverCountdown([project('g', { status: 'done', deadline: '2026-12-10T00:00:00Z' })], TODAY)).toBeNull()
  })

  it('zprávy o práci a hotové etapy, nejnovější první, jen vlastní zakázky', () => {
    const p = project('a', { phases: [phase('1', 'Návrh', 'done', null, [], '2026-11-27T10:00:00.000Z')] })
    const feed = newsFeed([p], [
      { id: '1', projectId: 'a', title: 'Nový úvod', publishedAt: '2026-11-29T10:00:00.000Z' },
      { id: '2', projectId: 'cizí', title: 'Cizí zakázka', publishedAt: '2026-11-30T10:00:00.000Z' },
    ])
    expect(feed.map((f) => f.title)).toEqual(['Nový úvod', 'Hotová etapa: Návrh'])
  })

  it('novinky ZakazIQ v prostoru se zařadí podle data a nemají zakázku (R-195)', () => {
    const p = project('a', { phases: [phase('1', 'Návrh', 'done', null, [], '2026-11-27T10:00:00.000Z')] })
    const feed = newsFeed([p], [{ id: '1', projectId: 'a', title: 'Nový úvod', publishedAt: '2026-11-29T10:00:00.000Z' }], [
      { id: 'n1', title: 'Komentář přímo do obrázku', body: 'Klikněte do návrhu.', publishedAt: '2026-11-28T10:00:00.000Z' },
    ])
    expect(feed.map((f) => [f.title, f.projectName])).toEqual([
      ['Nový úvod', 'Zakázka a'],
      ['Komentář přímo do obrázku', null],
      ['Hotová etapa: Návrh', 'Zakázka a'],
    ])
    expect(feed[1].body).toBe('Klikněte do návrhu.')
  })
})

/* ─── Migrace 149 a čtení jako portal_app ─────────────────────────────────── */

const A = 'aaaaaaaa-0000-4000-8000-000000000001'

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

async function asApp<T = Record<string, unknown>>(clientId: string | null, sqlText: string) {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE portal_app')
    if (clientId) await db.query("SELECT set_config('app.client_id', $1, true)", [clientId])
    const res = await db.query<T>(sqlText)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

const CONTACT: ClientContact = {
  name: 'Kryštof Sobotka',
  phone: '+420777123456',
  email: 'krystof@example.cz',
  whatsapp: true,
  hours: [{ day: 1, from: '09:00', to: '17:00' }],
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text,
      description text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO admin_settings (id) VALUES (true);
  `)
  await db.exec(read('migrations', '092_client_requests.sql'))
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  for (let i = 0; i < 2; i++) await db.exec(read('migrations', '149_portal_kontakt.sql'))
  await db.exec('CREATE ROLE portal_app NOLOGIN')
  // Z grantů jen to, co tahle sada potřebuje (zbytek chce migrace 096–146).
  await db.exec('GRANT USAGE ON SCHEMA portal TO portal_app')
  await db.exec('GRANT EXECUTE ON FUNCTION portal.current_client() TO portal_app')
  expect(read('scripts', 'portal-grants.sql')).toContain('GRANT SELECT ON portal.studio TO portal_app;')
  await db.exec('GRANT SELECT ON portal.studio TO portal_app')
  setPortalDriverForTests(portalDriver)
}, 60_000)

afterAll(async () => {
  setPortalDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('UPDATE admin_settings SET client_contact = NULL')
})

describe('migrace 149', () => {
  it('uložení v Profilu se propíše do portal.studio a zpět se přečte stejně', async () => {
    expect(await saveClientContact(CONTACT)).toEqual({ ok: true })
    expect(await loadClientContact()).toEqual(CONTACT)
    const rows = await db.query('SELECT name, phone, email, whatsapp, hours FROM portal.studio')
    expect(rows.rows).toEqual([{ name: CONTACT.name, phone: CONTACT.phone, email: CONTACT.email, whatsapp: true, hours: CONTACT.hours }])
  })

  it('prázdný kontakt z prostoru zmizí', async () => {
    await saveClientContact(CONTACT)
    await saveClientContact({ name: null, phone: null, email: null, whatsapp: false, hours: [] })
    expect((await db.query('SELECT count(*)::int AS n FROM portal.studio')).rows).toEqual([{ n: 0 }])
    expect(await loadClientContact()).toBeNull()
  })

  it('poškozený záznam zápis nezhodí, texty se zkrátí', async () => {
    await db.query(`UPDATE admin_settings SET client_contact = $1::jsonb`, [JSON.stringify({ name: 'x'.repeat(200), whatsapp: 'ano', hours: 'nic' })])
    const rows = await db.query<{ len: number; whatsapp: boolean; hours: unknown }>('SELECT char_length(name) AS len, whatsapp, hours FROM portal.studio')
    expect(rows.rows).toEqual([{ len: 80, whatsapp: false, hours: [] }])
  })

  it('druhý běh migrace kontakt nezmění', async () => {
    await saveClientContact(CONTACT)
    await db.exec(read('migrations', '149_portal_kontakt.sql'))
    expect((await db.query('SELECT name FROM portal.studio')).rows).toEqual([{ name: CONTACT.name }])
  })

  it('portal_app čte kontakt jen s nastaveným klientem a nic nezapíše', async () => {
    await saveClientContact(CONTACT)
    expect(await asApp(A, 'SELECT name FROM portal.studio')).toEqual([{ name: CONTACT.name }])
    expect(await asApp(null, 'SELECT name FROM portal.studio')).toEqual([])
    expect(await code(asApp(A, "UPDATE portal.studio SET phone = '+420111222333'"))).toBe('42501')
    expect(await code(asApp(A, 'DELETE FROM portal.studio'))).toBe('42501')
    expect(await code(asApp(A, 'SELECT * FROM admin_settings'))).toBe('42501')
    expect(await code(asApp(A, 'SELECT portal.sync_studio()'))).toBe('42501')
  })

  it('klientský prostor přečte kontakt přes portal_app', async () => {
    await saveClientContact(CONTACT)
    expect(await loadStudio(A)).toEqual(CONTACT)
  })
})
