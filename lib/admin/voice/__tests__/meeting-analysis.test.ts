import { describe, expect, it } from 'vitest'
import {
  analyzeMeeting,
  bucketSize,
  countFillers,
  countQuestions,
  formatDuration,
  meetingInsights,
  meetingMoments,
  timelineSegments,
  topWords,
} from '../meeting-analysis'
import type { MeetingTurnRow } from '../meeting-transcript'

// ZakazIQ Voice — rozbor schůzky (R-195): čísla z promluv obou stop.

const turn = (
  track: 'me' | 'other',
  idx: number,
  startMs: number,
  durationMs: number,
  text: string | null,
  extra: Partial<MeetingTurnRow> = {},
): MeetingTurnRow => ({ track, idx, startMs, durationMs, text, status: 'ok', ...extra })

describe('rozbor schůzky', () => {
  const turns = [
    turn('me', 0, 0, 10_000, 'Dobrý den, děkuju za čas. Jak vám teď chodí rezervace?'),
    turn('other', 0, 12_000, 20_000, 'Rezervace chodí telefonem a přes Instagram. Kolik by stál nový web?', { speechMs: 16_000 }),
    turn('me', 1, 34_000, 30_000, 'Web s rezervacemi vychází na 25 000 Kč. Prostě všechno vlastně uděláme za vás.'),
    turn('other', 1, 66_000, 4_000, 'A jak dlouho to trvá?'),
    turn('me', 2, 71_000, 9_000, 'Zhruba tři týdny.'),
    turn('me', 3, 90_000, 2_000, null, { status: 'error' }),
  ]

  it('spočítá čas řeči, slova, otázky a podíl', () => {
    const a = analyzeMeeting(turns, 120_000)
    expect(a.durationMs).toBe(120_000)
    expect(a.me.talkMs).toBe(49_000)
    expect(a.other.talkMs).toBe(20_000)
    expect(a.talkMs).toBe(69_000)
    expect(a.meShare).toBe(71)
    expect(a.me.questions).toBe(1)
    expect(a.other.questions).toBe(2)
    expect(a.me.fillers).toBe(2)
    expect(a.failedTurns).toBe(1)
    // Mluvčí se vystřídali čtyřikrát: já, klient, já, klient, já.
    expect(a.switches).toBe(4)
    expect(a.me.floors).toBe(3)
    expect(a.other.floors).toBe(2)
    expect(a.me.longestMs).toBe(30_000)
    expect(a.me.longestAtMs).toBe(34_000)
  })

  it('ticho je čas, kdy nemluvil nikdo; překryv se počítá jednou', () => {
    const a = analyzeMeeting([turn('me', 0, 0, 10_000, 'Raz dva tři.'), turn('other', 0, 5_000, 10_000, 'Čtyři pět šest.')], 30_000)
    expect(a.silenceMs).toBe(15_000)
  })

  it('pauza před odpovědí je medián ze tří a víc odpovědí', () => {
    const a = analyzeMeeting(turns, 120_000)
    // Klient odpovídá po 2 s a po 2 s: jen dvě odpovědi, medián nedává smysl.
    expect(a.other.replyPauseMs).toBeNull()
    const more = analyzeMeeting(
      [
        turn('me', 0, 0, 1_000, 'Otázka jedna?'),
        turn('other', 0, 2_000, 1_000, 'Odpověď jedna.'),
        turn('me', 1, 40_000, 1_000, 'Otázka dvě?'),
        turn('other', 1, 41_500, 1_000, 'Odpověď dvě.'),
        turn('me', 2, 80_000, 1_000, 'Otázka tři?'),
        turn('other', 2, 84_000, 1_000, 'Odpověď tři.'),
      ],
      null,
    )
    expect(more.other.replyPauseMs).toBe(1_000)
  })

  it('vstup do řeči: aspoň tři slova, když druhá strana ještě mluví', () => {
    const a = analyzeMeeting(
      [
        turn('other', 0, 0, 20_000, 'Já bych potřebovala hlavně jednoduchý web, kde si klientky samy vyberou čas.'),
        turn('me', 0, 5_000, 3_000, 'To přesně umíme udělat.'),
        turn('me', 1, 10_000, 1_000, 'Jo.'),
      ],
      30_000,
    )
    expect(a.me.interruptions).toBe(1)
    expect(a.other.interruptions).toBe(0)
  })

  it('ozvěnu z reproduktorů nepočítá', () => {
    const a = analyzeMeeting(
      [
        turn('other', 0, 0, 5_000, 'Kolik by stál nový web pro salon?'),
        turn('me', 0, 200, 5_000, 'Kolik by stál nový web pro salon'),
      ],
      10_000,
    )
    expect(a.me.talkMs).toBe(0)
    expect(a.echoTurns).toBe(1)
    expect(a.meShare).toBe(0)
  })

  it('úseky časové osy rozdělí řeč podle času', () => {
    expect(bucketSize(10 * 60_000)).toBe(60_000)
    expect(bucketSize(60 * 60_000)).toBe(5 * 60_000)
    expect(bucketSize(120 * 60_000)).toBe(10 * 60_000)
    const a = analyzeMeeting([turn('me', 0, 50_000, 20_000, 'Slovo slovo slovo.')], 120_000)
    expect(a.bucketMs).toBe(60_000)
    expect(a.buckets.map((b) => b.meMs)).toEqual([10_000, 10_000])
  })

  it('délka běžící schůzky je konec poslední promluvy', () => {
    expect(analyzeMeeting([turn('me', 0, 0, 5_000, 'Ahoj.'), turn('other', 0, 6_000, 4_000, 'Ahoj.')], null).durationMs).toBe(10_000)
  })

  it('prázdná schůzka nespadne', () => {
    const a = analyzeMeeting([], null)
    expect(a.durationMs).toBe(0)
    expect(a.meShare).toBeNull()
    expect(a.buckets).toEqual([])
    expect(meetingInsights(a)).toEqual([])
  })
})

