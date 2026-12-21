import { describe, expect, it } from 'vitest'
import {
  PLACEHOLDER,
  canonicalContent,
  completeness,
  contractNumber,
  diffArticles,
  fieldKeysIn,
  fillText,
  formatFieldValue,
  lineDiff,
  noticeDeadline,
  parseArticles,
  parseArchiveView,
  statusByDate,
  EMPTY_PARTY,
  type ContractFieldDef,
} from '@/lib/admin/contracts/model'
import { DEFAULT_TEMPLATES, EMPTY_TEMPLATE_FIELDS } from '@/lib/admin/contracts/templates'
import { RULES_TOPICS, defaultRulesBody, emptyRulesBody, rulesProgress } from '@/lib/admin/contracts/rules-text'
import { buildPrefill, counterpartyFrom, ourPartyFrom, type PrefillData } from '@/lib/admin/contracts/prefill-model'
import { sanitizeSignature } from '@/lib/admin/contracts/signature'
import { cleanSuggestions, contractDeadlines, dueText, nextDue, nextMonthly, phaseObligations, shouldRemind } from '@/lib/admin/contracts/obligations-model'
import { cleanImport, sniffImport, textToArticles, titleFromFilename } from '@/lib/admin/contracts/import-model'
import { buildContractDoc, exportFilename, toHtmlBody, toMarkdown, toPlainText } from '@/lib/admin/contracts/document'

/**
 * Smlouvy (R-205): čisté funkce — kolonky, úplnost, otisk, stav podle data,
 * vzory bez vymyšlených hodnot, předvyplnění z dat, čištění SVG podpisu
 * a exporty bez HTML z cizích rukou.
 */

const defs: ContractFieldDef[] = [
  { key: 'cena', label: 'Cena', type: 'money', required: true, source: 'manual' },
  { key: 'termin', label: 'Termín', type: 'date', required: true, source: 'manual' },
  { key: 'pozn', label: 'Poznámka', type: 'text', required: false, source: 'manual', optional: true },
]

describe('smlouvy — kolonky a úplnost', () => {
  it('najde kolonky v textu jednou a v pořadí', () => {
    expect(fieldKeysIn('Cena {{cena}} do {{ termin }}, znovu {{cena}}.')).toEqual(['cena', 'termin'])
  })

  it('formátuje částku, datum a prázdné pole', () => {
    expect(formatFieldValue(defs[0], '25000')).toMatch(/25\s000 Kč/)
    expect(formatFieldValue(defs[1], '2027-02-01')).toBe('1. 2. 2027')
    expect(formatFieldValue(defs[1], '')).toBe(PLACEHOLDER)
    expect(formatFieldValue(defs[2], '')).toBe('')
  })

  it('neznámá kolonka v textu se nikdy nedoplní odhadem', () => {
    expect(fillText('Záruka {{zaruka}}.', {}, defs)).toBe(`Záruka ${PLACEHOLDER}.`)
  })

  it('úplnost: chybějící povinná kolonka a [DOPLNIT] napsané ručně blokují podpis', () => {
    const articles = [{ key: 'cena', title: 'Cena', body: 'Cena díla je {{cena}}, termín {{termin}}. {{pozn}}' }]
    const empty = completeness(articles, {}, defs)
    expect(empty.missingFields).toEqual(['Cena', 'Termín'])
    expect(empty.ready).toBe(false)
    const full = completeness(articles, { cena: '1000', termin: '2027-01-01' }, defs)
    expect(full).toMatchObject({ missingFields: [], placeholders: 0, ready: true })
    const manual = completeness([{ key: 'a', title: 'A', body: 'Lhůta [DOPLNIT] dní.' }], {}, [])
    expect(manual).toMatchObject({ placeholders: 1, articlesWithGaps: [1], ready: false })
    expect(completeness([], {}, []).ready).toBe(false)
  })

  it('parseArticles zahodí, co neodpovídá tvaru', () => {
    expect(parseArticles('nic')).toEqual([])
    expect(parseArticles([{ key: 'a', title: 'A', body: 'x' }, { nope: 1 }, null])).toEqual([{ key: 'a', title: 'A', body: 'x' }])
  })
})

