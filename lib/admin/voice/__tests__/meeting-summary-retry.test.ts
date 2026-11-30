import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Shrnutí schůzky (R-151, R-166): při selhání modelu server zkusí ještě jednou lehčím pokusem.
const parse = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { parse }
  },
}))

const { summarizeMeeting } = await import('../meeting-summary')

const usage = { input_tokens: 1000, output_tokens: 200 }
const parsed = {
  title: 'Web pro Ateliér',
  summary: 'Domluvili jsme web.',
  agreements: [{ text: 'Domluvili jsme web.', quote: 'Dobrý den' }],
  my_steps: [],
  client_steps: [],
  open_questions: [],
  internal_notes: [],
}

describe('shrnutí schůzky: druhý pokus', () => {
  beforeEach(() => {
    parse.mockReset()
    vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('po stropu tokenů zkusí znovu s nižším effort a uspěje', async () => {
    parse
      .mockResolvedValueOnce({ stop_reason: 'max_tokens', usage, parsed_output: null })
      .mockResolvedValueOnce({ stop_reason: 'end_turn', usage, parsed_output: parsed })
    const res = await summarizeMeeting('Kryštof: Dobrý den.', '2026-11-30T10:00:00Z')
    expect(res.ok).toBe(true)
    expect(parse).toHaveBeenCalledTimes(2)
    expect(parse.mock.calls[0][0].output_config.effort).toBe('medium')
    expect(parse.mock.calls[1][0].output_config.effort).toBe('low')
    expect(parse.mock.calls[1][0].max_tokens).toBeGreaterThan(parse.mock.calls[0][0].max_tokens)
    // Cena obou pokusů se sečte.
    if (res.ok) expect(res.costUsd).toBeGreaterThan(0)
  })

  it('výjimka v prvním pokusu: druhý pokus to zachrání', async () => {
    parse.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ stop_reason: 'end_turn', usage, parsed_output: parsed })
    const res = await summarizeMeeting('Kryštof: Dobrý den.', '2026-11-30T10:00:00Z')
    expect(res.ok).toBe(true)
    expect(parse).toHaveBeenCalledTimes(2)
  })

  it('dvakrát neplatný výstup = FAILED, víc pokusů není', async () => {
    parse.mockResolvedValue({ stop_reason: 'end_turn', usage, parsed_output: null })
    const res = await summarizeMeeting('Kryštof: Dobrý den.', '2026-11-30T10:00:00Z')
    expect(res).toEqual({ ok: false, code: 'FAILED' })
    expect(parse).toHaveBeenCalledTimes(2)
  })

  it('odmítnutí se neopakuje', async () => {
    parse.mockResolvedValue({ stop_reason: 'refusal', usage, parsed_output: null })
    const res = await summarizeMeeting('Kryštof: Dobrý den.', '2026-11-30T10:00:00Z')
    expect(res).toEqual({ ok: false, code: 'REFUSED' })
    expect(parse).toHaveBeenCalledTimes(1)
  })

  it('prázdný přepis model vůbec nevolá', async () => {
    const res = await summarizeMeeting('   ', '2026-11-30T10:00:00Z')
    expect(res).toEqual({ ok: false, code: 'EMPTY' })
    expect(parse).not.toHaveBeenCalled()
  })
})
