import { describe, expect, it } from 'vitest'
import {
  suggestedWhatsappKind,
  whatsappMeetingHref,
  whatsappMessage,
} from '@/lib/admin/meetings/whatsapp'

// Pondělí 21. 12. 2026 10:00 Praha (UTC+1).
const NOW = new Date('2026-12-21T09:00:00Z')
const MEET = 'https://meet.google.com/abc-defg-hij'

describe('Zpráva o schůzce přes WhatsApp (R-208)', () => {
  it('pozvánka má termín, Meet, potvrzení účasti a podpis', () => {
    const text = whatsappMessage(
      'invite',
      { startsAt: '2026-12-23T14:00:00Z', meetUrl: MEET, attendanceUrl: 'https://www.zakaziq.cz/schuzka/tok' },
      NOW,
    )
    expect(text).toContain('Schůzku máme ve středu 23. prosince v 15:00 přes Google Meet.')
    expect(text).toContain(`Připojíte se tady: ${MEET}`)
    expect(text).toContain('Účast mi prosím potvrďte tady: https://www.zakaziq.cz/schuzka/tok')
    expect(text.endsWith('Kryštof Sobotka, VIZEON')).toBe(true)
  })

  it('připomínka říká „zítra" a bez odkazu na účast nabídne napsat', () => {
    const text = whatsappMessage('h24', { startsAt: '2026-12-22T09:00:00Z', meetUrl: MEET }, NOW)
    expect(text).toContain('připomínám naši schůzku zítra v 10:00 přes Google Meet.')
    expect(text).toContain('Kdyby vám čas nevyhovoval, napište mi a domluvíme jiný.')
  })

  it('„Začínáme" počítá minuty a konzultace se jmenuje konzultace', () => {
    const text = whatsappMessage('soon', { startsAt: '2026-12-21T09:10:00Z', meetUrl: MEET, consultation: true }, NOW)
    expect(text).toContain('za 10 minut začíná naše konzultace.')
    expect(text).toContain(`Připojte se tady: ${MEET}`)
  })

  it('přesun a zrušení', () => {
    expect(whatsappMessage('moved', { startsAt: '2026-12-23T14:00:00Z', meetUrl: MEET }, NOW)).toContain(
      'naši schůzku přesouváme na středu 23. prosince v 15:00.',
    )
    const cancel = whatsappMessage('cancelled', { startsAt: '2026-12-21T13:00:00Z', meetUrl: MEET }, NOW)
    expect(cancel).toContain('naši schůzku dnes v 14:00 rušíme.')
    expect(cancel).not.toContain(MEET)
  })

  it('odkaz jinde než https do zprávy nejde', () => {
    const text = whatsappMessage('invite', { startsAt: '2026-12-23T14:00:00Z', meetUrl: 'javascript:alert(1)' }, NOW)
    expect(text).not.toContain('javascript')
    expect(text).not.toContain('Připojíte se')
  })

  it('nabídne zprávu podle toho, kolik zbývá do začátku', () => {
    expect(suggestedWhatsappKind('2026-12-21T10:30:00Z', NOW)).toBe('soon')
    expect(suggestedWhatsappKind('2026-12-22T09:00:00Z', NOW)).toBe('h24')
    expect(suggestedWhatsappKind('2026-12-28T09:00:00Z', NOW)).toBe('invite')
    expect(suggestedWhatsappKind('2026-12-21T08:00:00Z', NOW)).toBeNull()
  })

  it('wa.me odkaz s českým číslem a zakódovaným textem', () => {
    const href = whatsappMeetingHref('777 123 456', 'h24', { startsAt: '2026-12-22T09:00:00Z', meetUrl: MEET }, NOW)
    expect(href).toMatch(/^https:\/\/wa\.me\/420777123456\?text=/)
    expect(decodeURIComponent(href!.split('?text=')[1])).toContain('zítra v 10:00')
    expect(whatsappMeetingHref('nesmysl', 'h24', { startsAt: '2026-12-22T09:00:00Z', meetUrl: MEET }, NOW)).toBeNull()
  })
})