describe('slova', () => {
  it('otázky podle otazníku na konci věty', () => {
    expect(countQuestions('Dobrý den. Slyšíme se? Ano. A co cena?')).toBe(2)
    expect(countQuestions('Je to „hotové?“ Ano.')).toBe(1)
  })

  it('slovní vata bez diakritiky i „v podstatě"', () => {
    expect(countFillers('Prostě to je vlastně v podstatě hotové, ehm.')).toBe(4)
    expect(countFillers('Mhm, jasně.')).toBe(0)
  })

  it('nejčastější slova bez výplně, ve tvaru, který zazněl nejčastěji', () => {
    const top = topWords(['Web pro salon. Webu věříme, web je základ.', 'Salon potřebuje web a rezervace.'])
    expect(top[0]).toEqual({ word: 'web', count: 3 })
    expect(top.find((w) => w.word === 'salon')?.count).toBe(2)
    expect(top.some((w) => w.word === 'pro' || w.word === 'je')).toBe(false)
  })
})

describe('momenty a časová osa', () => {
  it('otázky klienta a částky s časem promluvy', () => {
    const m = meetingMoments([
      turn('me', 0, 0, 5_000, 'Cena je 25 000 Kč. Platí?'),
      turn('other', 0, 6_000, 5_000, 'Kolik stojí správa? A do kdy to bude?'),
      turn('other', 1, 20_000, 5_000, 'Dobře, rozpočet máme 30 tisíc.'),
    ])
    expect(m.clientQuestions.map((q) => q.text)).toEqual(['Kolik stojí správa?', 'A do kdy to bude?'])
    expect(m.clientQuestions[0].atMs).toBe(6_000)
    expect(m.money.map((x) => [x.speaker, x.text])).toEqual([
      ['me', 'Cena je 25 000 Kč.'],
      ['other', 'Dobře, rozpočet máme 30 tisíc.'],
    ])
  })

  it('blízké promluvy téže strany slije do jednoho úseku', () => {
    const t = timelineSegments(
      [turn('me', 0, 0, 3_000, 'Raz.'), turn('me', 1, 4_000, 3_000, 'Dva.'), turn('me', 2, 20_000, 3_000, 'Tři.')],
      60_000,
    )
    expect(t.me).toEqual([
      { startMs: 0, endMs: 7_000 },
      { startMs: 20_000, endMs: 23_000 },
    ])
    expect(t.other).toEqual([])
  })
})

describe('věty k rozboru', () => {
  it('upozorní na převahu řeči, otázky klienta a dlouhý výklad', () => {
    const a = analyzeMeeting(
      [
        turn('me', 0, 0, 240_000, 'Slovo '.repeat(400).trim() + '.', { speechMs: 200_000 }),
        turn('other', 0, 250_000, 30_000, 'Kolik to stojí? Jak dlouho? Kdo to spravuje?'),
      ],
      600_000,
    )
    const lines = meetingInsights(a)
    expect(lines.some((l) => l.startsWith('Většinu času mluvíte vy'))).toBe(true)
    expect(lines.some((l) => l.startsWith('Klient se ptá 3×'))).toBe(true)
    expect(lines.some((l) => l.startsWith('Od vás nezazněla žádná otázka'))).toBe(true)
    expect(lines.some((l) => l.includes('4 min (od 0:00)'))).toBe(true)
  })

  it('bez zvuku počítače řekne jen to', () => {
    const a = analyzeMeeting([turn('me', 0, 0, 60_000, 'Mluvím sám.')], 60_000)
    expect(meetingInsights(a)).toHaveLength(1)
    expect(meetingInsights(a)[0]).toContain('Ze zvuku počítače nic nezaznělo')
  })

  it('délka česky', () => {
    expect(formatDuration(45_000)).toBe('45 s')
    expect(formatDuration(250_000)).toBe('4 min 10 s')
    expect(formatDuration(3_900_000)).toBe('1 h 5 min')
  })
})
