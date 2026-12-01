import { describe, expect, it } from 'vitest'
import { formatMoney } from '@/lib/money-currency'
import { formatMoney as portalMoney } from '@/lib/portal/format'
import { normalizePhone as wsPhone } from '@/lib/ws/bookings'
import { normalizePhone as adminPhone } from '@/lib/contacts/normalize'

// Z4, H2 (audit #13): jeden formát peněz pro admin i klientský prostor
// a stejné pravidlo vedoucí nuly v telefonu pro admin i Workspace.

const nb = (s: string) => s.replace(/\s/g, ' ')

describe('formát peněz', () => {
  it('celé částky bez haléřů, jinak dvě desetinná místa', () => {
    expect(nb(formatMoney(1200, 'CZK'))).toBe('1 200 Kč')
    expect(nb(formatMoney(1200.5, 'CZK'))).toBe('1 200,50 Kč')
    expect(nb(formatMoney(99.99))).toBe('99,99 Kč')
    expect(nb(formatMoney(300, 'EUR'))).toBe('300 €')
  })

  it('klientský prostor používá tutéž funkci', () => {
    expect(portalMoney).toBe(formatMoney)
  })
})

describe('telefon s nulou na začátku', () => {
  it.each(['0777 123 456', '0777123456', '777 123 456', '+420 777 123 456', '00420777123456'])(
    '%s je ve Workspace i v adminu stejné číslo',
    (raw) => {
      expect(wsPhone(raw)).toBe('+420777123456')
      expect(adminPhone(raw)).toBe('+420777123456')
    },
  )

  it('nesmysl zůstane null', () => {
    expect(wsPhone('12345')).toBeNull()
  })
})
