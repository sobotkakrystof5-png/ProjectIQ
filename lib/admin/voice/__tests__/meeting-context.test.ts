import { describe, expect, it, vi } from 'vitest'
import {
  MEETING_PROMPT_HEAD_MAX,
  MEETING_PROMPT_PREVIOUS_MAX,
  buildMeetingPrompt,
  stripPromptEcho,
  tailWords,
} from '../meeting-context'
import { processMeetingTurn, type MeetingTurnPrompts } from '../meeting-turn'
import { transcribeVoice, meetingSttOptions, type SttResult } from '../stt'

// ZakazIQ Voice — schůzky (R-196): nápověda s lidmi, tématem a předchozími větami
// a pojistka proti větám opsaným z nápovědy. Bez sítě.

const terms = [
  { id: 't1', term: 'ZakazIQ', heardAs: ['zakaz iq'] },
  { id: 't2', term: 'Fakturoid', heardAs: [] },
]
const ctx = {
  people: ['Jana Horáková (Ateliér Horák)'],
  topic: 'Nový web pro ateliér',
  previous: 'Doménu ateliérhorák.cz převedeme k nám, stačí mi od vás autorizační kód. Dobře, ten vám pošlu.',
}

describe('nápověda pro přepis schůzky', () => {
  it('lidé, téma, výrazy a na konci poslední věty rozhovoru', () => {
    const p = buildMeetingPrompt(ctx, terms)
    expect(p).toBe(
      'Schůzka v češtině: Kryštof Sobotka (VIZEON), Jana Horáková (Ateliér Horák). Téma: Nový web pro ateliér. ' +
        'Výrazy: ZakazIQ, Fakturoid. Doménu ateliérhorák.cz převedeme k nám, stačí mi od vás autorizační kód. Dobře, ten vám pošlu.',
    )
  })

  it('bez kontextu jen úvod a slovník; úvod i rozhovor mají strop', () => {
    expect(buildMeetingPrompt({ people: [], topic: null, previous: '' }, [])).toBe('Schůzka v češtině: Kryštof Sobotka (VIZEON).')
    const many = Array.from({ length: 80 }, (_, i) => ({ id: String(i), term: `Výraz${i}`, heardAs: [] }))
    const long = buildMeetingPrompt({ people: [], topic: null, previous: 'slovo '.repeat(500) }, many)
    const head = long.slice(0, long.indexOf('. slovo') + 1)
    expect(head.length).toBeLessThanOrEqual(MEETING_PROMPT_HEAD_MAX)
    expect(long.length - head.length - 1).toBeLessThanOrEqual(MEETING_PROMPT_PREVIOUS_MAX)
  })

  it('jména bez skrytých znaků a zalomení; konec rozhovoru uříznutý na hranici slova', () => {
    const p = buildMeetingPrompt({ people: ['Jana​\nHoráková'], topic: 'Web‮', previous: '' }, [])
    expect(p).toBe('Schůzka v češtině: Kryštof Sobotka (VIZEON), Jana Horáková. Téma: Web.')
    expect(tailWords('jedna dva tři čtyři', 9)).toBe('čtyři')
  })
})

describe('věty opsané z nápovědy (G12 pro schůzky)', () => {
  const prompt = buildMeetingPrompt(ctx, terms)

  // Co `gpt-4o-transcribe` vrátil na čistém šumu s touhle nápovědou (test 2026-12-12).
  it.each([
    'Schůzka v češtině, Kryštof Sobotka (VIZEON) a Jana Horáková (Ateliér Horák).',
    'Doménu ateliérhorák.cz převedeme k nám, stačí mi od vás autorizační kód.',
    'Schůzka v češtině, Kryštof Sobotka (VIZEON) a Jana Horáková (Ateliér Horák). Výrazy: ZakazIQ, Fakturoid. Doménu atelierhorak.cz převedeme k nám, stačí mi od vás autorizační kód. Dobře, ten vám pošlu.',
    // Opsaná dlouhá věta a za ní krátká taky z nápovědy: opis je celý výstup.
    'Doménu atelierhorak.cz převedeme k nám, stačí mi od vás autorizační kód. Dobře, ten vám pošlu.',
  ])('zahodí: %s', (text) => {
    expect(stripPromptEcho(text, prompt).text).toBe('')
  })

  it('nová řeč zůstane, krátká opakovaná věta taky; opsaná věta navíc zmizí', () => {
    expect(stripPromptEcho('A kolik by stál ten e-shop navíc?', prompt)).toEqual({ text: 'A kolik by stál ten e-shop navíc?', echoed: 0 })
    expect(stripPromptEcho('Dobře, ten vám pošlu.', prompt).echoed).toBe(0)
    expect(stripPromptEcho('Super, díky. Doménu ateliérhorák.cz převedeme k nám, stačí mi od vás autorizační kód.', prompt)).toEqual({
      text: 'Super, díky.',
      echoed: 1,
    })
  })
})

