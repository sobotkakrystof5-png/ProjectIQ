/**
 * Podvržená Graph API Mety pro testy Reklam (R-206, RK05). Tvar odpovědí
 * podle skutečného účtu Vizeon (podpořený příspěvek z Instagramu, 2026-12-20):
 * rozpočty v haléřích jako řetězec, útrata v korunách jako řetězec, výsledky
 * v poli `actions`, náhled kreativy na `*.fbcdn.net`.
 */

export const META_ACCOUNT = '1072376125477100'
export const META_TOKEN = 'EAAtesttoken1234567890abcdefghij'
export const META_SECRET = 'tajny-klic-aplikace'

type Json = Record<string, unknown>

export interface FakeGraphCall {
  url: URL
  auth: string | null
}

export interface FakeGraphOptions {
  /** Kolikrát vrátit limit Mety (kód 17) před úspěchem. */
  rateLimitTimes?: number
  /** Vrátit chybu tokenu (kód 190) na všechno. */
  expiredToken?: boolean
  /** Kampaně na dvou stránkách (stránkování). */
  paginateCampaigns?: boolean
  /** Denní řádky insights: dny, pro které má reklama čísla. */
  days?: string[]
  /** Spend za den (Kč, řetězec jako od Mety). */
  spendPerDay?: string
  /** Seznam účtů pro `/me/adaccounts`. */
  accounts?: Json[]
}

const ad = {
  id: '52611799416725',
  name: 'Instagram post: Kuba otevírá zabouchnuté dveře...',
  adset_id: '52611799353325',
  status: 'ACTIVE',
  effective_status: 'ACTIVE',
  creative: {
    id: '1258928173115024',
    object_type: 'VIDEO',
    title: '',
    body: 'Kuba otevírá zabouchnuté dveře poctivě.',
    video_id: '1500882075187183',
    thumbnail_url: 'https://scontent-iad3-2.xx.fbcdn.net/v/t15.5256-10/maly.jpg?stp=p64x64',
    call_to_action_type: 'LEARN_MORE',
  },
}

export function fakeMetaGraph(options: FakeGraphOptions = {}) {
  const calls: FakeGraphCall[] = []
  let rateLimited = 0
  const json = (body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  const fetchImpl = async (input: string, init: RequestInit): Promise<Response> => {
    const url = new URL(input)
    const headers = new Headers(init.headers)
    calls.push({ url, auth: headers.get('authorization') })
    if (options.expiredToken) {
      return json({ error: { message: 'Error validating access token: Session has expired', type: 'OAuthException', code: 190 } }, 400)
    }
    if (options.rateLimitTimes && rateLimited < options.rateLimitTimes) {
      rateLimited++
      return json({ error: { message: 'User request limit reached', code: 17, is_transient: true } }, 400)
    }
    const path = url.pathname.replace(/^\/v\d+\.\d+\/?/, '')

    if (path === 'me/adaccounts') {
      return json({
        data: options.accounts ?? [
          { id: `act_${META_ACCOUNT}`, account_id: META_ACCOUNT, name: 'Vizeon', currency: 'CZK', timezone_name: 'Europe/Prague', account_status: 1, business: { name: 'Vizeon', id: '1' } },
          { id: 'act_2235452130197205', account_id: '2235452130197205', name: 'Kryštof Sobotka', currency: 'CZK', timezone_name: 'Europe/Prague', account_status: 1 },
        ],
      })
    }
    if (path === `act_${META_ACCOUNT}`) {
      return json({ id: `act_${META_ACCOUNT}`, account_id: META_ACCOUNT, name: 'Vizeon', currency: 'CZK', timezone_name: 'Europe/Prague' })
    }
    if (path === `act_${META_ACCOUNT}/campaigns`) {
      const first = {
        id: '52611799349925',
        name: 'Instagram post: Kuba otevírá zabouchnuté dveře...',
        objective: 'LINK_CLICKS',
        status: 'ACTIVE',
        effective_status: 'ACTIVE',
        lifetime_budget: '5500',
        start_time: '2026-11-06T10:00:00+0100',
        created_time: '2026-11-06T09:58:00+0100',
      }
      const second = { id: '52611799349999', name: 'Druhá kampaň', objective: 'OUTCOME_LEADS', status: 'PAUSED', effective_status: 'PAUSED', daily_budget: '15000' }
      if (options.paginateCampaigns && url.searchParams.get('after') !== 'c2') {
        return json({ data: [first], paging: { cursors: { after: 'c2' }, next: `https://graph.facebook.com/v24.0/act_${META_ACCOUNT}/campaigns?after=c2&access_token=${META_TOKEN}&limit=200` } })
      }
      return json({ data: options.paginateCampaigns ? [second] : [first] })
    }
    if (path === `act_${META_ACCOUNT}/adsets`) {
      return json({
        data: [
          {
            id: '52611799353325',
            name: 'Sada příspěvku',
            campaign_id: '52611799349925',
            status: 'ACTIVE',
            effective_status: 'ACTIVE',
            optimization_goal: 'LINK_CLICKS',
            targeting: { age_min: 25, age_max: 55, geo_locations: { countries: ['CZ'] }, publisher_platforms: ['instagram'] },
          },
        ],
      })
    }
    if (path === `act_${META_ACCOUNT}/ads`) return json({ data: [ad] })
    if (path === '' && url.searchParams.get('ids')) {
      return json({ '1258928173115024': { id: '1258928173115024', thumbnail_url: 'https://scontent-iad3-2.xx.fbcdn.net/v/t15.5256-10/velky.jpg?stp=p600x600' } })
    }
    if (path === `act_${META_ACCOUNT}/insights`) {
      const level = url.searchParams.get('level')
      if (url.searchParams.get('fields') === 'ad_id,frequency') return json({ data: [{ ad_id: ad.id, frequency: '3.912' }] })
      const days = options.days ?? ['2026-12-18', '2026-12-19']
      const spend = options.spendPerDay ?? '27.50'
      const rows = days.map((day) => ({
        campaign_id: '52611799349925',
        adset_id: '52611799353325',
        ad_id: ad.id,
        date_start: day,
        date_stop: day,
        objective: 'LINK_CLICKS',
        optimization_goal: 'LINK_CLICKS',
        spend,
        impressions: '310',
        reach: '280',
        clicks: '20',
        inline_link_clicks: '16',
        frequency: '1.107143',
        actions: [
          { action_type: 'link_click', value: '16' },
          { action_type: 'post_engagement', value: '25' },
          ...(level === 'ad' ? [{ action_type: 'lead', value: '1' }] : []),
        ],
      }))
      return json({ data: rows })
    }
    return json({ error: { message: `Unknown path ${path}`, code: 100 } }, 400)
  }
  return { fetch: fetchImpl, calls }
}
