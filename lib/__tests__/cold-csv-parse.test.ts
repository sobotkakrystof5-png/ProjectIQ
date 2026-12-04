import { describe, expect, it } from 'vitest'
import { decodeBytes, detectDelimiter, parseTable } from '@/lib/admin/cold/csv-parse'
import { guessByContent, guessMapping, headerKey, industryKey, normalizeRow, normalizeWebsite, EMPTY_MAPPING } from '@/lib/admin/cold/columns'

/**
 * Čtení seznamu pro cold calling (R-179, CC01): český Excel (středník,
 * Windows-1250, BOM), Google Sheets (čárka), vložená tabulka (tabulátor),
 * uvozovky podle RFC 4180, přiřazení sloupců a převod řádku na firmu.
 */

/** „Řezník Šťastný" ve Windows-1250. */
const CP1250 = Uint8Array.from([
  ...Buffer.from('Firma;Telefon\n', 'ascii'),
  0xd8, 0x65, 0x7a, 0x6e, 0xed, 0x6b, 0x20, 0x8a, 0x9d, 0x61, 0x73, 0x74, 0x6e, 0xfd,
  ...Buffer.from(';777123456\n', 'ascii'),
])

describe('kódování', () => {
  it('UTF-8 s BOM i bez', () => {
    const withBom = Uint8Array.from([0xef, 0xbb, 0xbf, ...Buffer.from('Firma;Telefon\nČerný;1', 'utf8')])
    expect(decodeBytes(withBom)).toEqual({ text: 'Firma;Telefon\nČerný;1', encoding: 'utf-8' })
    expect(decodeBytes(Buffer.from('Žluťoučký kůň', 'utf8')).text).toBe('Žluťoučký kůň')
  })

  it('Windows-1250 z českého Excelu', () => {
    const res = decodeBytes(CP1250)
    expect(res.encoding).toBe('windows-1250')
    expect(res.text).toContain('Řezník Šťastný')
  })
})

describe('oddělovač', () => {
  it('středník, čárka a tabulátor', () => {
    expect(detectDelimiter('Firma;Telefon;Město\nA;1;Praha')).toBe(';')
    expect(detectDelimiter('Firma,Telefon\nA,1')).toBe(',')
    expect(detectDelimiter('Firma\tTelefon\nA\t1')).toBe('\t')
  })

  it('čárka v textu nepřebije středník', () => {
    expect(detectDelimiter('Firma;Adresa\n"Novák, s.r.o.";Praha 4, Nusle\nB;Brno')).toBe(';')
  })
})

describe('parser', () => {
  it('uvozovky, středník v poli, zdvojená uvozovka a zalomení v buňce', () => {
    const { rows } = parseTable('Firma;Poznámka\n"Novák; syn";"Řekl ""zavolejte"" zítra"\n"Dvořák";"první\ndruhý řádek"\n', ';')
    expect(rows).toEqual([
      ['Firma', 'Poznámka'],
      ['Novák; syn', 'Řekl "zavolejte" zítra'],
      ['Dvořák', 'první\ndruhý řádek'],
    ])
  })

  it('prázdné řádky pryč, CRLF, mezery oříznuté, chybějící poslední buňka', () => {
    const { rows } = parseTable('Firma;Telefon\r\n\r\n  A  ; 777 123 456 \r\n;;\r\nB;\r\n', ';')
    expect(rows).toEqual([['Firma', 'Telefon'], ['A', '777 123 456'], ['B', '']])
  })

  it('jen hlavička a prázdný vstup', () => {
    expect(parseTable('Firma;Telefon').rows).toEqual([['Firma', 'Telefon']])
    expect(parseTable('').rows).toEqual([])
    expect(parseTable('\n\n').rows).toEqual([])
  })
})

describe('sloupce', () => {
  it('české hlavičky s diakritikou i bez a anglické', () => {
    const { mapping, matched } = guessMapping(['Název firmy', 'Kontaktní osoba', 'Tel.', 'E-mail', 'WWW', 'Obor', 'Město', 'IČO', 'Poznámka'])
    expect(matched).toBe(9)
    expect(mapping).toEqual({ company: 0, contact_name: 1, phone: 2, email: 3, website: 4, industry: 5, city: 6, ico: 7, note: 8 })
    expect(guessMapping(['Company', 'Phone number', 'Email', 'Category']).mapping).toMatchObject({ company: 0, phone: 1, email: 2, industry: 3 })
    expect(guessMapping(['Telefon firmy', 'Firma']).mapping).toMatchObject({ phone: 0, company: 1 })
  })

  it('hlavička nepozná slovo uvnitř jiného („hotel" není telefon)', () => {
    expect(guessMapping(['Hotel']).mapping.phone).toBeNull()
    expect(headerKey('E-mail')).toBe('e mail')
  })

  it('bez hlavičky podle obsahu', () => {
    const mapping = guessByContent([
      ['Kadeřnictví Eva', '777 123 456', 'eva@example.cz', 'kadernictvi-eva.cz'],
      ['Autoservis Novák', '+420 608 111 222', 'info@novak.cz', 'www.novak.cz'],
    ])
    expect(mapping).toMatchObject({ company: 0, phone: 1, email: 2, website: 3 })
  })
})

describe('řádek → firma', () => {
  const mapping = { ...EMPTY_MAPPING, company: 0, contact_name: 1, phone: 2, email: 3, website: 4, industry: 5, ico: 6 }

  it('normalizuje telefon, e-mail, web, IČO a obor', () => {
    const res = normalizeRow(['Kadeřnictví Eva', 'Eva Malá', '777 123 456', ' EVA@Example.CZ ', 'kadernictvi-eva.cz', 'Kadeřnictví', '1234567'], mapping)
    expect(res).toEqual({
      ok: true,
      row: {
        company: 'Kadeřnictví Eva',
        contact_name: 'Eva Malá',
        phone: '+420777123456',
        email: 'eva@example.cz',
        website: 'https://kadernictvi-eva.cz/',
        ico: '01234567',
        city: null,
        industry: 'Kadeřnictví',
        industry_key: 'kadernictvi',
        note: null,
      },
    })
  })

  it('bez telefonu, s nečitelným telefonem a bez jména se přeskočí', () => {
    expect(normalizeRow(['A', '', '', '', '', '', ''], mapping)).toEqual({ ok: false, reason: 'no_phone' })
    expect(normalizeRow(['A', '', '12', '', '', '', ''], mapping)).toEqual({ ok: false, reason: 'bad_phone' })
    expect(normalizeRow(['', '', '777123456', '', '', '', ''], mapping)).toEqual({ ok: false, reason: 'no_name' })
  })

  it('bez firmy se použije jméno, bez oboru obor seznamu', () => {
    const res = normalizeRow(['', 'Jan Novák', '777123456', '', '', '', ''], mapping, 'Instalatéři')
    expect(res.ok && res.row.company).toBe('Jan Novák')
    expect(res.ok && res.row.industry_key).toBe('instalateri')
  })

  it('web jen http(s), špatná hodnota je null', () => {
    expect(normalizeWebsite('javascript:alert(1)')).toBeNull()
    expect(normalizeWebsite('ftp://x.cz')).toBeNull()
    expect(normalizeWebsite('jan@novak.cz')).toBeNull()
    expect(normalizeWebsite('http://novak.cz/kontakt')).toBe('http://novak.cz/kontakt')
    expect(normalizeWebsite('novak')).toBeNull()
    expect(industryKey('  ')).toBeNull()
  })
})
