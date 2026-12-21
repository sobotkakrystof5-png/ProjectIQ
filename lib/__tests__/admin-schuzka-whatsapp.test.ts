import { describe, expect, it } from 'vitest'
import {
  WHATSAPP_KINDS,
  WHATSAPP_TEMPLATES,
  whatsappApiParams,
  suggestedWhatsappKind,
  whatsappMeetingHref,
  whatsappMessage,
} from '@/lib/admin/meetings/whatsapp'
import { sendWhatsappTemplate, whatsappErrorMessage } from '@/lib/admin/whatsapp-api'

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
    expect(text).toContain('děkuji za domluvu. Schůzku máme ve středu 23. prosince v 15:00 přes Google Meet.')
    expect(text).toContain(`Připojíte se tady: ${MEET}`)
    expect(text).toContain('Účast mi prosím potvrďte tady: https://www.zakaziq.cz/schuzka/tok')
    expect(text.endsWith('Kryštof Sobotka, VIZEON')).toBe(true)
  })

  it('připomínka říká „zítra" a bez odkazu na účast nabídne napsat', () => {
    const text = whatsappMessage('h24', { startsAt: '2026-12-22T09:00:00Z', meetUrl: MEET }, NOW)
    expect(text).toContain('připomínám naši schůzku zítra v 10:00 přes Google Meet.')
    expect(text).toContain('Kdyby vám čas nevyhovoval, napište mi a domluvíme jiný.')
  })

  it('pozvánka bez odkazu na účast: ručně bez toho řádku, přes API nejde', () => {
    const m = { startsAt: '2026-12-23T14:00:00Z', meetUrl: MEET }
    const text = whatsappMessage('invite', m, NOW)
    expect(text).not.toContain('Účast')
    expect(text).not.toContain('{{')
    expect(text).not.toMatch(/\n\n\n/)
    expect(whatsappApiParams('invite', m, NOW)).toBeNull()
  })

  it('každá šablona: proměnné z API dají přesně ten text, který ukazuje náhled', () => {
    const m = { startsAt: '2026-12-23T14:00:00Z', meetUrl: MEET, attendanceUrl: 'https://www.zakaziq.cz/schuzka/t' }
    for (const kind of WHATSAPP_KINDS) {
      const params = whatsappApiParams(kind, m, NOW)
      expect(params, kind).not.toBeNull()
      const filled = WHATSAPP_TEMPLATES[kind].body.replace(/\{\{(\d+)\}\}/g, (_, n) => params![Number(n) - 1])
      expect(filled, kind).toBe(whatsappMessage(kind, m, NOW))
      const count = new Set(WHATSAPP_TEMPLATES[kind].body.match(/\{\{\d+\}\}/g)).size
      expect(params!.length, kind).toBe(count)
      // Meta: proměnná nesmí být na začátku ani na konci těla, tělo do 1024 znaků.
      expect(WHATSAPP_TEMPLATES[kind].body.trim().startsWith('{{'), kind).toBe(false)
      expect(WHATSAPP_TEMPLATES[kind].body.trim().endsWith('}}'), kind).toBe(false)
      expect(WHATSAPP_TEMPLATES[kind].body.length, kind).toBeLessThan(1024)
    }
  })

  it('„Začínáme" počítá minuty', () => {
    const text = whatsappMessage('soon', { startsAt: '2026-12-21T09:10:00Z', meetUrl: MEET }, NOW)
    expect(text).toContain('naše schůzka začíná za 10 minut.')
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

describe('Odeslání přes WhatsApp Business API (R-209)', () => {
  const config = { token: 'tajny-token', phoneNumberId: '123456789012345', appSecret: 'tajemstvi' }

  it('pošle šablonu v češtině na číslo bez plus a s proměnnými v těle', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.ABC' }] }), { status: 200 })
    }) as unknown as typeof fetch
    const res = await sendWhatsappTemplate(
      { to: '+420777123456', template: 'schuzka_pripominka', params: ['zítra v 10:00', MEET] },
      { config, fetchImpl },
    )
    expect(res).toEqual({ ok: true, id: 'wamid.ABC' })
    const { url, init } = calls[0]
    expect(url).toMatch(/^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/123456789012345\/messages\?appsecret_proof=[0-9a-f]{64}$/)
    expect(url).not.toContain('tajny-token')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tajny-token')
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({
      messaging_product: 'whatsapp',
      to: '420777123456',
      type: 'template',
      template: {
        name: 'schuzka_pripominka',
        language: { code: 'cs' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: 'zítra v 10:00' }, { type: 'text', text: MEET }] }],
      },
    })
  })

  it('chyby Mety jako česká věta bez tokenu', async () => {
    const reply = (status: number, code: number) =>
      (async () => new Response(JSON.stringify({ error: { code, message: 'x tajny-token' } }), { status })) as unknown as typeof fetch
    const send = (fetchImpl: typeof fetch) =>
      sendWhatsappTemplate({ to: '+420777123456', template: 'schuzka_pozvanka', params: ['a', 'b', 'c'] }, { config, fetchImpl })
    expect(await send(reply(404, 132001))).toEqual({ ok: false, error: 'Šablona „schuzka_pozvanka" v Metě není, nebo ještě není schválená.' })
    expect(await send(reply(400, 131026))).toMatchObject({ ok: false, error: expect.stringContaining('nedoručí') })
    expect(await send(reply(401, 190))).toMatchObject({ ok: false, error: expect.stringContaining('token') })
    expect(whatsappErrorMessage(500, null, 'x')).toBe('WhatsApp zprávu neposlal (500)')
    const failing = (async () => {
      throw new Error('síť')
    }) as unknown as typeof fetch
    expect(await send(failing)).toEqual({ ok: false, error: 'Meta neodpověděla. Zkuste to prosím znovu.' })
  })

  it('bez nastavení nebo se špatným číslem nic neposílá', async () => {
    const fetchImpl = (async () => {
      throw new Error('nemělo se volat')
    }) as unknown as typeof fetch
    expect(await sendWhatsappTemplate({ to: '+420777123456', template: 't', params: ['a'] }, { config: null, fetchImpl })).toEqual({
      ok: false,
      error: 'WhatsApp API není nastavené.',
    })
    expect(await sendWhatsappTemplate({ to: '777123456', template: 't', params: ['a'] }, { config, fetchImpl })).toEqual({
      ok: false,
      error: 'Telefon nejde přečíst.',
    })
  })
})
