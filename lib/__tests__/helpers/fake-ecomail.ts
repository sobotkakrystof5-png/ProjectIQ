import { EcomailClient } from '@/lib/admin/newsletter/ecomail'

/**
 * Podvržený Ecomail pro testy (R-217). Tvary odpovědí podle docs.ecomail.cz
 * (openapi.json, 2026-12-24): kampaně nesou čas bez pásma, kontakty v UTC.
 */

export const ECOMAIL_KEY = 'ecomail-test-key-0123456789'

type Member = { status: 1 | 2 | 4 | 5; unsubscribed_at: string | null; custom_fields?: unknown; autoresponder?: boolean }
type LogRow = { id: number; event: string; email: string; url: string | null; occured_at: string }

export class FakeEcomail {
  lists: { id: number; name: string }[] = []
  members = new Map<string, Member>()
  campaigns: { id: number; title: string; subject: string; sent_at: string | null; recipients: number; archive_url: string }[] = []
  stats: Record<number, Record<string, number>> = {}
  log: Record<number, LogRow[]> = {}
  pipelines: { id: number; name: string; list_id: number }[] = []
  pipelineLog: Record<number, Record<string, unknown[]>> = {}
  webhook: string | null = null
  calls: string[] = []
  /** Stavový kód místo odpovědi, podle „METODA /cesta". */
  fail: Record<string, number> = {}

  readonly client = new EcomailClient(ECOMAIL_KEY, { fetch: (url, init) => this.handle(url, init), sleep: async () => {} })

  count(prefix: string): number {
    return this.calls.filter((c) => c.startsWith(prefix)).length
  }

  private async handle(raw: string, init: RequestInit): Promise<Response> {
    const url = new URL(raw)
    const method = init.method ?? 'GET'
    const path = url.pathname
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    this.calls.push(`${method} ${path}`)
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
    if ((init.headers as Record<string, string>).key !== ECOMAIL_KEY) return json({ message: 'Unauthorized' }, 401)
    for (const [key, status] of Object.entries(this.fail)) if (`${method} ${path}`.startsWith(key)) return json({ message: 'chyba' }, status)

    if (path === '/lists' && method === 'GET') return json(this.lists)
    if (path === '/lists' && method === 'POST') {
      const list = { id: this.lists.length + 7, name: String(body.name) }
      this.lists.push(list)
      return json(list)
    }
    if (path === '/account/settings/webhook') {
      if (method === 'POST') this.webhook = String(body.url)
      return json(method === 'POST' ? { success: true } : { webhook: { url: this.webhook } })
    }
    const list = /^\/lists\/(\d+)\/(\w+)$/.exec(path)
    if (list) {
      if (!this.lists.some((l) => l.id === Number(list[1]))) return json({ message: 'Not found' }, 404)
      if (list[2] === 'subscribe') {
        const data = body.subscriber_data as { email: string; status: number; custom_fields: unknown }
        const old = this.members.get(data.email)
        if (old && old.status === 2 && !body.resubscribe) return json({ email: data.email, already_subscribed: true })
        this.members.set(data.email, { status: 1, unsubscribed_at: null, custom_fields: data.custom_fields, autoresponder: body.trigger_autoresponders === true })
        return json({ email: data.email, already_subscribed: !!old })
      }
      if (list[2] === 'unsubscribe') {
        const m = this.members.get(String(body.email))
        if (!m) return json({ message: 'Not found' }, 404)
        Object.assign(m, { status: 2, unsubscribed_at: new Date().toISOString() })
        return json({ email: body.email, status: 2 })
      }
      const wanted = { unsubscribed: 2, bounced: 4, complained: 5 }[url.searchParams.get('status') ?? ''] ?? 1
      const rows = [...this.members].filter(([, m]) => m.status === wanted)
      return json({ current_page: 1, per_page: 1000, total: rows.length, data: rows.map(([email, m]) => ({ email, status: m.status, unsubscribed_at: m.unsubscribed_at })) })
    }
    const erase = /^\/subscribers\/(.+)\/delete$/.exec(path)
    if (erase) {
      const email = decodeURIComponent(erase[1])
      return this.members.delete(email) ? json({ deleted: true }) : json({ message: 'Not found' }, 404)
    }
    if (path === '/campaigns') return json(this.campaigns)
    const stats = /^\/campaigns\/(\d+)\/stats$/.exec(path)
    if (stats) return json({ stats: this.stats[Number(stats[1])] ?? {} })
    const log = /^\/campaigns\/(\d+)\/log$/.exec(path)
    if (log) {
      const rows = this.log[Number(log[1])] ?? []
      const page = Number(url.searchParams.get('page'))
      return json({ campaign_log: rows.slice((page - 1) * 100, page * 100), current_page: page, per_page: 100, total: rows.length, last_page: Math.max(1, Math.ceil(rows.length / 100)) })
    }
    if (path === '/pipelines') return json(this.pipelines)
    const pipe = /^\/pipelines\/(\d+)\/(stats|stats-detail)$/.exec(path)
    if (pipe) return json(pipe[2] === 'stats' ? { stats: { triggered: 3, send: 3, open: 2, click: 1 } } : { next_page_url: null, total: 1, per_page: 100, subscribers: this.pipelineLog[Number(pipe[1])] ?? {} })
    return json({ message: `neznámá cesta ${path}` }, 404)
  }
}