describe('smlouvy — číslo, otisk, stav', () => {
  it('číslo z řady', () => {
    expect(contractNumber(2026, 1)).toBe('S2026001')
    expect(contractNumber(2026, 1234)).toBe('S20261234')
  })

  it('otisk nezávisí na pořadí kolonek, ale na pořadí článků ano', () => {
    const a = [{ key: 'x', title: 'X', body: '1' }, { key: 'y', title: 'Y', body: '2' }]
    const base = { counterparty: EMPTY_PARTY, ourParty: EMPTY_PARTY }
    expect(canonicalContent({ ...base, articles: a, values: { a: '1', b: '2' } })).toBe(
      canonicalContent({ ...base, articles: a, values: { b: '2', a: '1' } }),
    )
    expect(canonicalContent({ ...base, articles: a, values: {} })).not.toBe(
      canonicalContent({ ...base, articles: [...a].reverse(), values: {} }),
    )
  })

  it('stav podle data', () => {
    const c = { status: 'signed' as const, validFrom: '2027-01-01', validTo: '2027-12-31', autoRenew: false }
    expect(statusByDate(c, '2026-12-20')).toBe('signed')
    expect(statusByDate(c, '2027-01-01')).toBe('active')
    expect(statusByDate({ ...c, status: 'active' }, '2028-01-01')).toBe('ended')
    expect(statusByDate({ ...c, status: 'active', autoRenew: true }, '2028-01-01')).toBe('active')
    expect(statusByDate({ ...c, validFrom: null }, '2026-01-01')).toBe('active')
    expect(statusByDate({ ...c, status: 'terminated' }, '2027-06-01')).toBe('terminated')
  })

  it('poslední den výpovědi', () => {
    expect(noticeDeadline('2027-12-31', 30)).toBe('2027-12-01')
    expect(noticeDeadline(null, 30)).toBeNull()
    expect(noticeDeadline('2027-12-31', null)).toBeNull()
  })

  it('porovnání verzí po článcích a po řádcích', () => {
    const before = [{ key: 'a', title: 'A', body: 'jedna\ndva' }, { key: 'b', title: 'B', body: 'x' }]
    const after = [{ key: 'a', title: 'A', body: 'jedna\ntři' }, { key: 'c', title: 'C', body: 'y' }]
    const kinds = diffArticles(before, after).map((d) => `${d.kind}:${d.key}`)
    expect(kinds).toEqual(expect.arrayContaining(['changed:a', 'removed:b', 'added:c']))
    expect(lineDiff('jedna\ndva', 'jedna\ntři')).toEqual([
      { type: 'same', text: 'jedna' },
      { type: 'del', text: 'dva' },
      { type: 'add', text: 'tři' },
    ])
  })

  it('neznámý pohled archivu = Všechny', () => {
    expect(parseArchiveView('koncepty')).toBe('koncepty')
    expect(parseArchiveView('<script>')).toBe('vse')
    expect(parseArchiveView(undefined)).toBe('vse')
  })
})

