import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { setAdminDbForTests } from '@/lib/admin/db'
import {
  addDiaryItems,
  deleteDiaryItem,
  loadDiaryDays,
  moveDiaryItems,
  reorderDiaryItems,
  restoreDiaryItem,
  restoreDiaryItemLink,
  restoreDiaryItemStatus,
  saveDiaryDay,
  setDiaryDayPlanned,
  setDiaryItemLink,
  setDiaryItemStatus,
  undoMoveDiaryItems,
  updateDiaryItem,
  MISSING_175,
} from '@/lib/admin/diary/store'
import { nameStems, stemName, stemsPattern } from '@/lib/admin/diary/link-match'
import {
  cleanDiaryText,
  defaultDiaryView,
  diaryCompletion,
  diaryTextKey,
  sortDiaryItems,
  splitDiaryLines,
} from '@/lib/admin/diary/model'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Efektivita — deník (R-189, migrace 175): úkoly, priority, přesun na zítřek
 * se Zpět, odkazy na kontakt a zakázku a den s hodnocením. Tentýž SQL jako
 * na Neonu, jen nad PGlite.
 */

const M175 = fs.readFileSync(path.join(process.cwd(), 'migrations/175_efektivita_denik.sql'), 'utf8')

const BASE = `
  CREATE TABLE contacts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name text NOT NULL,
    company text,
    merged_into uuid,
    last_seen_at timestamptz
  );
  CREATE TABLE projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    client_name text NOT NULL,
    status text NOT NULL DEFAULT 'new',
    created_at timestamptz DEFAULT now()
  );
  CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id));
`

const TODAY = '2026-12-09'
const TOMORROW = '2026-12-10'

describe('čisté funkce deníku', () => {
  it('kmeny jmen bez pádových koncovek, sloveso na začátku vynechá', () => {
    expect(stemName('Novákovi')).toBe('novák')
    expect(stemName('Kovarsonu')).toBe('kovarson')
    expect(nameStems('Zavolat Novákovi a poslat fakturu Kovarsonu')).toEqual(['novák', 'kovarson'])
    expect(nameStems('Novák — zavolat kvůli webu')).toEqual(['novák'])
    expect(nameStems('poslat fakturu do pátku')).toEqual([])
    expect(stemsPattern([])).toBeNull()
    expect(stemsPattern(['novák'])).toBe('(^|[\\s"„(/-])(novák)')
  })

  it('text úkolu: odrážka a zaškrtávátko pryč, víc řádků = víc úkolů', () => {
    expect(cleanDiaryText('  - [ ] Zavolat   Novákovi ')).toBe('Zavolat Novákovi')
    expect(cleanDiaryText('2) faktura')).toBe('faktura')
    expect(splitDiaryLines('• jedna\n\n☐ dvě\n  ')).toEqual(['jedna', 'dvě'])
    expect(diaryTextKey('Zavolat Novákovi!')).toBe(diaryTextKey('zavolat  novakovi'))
  })

  it('splnění: zahozené se nepočítá, přesunuté je nesplněné', () => {
    const c = diaryCompletion([
      { status: 'done', isPriority: true },
      { status: 'open', isPriority: true },
      { status: 'moved', isPriority: false },
      { status: 'dropped', isPriority: false },
    ])
    expect(c).toEqual({ planned: 3, done: 1, pct: 33, prioritiesPlanned: 2, prioritiesDone: 1 })
    expect(diaryCompletion([]).pct).toBeNull()
  })

  it('pohled podle času a pořadí s prioritami nahoře', () => {
    expect(defaultDiaryView(16 * 60 + 59)).toBe('dnes')
    expect(defaultDiaryView(17 * 60)).toBe('zitra')
    const sorted = sortDiaryItems([
      { id: 'b', isPriority: false, position: 0 },
      { id: 'a', isPriority: true, position: 5 },
    ])
    expect(sorted.map((i) => i.id)).toEqual(['a', 'b'])
  })
})

