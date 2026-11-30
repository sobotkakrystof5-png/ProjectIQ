import { describe, expect, it } from 'vitest'
import {
  ATTACHMENT_LINE,
  contentFromMeetingSummary,
  durationLabel,
  emailHtml,
  emailText,
  parseClientDraft,
  parseShares,
  pdfFilename,
  shareMessage,
  shareSubject,
  whatsappText,
} from '../meeting-share'
import { meetingHtml } from '@/lib/invoice-pdf/meeting'
import { clientChatBody } from '@/lib/admin/client-summary/model'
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
const START = '2026-11-30T13:00:00Z'
const content = contentFromMeetingSummary(summary, START)

describe('shrnutí schůzky pro klienta (jedna karta)', () => {
  it('výchozí text vznikne z AI shrnutí; poznámky jen pro Kryštofa se drží, ale nikam nejdou', () => {
    expect(content.subject).toBe('Shrnutí naší schůzky 30. 11. 2026')
    expect(content.intro).toBe(summary.summary)
    expect(content.internalNotes).toEqual(summary.internalNotes)
    const text = shareMessage(content)
    expect(text).toContain('Dobrý den,')
    expect(text).toContain('Na čem jsme se domluvili:\n- Cena webu je 32 000 Kč.\n- Start prací 5. ledna.')
    expect(text).toContain('Co udělám já:\n- Pošlu návrh do středy.')
    expect(text).toContain('Co od vás potřebuji:\n- Pošlete prosím fotky produktů.')
    expect(text).toContain('Co zůstalo otevřené:\n- Doména zatím není vybraná.')
    for (const out of [text, emailText(content, true), emailHtml(content, true), whatsappText(content), clientChatBody(content, START)]) {
      expect(out).not.toContain('váhal')
    }
  })

  it('prázdné části se vynechají', () => {
    const text = shareMessage({ ...content, agreements: [], mySteps: [], clientSteps: [], openQuestions: [] })
    expect(text).not.toContain(':\n-')
    expect(text.endsWith('Kdyby cokoli nesedělo, napište mi.')).toBe(true)
  })

  it('e-mail má podpis, větu o příloze jen s PDF a patičku ZakazIQ; WhatsApp krátký podpis', () => {
    expect(emailText(content, true)).toContain(ATTACHMENT_LINE)
    expect(emailText(content, false)).not.toContain(ATTACHMENT_LINE)
    expect(emailText(content, false)).toContain('krystof@vizeon.cz')
    expect(emailText(content, true)).toContain('Vytvořeno v ZakazIQ')
    expect(emailHtml(content, true)).toContain('https://www.zakaziq.cz')
    expect(whatsappText(content)).not.toContain(ATTACHMENT_LINE)
    expect(whatsappText(content).endsWith('\n\nKryštof')).toBe(true)
  })

  it('nikde se klientovi neříká, že se hovor nahrával', () => {
    for (const out of [shareMessage(content), emailText(content, true), emailHtml(content, true), whatsappText(content)]) {
      expect(out).not.toMatch(/přepis|záznam|nahráv/i)
    }
  })

  it('HTML e-mailu escapuje text a odrážky jsou seznam', () => {
    const html = emailHtml({ ...content, intro: 'Ahoj <script>alert(1)</script>', agreements: ['Cena <b>32 000</b> Kč.', 'Start "5. ledna".'] }, false)
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&quot;5. ledna&quot;')
    expect(html).toContain('font-weight:bold">Na čem jsme se domluvili')
  })

  it('rozepsaný text u schůzky se čte zpátky a poškozený se ignoruje', () => {
    expect(parseClientDraft(null)).toBeNull()
    expect(parseClientDraft({ client: 'x' })).toBeNull()
    const back = parseClientDraft({ summary: 'x', client: { ...content, agreements: ['Cena', 'cena', ''] } })
    expect(back?.agreements).toEqual(['Cena'])
    expect(back?.subject).toBe(content.subject)
  })

  it('předmět, název přílohy a délka jsou v pražském čase', () => {
    expect(shareSubject('2026-11-30T23:30:00Z')).toBe('Shrnutí naší schůzky 1. 12. 2026')
    expect(pdfFilename('2026-11-30T23:30:00Z')).toBe('Shrnuti-schuzky-2026-12-01.pdf')
    expect(durationLabel(45 * 60_000)).toBe('45 min')
    expect(durationLabel(65 * 60_000)).toBe('1 h 5 min')
    expect(durationLabel(null)).toBe('')
  })

  it('záznamy o odeslání se čtou jen ze správného tvaru a jen posledních 20', () => {
    expect(parseShares(null)).toEqual([])
    const many = Array.from({ length: 25 }, (_, i) => ({ at: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`, to: `a${i}@b.cz`, pdf: true }))
    const out = parseShares({ shares: [...many, { at: '', to: 'x@y.cz' }, 7] })
    expect(out).toHaveLength(20)
    expect(out[19].to).toBe('a24@b.cz')
  })

  it('PDF: vzhled ZakazIQ, escapuje HTML, bez poznámek jen pro mě a bez zmínky o nahrávání', async () => {
    const html = await meetingHtml(
      {
        title: 'Web <img src=x onerror=alert(1)>',
        when: '30. listopadu 2026 v 14:00',
        duration: '45 min',
        clientName: 'Ateliér Horák',
        issuerName: 'Kryštof Sobotka',
        summary: content.intro,
        agreements: content.agreements,
        mySteps: content.mySteps,
        clientSteps: content.clientSteps,
        openQuestions: content.openQuestions,
      },
      { name: 'VIZEON', logo: null },
    )
    const body = html.slice(html.indexOf('<body'))
    expect(body).toContain('Co od vás potřebuji')
    expect(body).not.toContain('<img src=x')
    expect(body).not.toContain('váhal')
    expect(body).not.toMatch(/přepis|záznam|nahráv/i)
    expect(html).toContain('Vytvořeno v ZakazIQ')
    expect(html).toContain('Kryštof Sobotka · VIZEON')
  })
})