describe('smlouvy — vzory a Pravidla bez vymyšlených hodnot', () => {
  it('každá kolonka v článcích vzoru má definici a obchodní hodnoty jdou z Pravidel', () => {
    for (const t of Object.values(DEFAULT_TEMPLATES)) {
      const keys = new Set(t.fields.map((f) => f.key))
      for (const a of t.articles) {
        for (const k of [...fieldKeysIn(a.title), ...fieldKeysIn(a.body)]) expect(keys, `${t.kind}: ${k}`).toContain(k)
      }
      // Žádná částka ani počet dní napsaný natvrdo do textu vzoru.
      for (const a of t.articles) expect(a.body, `${t.kind}/${a.key}`).not.toMatch(/\d+\s*(Kč|dní|dnů|%)/)
    }
    expect(EMPTY_TEMPLATE_FIELDS.every((f) => f.optional)).toBe(true)
  })

  it('dílo a správa mají články ze skutečných smluv a klíče článků se neopakují', () => {
    const { dilo, sprava } = DEFAULT_TEMPLATES
    for (const t of [dilo, sprava]) {
      const keys = t.articles.map((a) => a.key)
      expect(new Set(keys).size, t.kind).toBe(keys.length)
      for (const k of ['odpovednost', 'provoz', 'osobni_udaje', 'vyssi_moc']) expect(keys, `${t.kind}: ${k}`).toContain(k)
      const all = t.articles.map((a) => a.body).join('\n')
      expect(all).toMatch(/neposkytuje záruku na konkrétní obchodní/i)
      expect(all).toContain('postačí e-mail')
      expect(all).toContain('hesla a API klíče')
      expect(all).toContain('úplnou dohodu stran')
      expect(all).toContain('zpracovatel ve smyslu GDPR')
    }
    const predani = dilo.articles.find((a) => a.key === 'predani')!.body
    expect(predani).toContain('nejpozději však do {{lhuta_prevzeti}}')
    expect(defaultRulesBody()).toContain('do 10 pracovních dnů od výzvy k převzetí')
  })

  it('prázdná Pravidla mají všechna témata a v každém [DOPLNIT]', () => {
    const body = emptyRulesBody()
    for (const t of RULES_TOPICS) expect(body).toContain(t.title)
    const p = rulesProgress(body)
    expect(p.filled).toBe(0)
    expect(p.missing).toHaveLength(RULES_TOPICS.length)
    expect(p.total).toBe(RULES_TOPICS.length)
  })

  it('výchozí Pravidla z dialogu SM01: všechna témata vyplněná, bez [DOPLNIT]', () => {
    const body = defaultRulesBody()
    expect(rulesProgress(body)).toMatchObject({ filled: RULES_TOPICS.length, missing: [] })
    expect(body).toContain('Záloha 50 %')
    expect(body).toContain('Splatnost faktur je 7 dní')
    expect(body).toContain('zákonný úrok z prodlení')
    expect(body.replace(/[^\n]*\[DOPLNIT\][^\n]*nedoplní[^\n]*/, '')).not.toContain('[DOPLNIT]')
  })
})

describe('smlouvy — předvyplnění z dat', () => {
  const data: PrefillData = {
    contact: { displayName: 'Jana Nováková', company: 'Salon Jana s.r.o.', email: 'jana@example.cz', ico: '12345678', dic: null, address: 'Hlavní 1, Praha' },
    project: null,
    offer: { company: 'Salon Jana', kind: 'web', variantName: 'Plus', price: 30000, includes: ['Web na míru'], management: true, managementMonthly: 999, depositPercent: 30 },
    issuer: { name: 'Kryštof Sobotka', tradeName: 'VIZEON', ico: '29977231', dic: '', address: 'Adresa 1', registry: 'ŽR', email: 'k@example.cz', vatPayer: false },
  }

  it('strana klienta z kontaktu, naše strana z Údajů dodavatele', () => {
    expect(counterpartyFrom(data)).toMatchObject({ name: 'Salon Jana s.r.o.', ico: '12345678', address: 'Hlavní 1, Praha', email: 'jana@example.cz' })
    expect(ourPartyFrom(data.issuer).name).toContain('VIZEON')
    expect(ourPartyFrom(null).name).toBe('')
  })

  it('smlouva o dílo z nabídky: cena a záloha z nabídky, ostatní z Pravidel zůstává prázdné', () => {
    const t = DEFAULT_TEMPLATES.dilo
    const p = buildPrefill('dilo', t.fields, data, t.title)
    expect(p.values.cena_dila).toBe('30000')
    expect(p.values.zaloha).toContain('30 %')
    expect(p.values.zarucni_doba ?? '').toBe('')
    expect(p.values.pocet_kol_uprav ?? '').toBe('')
  })
})

