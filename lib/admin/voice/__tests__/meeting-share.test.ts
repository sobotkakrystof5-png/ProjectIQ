import { describe, expect, it } from 'vitest'
import {
  ATTACHMENT_LINE,
  bodyToHtml,
  durationLabel,
  emailHtml,
  emailText,
  parseShares,
  pdfFilename,
  shareMessage,
  shareSubject,
  whatsappText,
} from '../meeting-share'
import { meetingHtml } from '@/lib/invoice-pdf/meeting'
import type { MeetingSummary } from '../meeting-summary'

const summary: MeetingSummary = {
  title: 'Nový web pro Ateliér Horák',
  summary: 'Probrali jsme nový web a e-shop. Klient chce začít v lednu.',
  agreements: ['Cena webu je 32 000 Kč.', 'Start prací 5. ledna.'],
  mySteps: ['Pošlu návrh do středy.'],
  clientSteps: ['Pošlete prosím fotky produktů.'],
  openQuestions: ['Doména zatím není vybraná.'],
  internalNotes: ['Klient dlouho váhal nad cenou, nenabízet slevu.'],
}

describe('shrnutí schůzky pro klienta', () => {
  it('zpráva obsahuje shrnutí, dohody a kroky, ale nikdy poznámky jen pro Kryštofa', () => {
    const text = shareMessage(summary)
    expect(text).toContain('Dobrý den,')
    expect(text).toContain('Na čem jsme se domluvili:\n- Cena webu je 32 000 Kč.\n- Start prací 5. ledna.')
    expect(text).toContain('Co udělám já:\n- Pošlu návrh do středy.')
    expect(text).toContain('Co prosím udělejte vy:\n- Pošlete prosím fotky produktů.')
    expect(text).toContain('Co zůstává otevřené:\n- Doména zatím není vybraná.')
    expect(text).not.toContain('váhal')
    expect(text).not.toContain('Jen pro mě')
  })

  it('prázdné části se vynechají a zpráva zůstane čitelná', () => {
    const text = shareMessage({ ...summary, agreements: [], mySteps: [], clientSteps: [], openQuestions: [] })
    expect(text).not.toContain(':\n-')
    expect(text).toContain('Probrali jsme nový web')
    expect(text.endsWith('Kdyby cokoli nesedělo, napište mi.')).toBe(true)
  })

  it('e-mail má podpis a větu o příloze jen s PDF; WhatsApp krátký podpis a žádnou přílohu', () => {
    const body = shareMessage(summary)
    expect(emailText(body, true)).toContain(ATTACHMENT_LINE)
    expect(emailText(body, false)).not.toContain(ATTACHMENT_LINE)
    expect(emailText(body, false)).toContain('krystof@vizeon.cz')
    expect(whatsappText(body)).not.toContain(ATTACHMENT_LINE)
    expect(whatsappText(body).endsWith('\n\nKryštof')).toBe(true)
  })

  it('HTML e-mailu escapuje text a dělá z odrážek seznam', () => {
    const html = bodyToHtml('Ahoj <script>alert(1)</script>\n\nNa čem jsme se domluvili:\n- Cena <b>32 000</b> Kč.\n- Start 5. ledna.')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('<ul')
    expect(html.match(/<li/g)).toHaveLength(2)
    expect(html).toContain('font-weight:bold">Na čem jsme se domluvili:')
    expect(emailHtml('Text "v uvozovkách"', true)).toContain('&quot;v uvozovkách&quot;')
  })

  it('předmět, název přílohy a délka jsou v pražském čase a bez diakritiky v názvu souboru', () => {
    // 30. 11. 2026 23:30 UTC je už 1. 12. v Praze.
    expect(shareSubject('2026-11-30T23:30:00Z')).toBe('Shrnutí naší schůzky 1. 12. 2026')
    expect(pdfFilename('2026-11-30T23:30:00Z')).toBe('Shrnuti-schuzky-2026-12-01.pdf')
    expect(durationLabel(45 * 60_000)).toBe('45 min')
    expect(durationLabel(65 * 60_000)).toBe('1 h 5 min')
    expect(durationLabel(null)).toBe('')
  })

  it('záznamy o odeslání se čtou jen ze správného tvaru a jen posledních 20', () => {
    expect(parseShares(null)).toEqual([])
    expect(parseShares({ shares: 'x' })).toEqual([])
    const many = Array.from({ length: 25 }, (_, i) => ({ at: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`, to: `a${i}@b.cz`, pdf: i % 2 === 0 }))
    const out = parseShares({ shares: [...many, { at: '', to: 'x@y.cz' }, 7] })
    expect(out).toHaveLength(20)
    expect(out[19].to).toBe('a24@b.cz')
  })

  it('PDF obsahuje shrnutí a kroky, escapuje HTML a neobsahuje poznámky jen pro Kryštofa', async () => {
    const html = await meetingHtml(
      {
        title: 'Web <img src=x onerror=alert(1)>',
        when: '30. listopadu 2026 v 14:00',
        duration: '45 min',
        clientName: 'Ateliér Horák',
        issuerName: 'Kryštof Sobotka',
        summary: summary.summary,
        agreements: summary.agreements,
        mySteps: summary.mySteps,
        clientSteps: summary.clientSteps,
        openQuestions: summary.openQuestions,
      },
      { name: 'VIZEON', logo: null },
    )
    expect(html).toContain('Shrnutí schůzky')
    expect(html).toContain('Cena webu je 32 000 Kč.')
    expect(html).toContain('Co prosím udělejte vy')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('váhal')
    // Klientovi se nikde neříká, že se hovor nahrával; patička je ZakazIQ.
    // Styly dokumentu (tokeny Dílků) mají vlastní komentáře, kontroluje se jen obsah.
    expect(html.slice(html.indexOf('<body'))).not.toMatch(/přepis|záznam|nahráv/i)
    expect(html).toContain('Vytvořeno v ZakazIQ')
    expect(html).toContain('Kryštof Sobotka · VIZEON')
  })

  it('e-mail ani zpráva neříkají, že se hovor nahrával, a e-mail má patičku ZakazIQ', () => {
    const body = shareMessage(summary)
    for (const out of [body, emailText(body, true), emailHtml(body, true), whatsappText(body)]) {
      expect(out).not.toMatch(/přepis|záznam|nahráv/i)
    }
    expect(emailText(body, true)).toContain('Vytvořeno v ZakazIQ')
    expect(emailHtml(body, true)).toContain('https://www.zakaziq.cz')
  })
})
