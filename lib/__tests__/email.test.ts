import { describe, it, expect, beforeEach } from 'vitest'
import { sendBrandedEmail } from '../email'

describe('sendBrandedEmail', () => {
  beforeEach(() => {
    delete process.env.VIZEON_RESEND_API_KEY
  })

  it('bez klíče Resendu nic neodejde a vrátí false', async () => {
    const result = await sendBrandedEmail({
      to: 'klient@example.com',
      subject: 'Test',
      heading: 'Test',
      intro: 'Test',
      fields: [{ label: 'Stav', value: 'Nová' }],
    })
    expect(result).toBe(false)
  })
})