describe('smlouvy — SVG podpisu', () => {
  const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><path d="M1 1 L50 30" stroke="#000" fill="none"/></svg>'

  it('přijme čáry a vrátí je přestavěné', () => {
    const r = sanitizeSignature(ok)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.svg).toContain('<path d="M1 1 L50 30"')
  })

  it('přijme podpis nakreslený v Profilu (tvar z SignatureCard)', () => {
    const drawn =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200"><path d="M12.3 45.0 L13.1 46.2 L20.0 50.5" fill="none" stroke="#0c1a36" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    expect(sanitizeSignature(drawn).ok).toBe(true)
  })

  it.each([
    ['skript', '<svg viewBox="0 0 1 1"><script>alert(1)</script><path d="M0 0"/></svg>'],
    ['onload', '<svg viewBox="0 0 1 1" onload="alert(1)"><path d="M0 0"/></svg>'],
    ['odkaz', '<svg viewBox="0 0 1 1"><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>'],
    ['obrázek', '<svg viewBox="0 0 1 1"><image href="https://x"/><path d="M0 0"/></svg>'],
    ['entita', '<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 1 1"><path d="M0 0"/></svg>'],
    ['styl url', '<svg viewBox="0 0 1 1"><path d="M0 0" style="fill:url(https://x)"/></svg>'],
    ['bez viewBox', '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 L1 1"/></svg>'],
    ['bez čáry', '<svg viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg"></svg>'],
    ['text', '<svg viewBox="0 0 10 10">ahoj<path d="M0 0"/></svg>'],
  ])('odmítne %s', (_name, svg) => {
    expect(sanitizeSignature(svg).ok).toBe(false)
  })
})

describe('smlouvy — dokument a exporty', () => {
  const doc = buildContractDoc({
    kind: 'dilo',
    title: 'Smlouva o dílo',
    number: null,
    counterparty: { ...EMPTY_PARTY, name: 'Firma <b>s.r.o.</b>', address: 'Ulice 1' },
    ourParty: { ...EMPTY_PARTY, name: 'VIZEON', address: 'Adresa' },
    articles: [{ key: 'cena', title: 'Cena', body: 'Cena je {{cena}}.\n<img src=x onerror=alert(1)>' }],
    values: { cena: '1000' },
    defs,
    parent: null,
    signed: null,
  })

  it('HTML escapuje text klienta i článků', () => {
    const html = toHtmlBody(doc, { draft: true })
    expect(html).not.toContain('<b>s.r.o.</b>')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
  })

  it('Markdown a text obsahují doplněnou cenu', () => {
    expect(toMarkdown(doc)).toMatch(/1\s000 Kč/)
    expect(toPlainText(doc)).toMatch(/1\s000 Kč/)
  })

  it('název souboru bez diakritiky a nebezpečných znaků', () => {
    const name = exportFilename(doc, 'S2026001', 'pdf')
    expect(name).toBe('smlouva-o-dilo-s2026001.pdf')
  })
})

describe('smlouvy — import souboru', () => {
  const enc = (s: string) => new TextEncoder().encode(s)

  it('pozná typ podle obsahu, text jen s příponou', () => {
    expect(sniffImport(enc('%PDF-1.7 ...'), 'x.bin')).toBe('application/pdf')
    expect(sniffImport(new Uint8Array([0xff, 0xd8, 0xff, 0x00]), 'foto')).toBe('image/jpeg')
    expect(sniffImport(enc('PK\u0003\u0004....word/document.xml'), 'a.docx')).toMatch(/wordprocessingml/)
    expect(sniffImport(enc('PK\u0003\u0004....jinyzip'), 'a.zip')).toBeNull()
    expect(sniffImport(enc('Smlouva o dílo'), 'smlouva.md')).toBe('text/markdown')
    expect(sniffImport(enc('Smlouva o dílo'), 'smlouva.exe')).toBeNull()
    expect(sniffImport(new Uint8Array([0x41, 0x00, 0x42]), 'a.txt')).toBeNull()
  })

  it('text rozdělí na články podle nadpisů', () => {
    const a = textToArticles('Smluvní strany\nFirma s.r.o.\n\nČl. 1 Předmět smlouvy\nWeb.\n\n2. Cena\nPodle nabídky.\n\n## Závěr\nKonec.')
    expect(a.map((x) => x.title)).toEqual(['Úvod', 'Předmět smlouvy', 'Cena', 'Závěr'])
    expect(a[2].body).toBe('Podle nabídky.')
    expect(new Set(a.map((x) => x.key)).size).toBe(a.length)
    expect(textToArticles('Jen text bez nadpisů.')).toHaveLength(1)
  })

  it('údaje od AI uklidí: špatné datum, konec před začátkem, cizí druh', () => {
    const c = cleanImport(
      {
        title: '',
        kind: 'najem' as never,
        counterparty: { name: ' Salon ', ico: '123 456 78', dic: '', address: '', representative: '', email: '' },
        signedOn: '2026-13-40',
        validFrom: '2027-01-01',
        validTo: '2026-01-01',
        noticeDays: -5,
        autoRenew: true,
        text: '',
      },
      'smlouva salon',
    )
    expect(c).toMatchObject({ title: 'smlouva salon', kind: 'ostatni', signedOn: null, validFrom: '2027-01-01', validTo: null, noticeDays: null, autoRenew: true })
    expect(c.counterparty).toMatchObject({ name: 'Salon', ico: '12345678' })
    expect(titleFromFilename('Smlouva_o_dilo-2025.pdf')).toBe('Smlouva o dilo 2025')
  })
})

