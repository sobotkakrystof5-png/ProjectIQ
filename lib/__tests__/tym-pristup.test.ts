import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({}) }))
vi.mock('@/lib/team/db', () => ({ teamSystem: async () => [] }))

import { decideTeamState, teamRedirectFor, type TeamIdentity } from '@/lib/team/context'
import { hasTeamMarker } from '@/lib/team/marker'
import { safeTeamNext, teamProxyDecision, type ProxySession } from '@/lib/team/paths'

/**
 * Tým TM02 (R-214): kdo smí do /tym a kdo z týmu nesmí jinam. Proxy rozhoduje
 * podle session a značky v app_metadata, stránky a akce podle členství
 * v databázi a druhého faktoru (requireTeam).
 */

const anon: ProxySession = { userId: null, admin: false, team: false }
const admin: ProxySession = { userId: 'admin-1', admin: true, team: false }
const client: ProxySession = { userId: 'client-1', admin: false, team: false }
const teamer: ProxySession = { userId: 'team-1', admin: false, team: true }

describe('proxy: /tym', () => {
  it('bez přihlášení na přihlášení s návratem', () => {
    expect(teamProxyDecision('/tym/zakazky', '?x=1', anon)).toEqual({ redirect: '/tym/prihlaseni?next=%2Ftym%2Fzakazky%3Fx%3D1' })
  })
  it('veřejné stránky pustí i bez přihlášení', () => {
    for (const p of ['/tym/prihlaseni', '/tym/pozvanka/abc', '/tym/zapomenute-heslo', '/tym/auth/potvrzeni', '/tym/bez-pristupu']) {
      expect(teamProxyDecision(p, '', anon), p).toBeNull()
    }
  })
  it('admin do /tym nesmí', () => {
    expect(teamProxyDecision('/tym', '', admin)).toEqual({ redirect: '/dashboard' })
    expect(teamProxyDecision('/tym/profil', '', admin)).toEqual({ redirect: '/dashboard' })
  })
  it('klienta proxy pustí a odmítne ho až requireTeam (není v týmu)', () => {
    expect(teamProxyDecision('/tym', '', client)).toBeNull()
  })
  it('člověk z týmu do /tym smí', () => {
    expect(teamProxyDecision('/tym/zakazky/abc', '', teamer)).toBeNull()
  })
  it('/tymx není /tym', () => {
    expect(teamProxyDecision('/tymx', '', anon)).toBeNull()
  })
})

describe('proxy: člověk z týmu jinde', () => {
  it('klientský prostor a Workspace ho vrátí do /tym, API dá 403', () => {
    expect(teamProxyDecision('/klient', '', teamer)).toEqual({ redirect: '/tym' })
    expect(teamProxyDecision('/klient/projekt/1', '', teamer)).toEqual({ redirect: '/tym' })
    expect(teamProxyDecision('/w/salon', '', teamer)).toEqual({ redirect: '/tym' })
    expect(teamProxyDecision('/api/ws/salon/zmeny', '', teamer)).toEqual({ status: 403 })
  })
  it('klienta ani admina do jeho prostoru nezastaví', () => {
    expect(teamProxyDecision('/klient', '', client)).toBeNull()
    expect(teamProxyDecision('/w/salon', '', admin)).toBeNull()
    expect(teamProxyDecision('/klient', '', { ...admin, team: true })).toBeNull()
  })
  it('/dashboard tady neřeší (hlídá ho admin proxy)', () => {
    expect(teamProxyDecision('/dashboard', '', teamer)).toBeNull()
  })
})

describe('značka týmu v tokenu', () => {
  it('jen app_metadata, ne user_metadata', () => {
    expect(hasTeamMarker({ app_metadata: { zakaziq_team: true } })).toBe(true)
    expect(hasTeamMarker({ user_metadata: { zakaziq_team: true } })).toBe(false)
    expect(hasTeamMarker({ app_metadata: { zakaziq_team: 'true' } })).toBe(false)
    expect(hasTeamMarker(null)).toBe(false)
  })
})

const identity = (over: Partial<TeamIdentity> = {}): TeamIdentity => ({
  userId: 'u1',
  email: 'petr@example.cz',
  aal: 'aal2',
  admin: false,
  tooOld: false,
  ...over,
})
const member = { memberId: 'aaaaaaaa-0000-4000-8000-000000000a01', name: 'Petr Novák', chatName: null }

describe('requireTeam: stav přihlášení', () => {
  it('bez session na přihlášení', () => {
    const s = decideTeamState(null, null)
    expect(s.kind).toBe('anon')
    expect(teamRedirectFor(s, '/tym/zakazky')).toBe('/tym/prihlaseni?next=%2Ftym%2Fzakazky')
  })
  it('admin na /dashboard dřív, než se hledá člověk', () => {
    expect(teamRedirectFor(decideTeamState(identity({ admin: true }), member))).toBe('/dashboard')
  })
  it('stará session na přihlášení', () => {
    expect(decideTeamState(identity({ tooOld: true }), member).kind).toBe('expired')
  })
  it('vypnutý nebo cizí účet (member_lookup nic nenajde) na „bez přístupu"', () => {
    const s = decideTeamState(identity(), null)
    expect(s.kind).toBe('no-member')
    expect(teamRedirectFor(s, '/tym')).toBe('/tym/bez-pristupu')
  })
  it('bez druhého faktoru jen na ověření, i když je v týmu', () => {
    const s = decideTeamState(identity({ aal: 'aal1' }), member)
    expect(s.kind).toBe('needs-mfa')
    expect(teamRedirectFor(s, '/tym/profil')).toBe('/tym/overeni?next=%2Ftym%2Fprofil')
  })
  it('člen s aal2 smí dál a id člověka bere z databáze', () => {
    const s = decideTeamState(identity(), member)
    expect(s.kind).toBe('ok')
    expect(teamRedirectFor(s)).toBeNull()
    if (s.kind === 'ok') expect(s.ctx).toMatchObject({ memberId: member.memberId, email: 'petr@example.cz' })
  })
})

describe('návrat po přihlášení', () => {
  it('jen cesty uvnitř /tym', () => {
    expect(safeTeamNext('/tym/zakazky/1')).toBe('/tym/zakazky/1')
    expect(safeTeamNext('/dashboard')).toBe('/tym')
    expect(safeTeamNext('https://zly.cz')).toBe('/tym')
    expect(safeTeamNext('/tym//zly.cz')).toBe('/tym')
    expect(safeTeamNext('/tym\\zly')).toBe('/tym')
    expect(safeTeamNext('/tymx')).toBe('/tym')
    expect(safeTeamNext(undefined)).toBe('/tym')
  })
})
