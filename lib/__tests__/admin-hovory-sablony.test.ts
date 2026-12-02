import { describe, expect, it } from 'vitest'

/**
 * „Poslat e-mail" z Hovorů (R-132): tři šablony. Šablony nemají vymyšlené
 * údaje, nedopsaná místa ani pomlčky ve větách. Schůzku s Google Meet
 * z okna e-mailu zakládá od SC02 služba schůzek (R-177), testy jsou
 * v `admin-schuzky-jednotne`.
 */

import {
  LEAD_MAIL_TEMPLATES,
  buildOfferBody,
  formatPrice,
  leadMailDefaults,
  meetingTail,
} from '@/lib/admin/lead-mail-templates'

describe('šablony e-mailu', () => {
  const ctx = { todayISO: '2026-11-20', nextCallDate: '2026-11-25' }

  it('jsou tři a v pořadí portfolio, nabídka, schůzka', () => {
    expect(LEAD_MAIL_TEMPLATES.map((t) => t.id)).toEqual(['portfolio', 'nabidka', 'schuzka'])
  })

  it('žádná nemá nedopsané místo v hranatých závorkách ani pomlčku jako spojku', () => {
    for (const { id } of LEAD_MAIL_TEMPLATES) {
      const { subject, body } = leadMailDefaults(id, { ...ctx, startsAt: '2026-11-26T13:00:00.000Z', price: '12 000 Kč' })
      expect(`${subject}\n${body}`, id).not.toMatch(/\[[^\]]*\]/)
      expect(`${subject}\n${body}`, id).not.toMatch(/[—–]/)
      expect(body, id).not.toMatch(/undefined|null/)
      expect(body.startsWith('Dobrý den,'), id).toBe(true)
    }
  })

  it('nabídka nese cenu, kterou Kryštof zadal, a nic z ceníku na webu', () => {
    const body = buildOfferBody('10 000 až 15 000 Kč')
    expect(body).toContain('Cena za váš projekt: 10 000 až 15 000 Kč')
    // Ceník na vizeon.cz je jen rozmezí; cena se u každé zakázky říká zvlášť.
    for (const web of ['4 999', '9 999', '14 999', '29 990', '480 Kč', 'Micro Page', 'Promo Page', 'Pro Web']) {
      expect(body).not.toContain(web)
    }
    expect(body).toContain('https://vizeon.cz')
    // Za odkazem nesmí být tečka ani čárka, jinak se dostane do adresy v HTML e-mailu.
    expect(body).not.toMatch(/https?:\/\/\S*[.,;)]($|\s)/)
    expect(body).toContain('Kryštof Sobotka')
  })

  it('nabídka bez ceny nemá řádek s cenou (okno ji odeslat nedovolí)', () => {
    for (const empty of [undefined, null, '', '   ']) {
      expect(buildOfferBody(empty)).not.toContain('Cena za váš projekt')
    }
  })

  it('cena z odhadované hodnoty kontaktu je text s obyčejnou mezerou', () => {
    expect(formatPrice(12000)).toBe('12 000 Kč')
    expect(formatPrice('15000.00')).toBe('15 000 Kč')
    expect(formatPrice(null)).toBe('')
    expect(formatPrice(0)).toBe('')
    expect(formatPrice('abc')).toBe('')
    expect(formatPrice(12000)).not.toMatch(/\u00a0|\u202f/)
  })

  it('portfolio je dosavadní text s odkazem na portfolio a termínem příštího hovoru', () => {
    const { subject, body } = leadMailDefaults('portfolio', ctx)
    expect(subject).toBe('Tvorba webových stránek - Kryštof Sobotka')
    expect(body).toContain('https://www.vizeon.cz/')
    expect(body).toContain('dalším telefonickém hovoru')
  })

  it('schůzka má předmět s termínem; text pod úvodem doplňuje kód', () => {
    const startsAt = '2026-11-26T13:00:00.000Z'
    expect(leadMailDefaults('schuzka', { ...ctx, startsAt }).subject).toBe('Naše schůzka čtvrtek 26. listopadu v 14:00')

    const tail = meetingTail(startsAt, 30)
    expect(tail).toContain('Kdy: čtvrtek 26. listopadu v 14:00 (30 minut)')
    expect(tail).toContain('odkaz na Google Meet se vytvoří při odeslání')
    expect(tail).not.toContain('meet.google.com')
    expect(tail).toContain('https://vizeon.cz')
    expect(tail).toContain('krystof@vizeon.cz')
  })
})