describe('deník nad databází', () => {
  let db: PGlite
  let novak: string
  let project: string

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(BASE)
    await db.exec(M175)
    await db.exec(M175) // idempotentní
    setAdminDbForTests(pgliteAdminDriver(db))
    novak = (
      await db.query<{ id: string }>(
        `INSERT INTO contacts (display_name, company, last_seen_at) VALUES ('Jan Novák', 'Novák s.r.o.', now()) RETURNING id`,
      )
    ).rows[0].id
    project = (await db.query<{ id: string }>(`INSERT INTO projects (client_name) VALUES ('Kovarson') RETURNING id`)).rows[0].id
    await db.query(`INSERT INTO projects (client_name, status) VALUES ('Starý klient', 'paid')`)
  })

  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })

  it('přidá úkoly, priority nad tři uloží jako obyčejné a navrhne odkazy', async () => {
    const res = await addDiaryItems(
      TODAY,
      [
        { text: 'Zavolat Novákovi', isPriority: true },
        { text: 'Poslat podklady Kovarsonu', isPriority: true },
        { text: 'Faktura za listopad', isPriority: true },
        { text: 'Úklid stolu', isPriority: true },
        { text: 'Napsat Starému klientovi' },
      ],
      'typed',
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.demoted).toBe(1)
    expect(res.items.filter((i) => i.isPriority)).toHaveLength(3)
    expect(res.items.map((i) => i.position)).toEqual([0, 1, 2, 3, 4])
    expect(res.items[0].link).toEqual({ kind: 'contact', id: novak, label: 'Jan Novák · Novák s.r.o.', state: 'suggested' })
    expect(res.items[1].link).toMatchObject({ kind: 'project', id: project, label: 'Zakázka Kovarson' })
    expect(res.items[4].link).toBeNull() // zaplacená zakázka se nenabízí
  })

  it('odškrtnutí zapíše čas, Zpět ho vrátí', async () => {
    const { items } = await loadDiaryDays([TODAY])
    const first = items[TODAY][0]
    const done = await setDiaryItemStatus(first.id, 'done')
    expect(done.ok && done.item.doneAt).toBeTruthy()
    if (!done.ok) return
    expect(done.before.status).toBe('open')
    expect(await restoreDiaryItemStatus(done.before)).toEqual({ ok: true })
    const again = await loadDiaryDays([TODAY])
    expect(again.items[TODAY][0]).toMatchObject({ status: 'open', doneAt: null })
  })

  it('úprava textu zruší nejistotu, priorita nad limit se odmítne', async () => {
    const { items } = await loadDiaryDays([TODAY])
    const plain = items[TODAY].find((i) => !i.isPriority)!
    const promote = await updateDiaryItem(plain.id, { isPriority: true })
    expect(promote).toMatchObject({ ok: false })
    const renamed = await updateDiaryItem(plain.id, { text: 'Uklidit stůl' })
    expect(renamed.ok && renamed.item.text).toBe('Uklidit stůl')
    expect(renamed.ok && renamed.before.text).toBe(plain.text)
  })

  it('přesun na zítřek: původní zůstane jako přesunutý, nový má počítadlo; Zpět vrátí obojí', async () => {
    const { items } = await loadDiaryDays([TODAY])
    await setDiaryItemStatus(items[TODAY][2].id, 'done')
    const open = items[TODAY].filter((i) => i.id !== items[TODAY][2].id).map((i) => i.id)
    const moved = await moveDiaryItems(open, TOMORROW)
    expect(moved.ok).toBe(true)
    if (!moved.ok) return
    expect(moved.moved).toHaveLength(4)
    expect(moved.moved.every((i) => i.movedCount === 1 && i.day === TOMORROW)).toBe(true)
    expect(moved.moved[0].link?.id).toBe(novak) // odkaz jde s úkolem
    const after = await loadDiaryDays([TODAY, TOMORROW])
    expect(after.items[TODAY].filter((i) => i.status === 'moved')).toHaveLength(4)
    expect(after.items[TOMORROW].filter((i) => i.isPriority)).toHaveLength(2)

    // Druhý přesun téhož už nic nenajde.
    expect(await moveDiaryItems(open, TOMORROW)).toMatchObject({ ok: false })

    expect(await undoMoveDiaryItems(moved.moved.map((i) => i.id), moved.originals)).toEqual({ ok: true })
    const undone = await loadDiaryDays([TODAY, TOMORROW])
    expect(undone.items[TOMORROW]).toHaveLength(0)
    expect(undone.items[TODAY].filter((i) => i.status === 'open')).toHaveLength(4)
  })

  it('smazání a Zpět vrátí úkol se stejným id; pořadí jde změnit', async () => {
    const { items } = await loadDiaryDays([TODAY])
    const victim = items[TODAY][1]
    const del = await deleteDiaryItem(victim.id)
    expect(del.ok).toBe(true)
    if (!del.ok) return
    expect(await restoreDiaryItem(del.item)).toEqual({ ok: true })
    const ids = (await loadDiaryDays([TODAY])).items[TODAY].map((i) => i.id)
    expect(ids).toContain(victim.id)
    await reorderDiaryItems(TODAY, [...ids].reverse())
    const reordered = (await loadDiaryDays([TODAY])).items[TODAY]
    expect(reordered.find((i) => i.id === ids[ids.length - 1])?.position).toBe(0)
  })

  it('odkaz jde potvrdit, odebrat a vrátit', async () => {
    const { items } = await loadDiaryDays([TODAY])
    const linked = items[TODAY].find((i) => i.link?.kind === 'contact')!
    expect(await setDiaryItemLink(linked.id, 'confirm')).toMatchObject({ ok: true })
    const removed = await setDiaryItemLink(linked.id, 'remove')
    expect(removed.ok && removed.before?.state).toBe('confirmed')
    if (!removed.ok) return
    await restoreDiaryItemLink(linked.id, removed.before)
    const back = (await loadDiaryDays([TODAY])).items[TODAY].find((i) => i.id === linked.id)
    expect(back?.link).toMatchObject({ id: novak, state: 'confirmed' })
  })

  it('den: uloží jen zadaná pole a pamatuje si, kdy byl naplánovaný', async () => {
    await saveDiaryDay(TODAY, { notes: 'Dobrý nápad na web', rating: 4 })
    const second = await saveDiaryDay(TODAY, { ratingGood: 'Dvě schůzky' })
    expect(second.ok && second.day).toMatchObject({ notes: 'Dobrý nápad na web', rating: 4, ratingGood: 'Dvě schůzky' })
    expect(second.ok && second.before.ratingGood).toBeNull()
    const planned = await setDiaryDayPlanned(TOMORROW, true, new Date('2026-12-09T19:30:00Z'))
    expect(planned).toEqual({ ok: true, plannedAt: '2026-12-09T19:30:00.000Z' })
    const { days } = await loadDiaryDays([TODAY, TOMORROW])
    expect(days[TOMORROW].plannedAt).toBe('2026-12-09T19:30:00.000Z')
    expect(days[TODAY].rating).toBe(4)
  })
})

describe('bez migrace 175', () => {
  let db: PGlite
  beforeAll(async () => {
    db = new PGlite()
    await db.exec(BASE)
    setAdminDbForTests(pgliteAdminDriver(db))
  })
  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })

  it('čtení řekne „nedostupné", zápis českou hlášku', async () => {
    const data = await loadDiaryDays([TODAY])
    expect(data.available).toBe(false)
    expect(data.items[TODAY]).toEqual([])
    expect(await addDiaryItems(TODAY, [{ text: 'x' }], 'typed')).toEqual({ ok: false, error: MISSING_175 })
  })
})
