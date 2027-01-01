import { describe, it, expect, beforeEach } from 'vitest'
import { setAdminDbForTests } from '@/lib/admin/db'
import { fakeAdminDriver } from './helpers/admin-driver'
import { loadTodayData, loadMonthMoney, loadTodayScreen } from '@/lib/admin-today-queries'
import { loadAdminCounts } from '@/lib/admin-counts'
import { loadVoiceHistory, loadVoiceOverview } from '@/lib/admin/voice/queries'
import { loadColdOverview } from '@/lib/admin/cold/overview'
import { loadBriefing } from '@/lib/admin/briefing/load'

// Měření rychlosti adminu (AD00, snížené v AD06): kolik požadavků do databáze
// stojí načtení obrazovky a kolik z nich jde za sebou. Čítač je záměrně jen
// tady, v aplikačním kódu nezůstává. Počty jsou stropy — když zase narostou,
// test padne.
//
// Kolo = jeden požadavek do databáze. Dávka (`adminDb.batch`) je jeden
// požadavek, i když je v ní osm dotazů — po síti je to jedno volání a o to tu
// jde. Vlna = kola, která odstartovala společně; další vlna znamená čekání na
// odpověď té předchozí.

const probe = fakeAdminDriver((text) => {
  // Dotazy na odznaky v menu čekají jeden řádek s čísly, výpisy snesou prázdno.
  if (/AS leads/i.test(text)) return [{ leads: 0, notifications: 0 }]
  if (/^SELECT count\(\*\)::int AS count FROM/i.test(text)) return [{ count: 0 }]
  return []
})
setAdminDbForTests(probe.driver)

describe('kola do databáze — admin po AD06', () => {
  beforeEach(() => probe.reset())

  it('Dnes (/dashboard) stojí jeden požadavek — devět dotazů v jedné dávce (7 + schůzky s hosty, SC05, R-188)', async () => {
    await loadTodayData()
    expect(probe.rounds()).toBe(1)
    expect(probe.waves()).toBe(1)
    expect(probe.queries()).toHaveLength(9)
  })

  it('peníze za měsíc (pravý sloupec Dnes) stojí jeden požadavek', async () => {
    await loadMonthMoney('2026-11-11')
    expect(probe.rounds()).toBe(1)
    expect(probe.queries()).toHaveLength(2)
  })

  it('Dnes i s penězi a diktováním je jeden požadavek — jedna dávka pro celou obrazovku', async () => {
    await loadTodayScreen('2026-11-11')
    expect(probe.rounds()).toBe(1)
    expect(probe.waves()).toBe(1)
    // 6 věcí k vyřízení + 2 schůzky (SC05) + 2 peníze + 1 karta Diktování (ZakazIQ Voice, VO10).
    expect(probe.queries()).toHaveLength(12)
  })

  it('ranní přehled (e-mail v 7:00 i blok na Dnes, R-190) stojí jeden požadavek', async () => {
    await loadBriefing(new Date('2026-12-09T06:05:00Z'))
    expect(probe.rounds()).toBe(1)
    expect(probe.waves()).toBe(1)
    // 7 věcí k vyřízení + 2 schůzky s hosty + 1 cold „Zavolat znovu" + 5 výkon + 1 ruční úpravy + 1 povinnosti ze smluv (R-205).
    expect(probe.queries()).toHaveLength(17)
  })

  it('ZakazIQ Voice (/dashboard/voice) stojí jeden požadavek na záložku', async () => {
    await loadVoiceOverview('2026-11-11')
    expect(probe.rounds()).toBe(1)
    expect(probe.waves()).toBe(1)
    probe.reset()
    await loadVoiceHistory({ query: 'novák', status: 'ok' })
    expect(probe.rounds()).toBe(1)
  })

  it('cold calling › Přehled stojí jeden požadavek pro každé období (CC04)', async () => {
    await loadColdOverview('30', { caller: null, list: null }, new Date('2026-12-04T09:00:00Z'))
    expect(probe.rounds()).toBe(1)
    expect(probe.waves()).toBe(1)
    // hovory + firmy + všichni volající + 4 volby filtrů + stejné obory (CC05)
    // + hovory a schůzky AI asistenta (srovnání, CC05)
    // + výkon (R-184, CC07): hovory po dnech a hodinách, schůzky po dnech a hodinách, cíle volajících
    // + ruční úpravy (migrace 173)
    expect(probe.queries()).toHaveLength(16)
  })

  it('cold calling › Přehled za „Vše" přidá do téhož kola souhrn smazaných firem (CC06)', async () => {
    await loadColdOverview('vse', { caller: null, list: null }, new Date('2026-12-04T09:00:00Z'))
    expect(probe.rounds()).toBe(1)
    expect(probe.waves()).toBe(1)
    // 16 jako u 30 dní + souhrn `cold_stats_monthly` (migrace 167)
    expect(probe.queries()).toHaveLength(17)
  })

  it('odznaky v menu (kostra administrace) stojí jeden požadavek', async () => {
    await loadAdminCounts()
    expect(probe.rounds()).toBe(1)
    expect(probe.waves()).toBe(1)
    // Čtvrtý dotaz jsou nepřečtené zprávy od klientů (KP15). Je zvlášť, aby
    // databáze bez schématu portal neshodila ostatní počty (batchTolerant).
    // Pátý je Zavolat znovu z cold callingu (R-179, migrace 165), ze stejného důvodu.
    // Šestý jsou otevřená upozornění Reklam (R-206, migrace 188), ze stejného důvodu.
    // Sedmý jsou Warm Calls na dnešek (R-219, migrace 213), ze stejného důvodu.
    expect(probe.queries()).toHaveLength(7)
  })

  it('kostra + Dnes dohromady: dvě kola ve dvou vlnách', async () => {
    // Takhle to běží ve stránce: layout si řekne o odznaky, stránka o obsah.
    // Dvě vlny proto, že menu se kreslí dřív než obsah — ale každá je jedna
    // dávka, ne tři a osm dotazů jako před AD06.
    await loadAdminCounts()
    await loadTodayScreen('2026-11-11')
    expect(probe.rounds()).toBe(2)
    expect(probe.waves()).toBe(2)
  })
})

describe('detail zakázky — Přehled (Z4, G2)', () => {
  beforeEach(() => probe.reset())

  it('záložka Přehled je jeden požadavek se všemi kartami', async () => {
    const { loadProjectOverview } = await import('@/lib/admin/project-overview')
    // Příznaky migrací 111 a 112 se zjistí jednou za běh procesu — tady předem.
    await loadProjectOverview({ id: '00000000-0000-4000-8000-000000000001', project_type: 'client' }, null)
    probe.reset()
    await loadProjectOverview(
      { id: '00000000-0000-4000-8000-000000000001', project_type: 'client' },
      '00000000-0000-4000-8000-000000000002',
    )
    expect(probe.rounds()).toBe(1)
    expect(probe.waves()).toBe(1)
    // prostor 3 + etapy 2 + služby 2 + web 3 + obrázky 3 + dokumenty 2 + špendlíky 1
    // + fakta 7 + paměť 2 + předávací dokument 2
    expect(probe.queries().length).toBeLessThanOrEqual(27)
  })
})
