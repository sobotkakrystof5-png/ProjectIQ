import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/admin/db', () => ({ adminDb: Object.assign(vi.fn(), { batch: vi.fn() }) }))

import { mapMeetingList } from '@/lib/admin/meetings/service'

const event = {
  id: 'e1',
  title: 'Schůze ohledně webu - Baringotka',
  starts_at: '2026-12-03T16:00:00Z',
  ends_at: '2026-12-03T16:45:00Z',
  meet_url: 'https://meet.google.com/abc-defg-hij',
}

function guest(name: string | null) {
  return {
    id: 'g1',
    event_id: 'e1',
    contact_id: null,
    name,
    email: 'klientka@example.com',
    phone: null,
    invite_status: 'sent',
    invite_sent_at: null,
    attendance: 'pending',
    attendance_at: null,
    attendance_note: null,
    removed_at: null,
  }
}

describe('jméno hosta ve schůzce', () => {
  it('název schůzky jako jméno hosta se nepoužije (data z migrace 162)', () => {
    const [m] = mapMeetingList([[event], [guest('  schůze ohledně  webu - baringotka ')]])
    expect(m.guests[0].name).toBeNull()
    expect(m.guests[0].email).toBe('klientka@example.com')
  })

  it('skutečné jméno zůstane', () => {
    const [m] = mapMeetingList([[event], [guest('Marie Nováková')]])
    expect(m.guests[0].name).toBe('Marie Nováková')
  })
})
