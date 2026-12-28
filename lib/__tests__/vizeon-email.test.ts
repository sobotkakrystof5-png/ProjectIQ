import { describe, expect, it } from 'vitest'
import { VZ_LOGO_URL, letterButtonLabel, vizeonLetter } from '@/lib/vizeon/email'

// Dopisy klientům ve vzhledu VIZEON (R-221): odkaz na vlastní stránku je tlačítko,
// cizí odkaz zůstává vypsaný a cizí text nevyrobí značku.

const OFFER = 'https://www.zakaziq.cz/nabidka/00000000-0000-4000-8000-000000000000'

describe('vizeonLetter', () => {
  it('odkaz na nabídku na konci odstavce je tlačítko, první plné a druhé obrysové', () => {
    const html = vizeonLetter(`Ukázka:\n\nhttps://navrhy.vizeon.cz/firma\n\nNabídka: ${OFFER}`)
    expect(html).toContain('Otevřít ukázku webu')
    expect(html).toContain('Otevřít nabídku')
    expect(html).toContain(`href="${OFFER}"`)
    expect(html).toContain(VZ_LOGO_URL)
    expect(html.indexOf('Otevřít ukázku webu')).toBeLessThan(html.indexOf('Otevřít nabídku'))
  })

  it('cizí odkaz se vypíše celý, ne jako tlačítko', () => {
    const html = vizeonLetter('Koukněte: https://example.com/nabidka/x')
    expect(html).toContain('>https://example.com/nabidka/x</a>')
    expect(html).not.toContain('Otevřít nabídku')
  })

  it('značky v textu se escapují i vedle tlačítka', () => {
    const html = vizeonLetter(`<script>alert(1)</script> ${OFFER}`)
    expect(html).not.toContain('<script')
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('letterButtonLabel', () => {
  it.each([
    'http://www.zakaziq.cz/nabidka/00000000-0000-4000-8000-000000000000',
    'https://www.zakaziq.cz.example.com/nabidka/00000000-0000-4000-8000-000000000000',
    'https://navrhy.vizeon.cz.example.com/',
    'https://www.zakaziq.cz/dashboard',
    'javascript:alert(1)',
  ])('%s tlačítko nedostane', (url) => expect(letterButtonLabel(url)).toBeNull())
})