const audio = new Blob([new Uint8Array(16)], { type: 'audio/mp4' })
const ok = (text: string, over: Partial<Extract<SttResult, { ok: true }>> = {}): SttResult => ({
  ok: true, provider: 'openai', model: 'gpt-4o-transcribe', text, segments: null, durationSec: 4, ms: 800, fallback: false, attempts: [], ...over,
})

describe('promluva ze schůzky s kontextem', () => {
  it('OpenAI dostane lidi a předchozí věty, Groq jen slovník', async () => {
    let seen: MeetingTurnPrompts | null = null
    const out = await processMeetingTurn({ audio, durationMs: 4000, speechMs: 3000 }, { terms, blocklist: [], context: ctx }, async (_a, prompts) => {
      seen = prompts
      return ok('A kolik by stál ten e-shop navíc?')
    })
    expect(out.status).toBe('ok')
    expect(seen!.openai).toContain('Jana Horáková (Ateliér Horák)')
    expect(seen!.openai).toContain('Dobře, ten vám pošlu.')
    expect(seen!.groq).toBe('Diktát v češtině. Výrazy: ZakazIQ, Fakturoid.')
  })

  it('opsanou větu z rozhovoru zahodí s vlastní pojistkou', async () => {
    const out = await processMeetingTurn({ audio, durationMs: 4000, speechMs: 1000 }, { terms, blocklist: [], context: ctx }, async (_a, prompts) =>
      ok('Doménu ateliérhorák.cz převedeme k nám, stačí mi od vás autorizační kód.', { prompt: prompts.openai }),
    )
    expect(out.status).toBe('blocked')
    expect(out.guards).toContain('context_echo')
  })
})

describe('přepis schůzky: model a nápověda podle poskytovatele', () => {
  it('výchozí gpt-4o-transcribe, záloha Groq whisper-large-v3; každý se svou nápovědou', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    vi.stubEnv('GROQ_API_KEY', 'gsk-test')
    vi.stubEnv('VOICE_MEETING_STT_PROVIDER', '')
    vi.stubEnv('VOICE_MEETING_STT_MODEL', '')
    const sent: { url: string; model: string; prompt: string }[] = []
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const form = init?.body as FormData
      sent.push({ url: String(url), model: String(form.get('model')), prompt: String(form.get('prompt')) })
      if (String(url).startsWith('https://api.openai.com/')) return new Response('chyba', { status: 500 })
      return new Response(JSON.stringify({ text: 'Dobrý den.', segments: [], duration: 2 }), { status: 200 })
    }) as unknown as typeof fetch
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = await transcribeVoice(audio, 'slovník', fetchImpl, { ...meetingSttOptions(), prompts: { openai: 's kontextem', groq: 'slovník' } })
    expect(sent).toEqual([
      { url: 'https://api.openai.com/v1/audio/transcriptions', model: 'gpt-4o-transcribe', prompt: 's kontextem' },
      { url: 'https://api.groq.com/openai/v1/audio/transcriptions', model: 'whisper-large-v3', prompt: 'slovník' },
    ])
    expect(res.ok && res.provider === 'groq' && res.fallback && res.prompt === 'slovník').toBe(true)

    vi.stubEnv('VOICE_MEETING_STT_PROVIDER', 'groq')
    vi.stubEnv('VOICE_MEETING_STT_MODEL', 'whisper-large-v3-turbo')
    expect(meetingSttOptions()).toEqual({ order: ['groq', 'openai'], models: { groq: 'whisper-large-v3-turbo', openai: 'gpt-4o-transcribe' } })
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
})