describe('smlouvy — povinnosti (čistá část)', () => {
  it('měsíční termín se zkrátí na konec měsíce a přeskočí rok', () => {
    expect(nextMonthly('2027-01-31', 31)).toBe('2027-02-28')
    expect(nextMonthly('2027-02-28', 31)).toBe('2027-03-31')
    expect(nextMonthly('2027-12-15', 15)).toBe('2028-01-15')
    expect(nextDue({ dueOn: '2027-03-10', recurrence: null, recurrenceDay: null })).toBeNull()
    expect(nextDue({ dueOn: '2028-02-29', recurrence: 'yearly', recurrenceDay: null })).toBe('2029-02-28')
  })

  it('připomíná týden a den předem, jednou za den', () => {
    const o = { status: 'active' as const, dueOn: '2027-01-15', remindDays: [7, 1], lastRemindedFor: null }
    expect(shouldRemind(o, '2027-01-08')).toBe(true)
    expect(shouldRemind(o, '2027-01-09')).toBe(false)
    expect(shouldRemind(o, '2027-01-14')).toBe(true)
    expect(shouldRemind({ ...o, lastRemindedFor: '2027-01-14' }, '2027-01-14')).toBe(false)
    expect(shouldRemind({ ...o, status: 'suggested' }, '2027-01-14')).toBe(false)
    expect(dueText('2027-01-15', '2027-01-14')).toBe('zítra')
    expect(dueText('2027-01-15', '2027-01-17')).toBe('po termínu 2 dny')
  })

  it('termíny ze smlouvy: konec a výpověď, u prodlužované jen výpověď', () => {
    expect(contractDeadlines({ validTo: '2027-12-31', noticeDays: 30, autoRenew: false }).map((d) => d.dueOn)).toEqual(['2027-12-31', '2027-12-01'])
    const renew = contractDeadlines({ validTo: '2027-12-31', noticeDays: 60, autoRenew: true })
    expect(renew).toHaveLength(1)
    expect(renew[0].title).toMatch(/prodlouží/)
    expect(contractDeadlines({ validTo: null, noticeDays: 30, autoRenew: false })).toEqual([])
  })

  it('návrhy od AI: bez termínu nic, měsíční dostane první termín od dneška, cizí článek zahodí', () => {
    const out = cleanSuggestions(
      {
        obligations: [
          { party: 'us', title: 'Měsíční report', detail: '', dueOn: '', monthlyDay: 5, articleKey: 'sluzby' },
          { party: 'client', title: 'Dodat texty', detail: 'do 10 dnů', dueOn: '2027-02-01', monthlyDay: null, articleKey: 'neni' },
          { party: 'us', title: 'Obecně spolupracovat', detail: '', dueOn: '', monthlyDay: null, articleKey: '' },
        ],
      },
      ['sluzby'],
      '2027-01-20',
    )
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ dueOn: '2027-02-05', recurrence: 'monthly', recurrenceDay: 5, articleKey: 'sluzby' })
    expect(out[1]).toMatchObject({ party: 'client', dueOn: '2027-02-01', articleKey: null })
    expect(phaseObligations([{ name: 'Návrh', dueDate: '2027-01-10' }, { name: 'Spuštění', dueDate: '2027-03-01' }], '2027-01-20')).toEqual([
      { title: 'Dodat etapu: Spuštění', dueOn: '2027-03-01' },
    ])
  })
})
