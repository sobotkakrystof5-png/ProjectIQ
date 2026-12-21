import type { Metadata } from 'next'
import Link from 'next/link'
import { ScrollText } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { EmptyState } from '@/components/ws/brand'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/admin/card'
import { NewContractButton, type NewContractSource } from '@/components/admin/contracts/new-contract-dialog'
import { ImportContractButton } from '@/components/admin/contracts/import-contract-button'
import { requireAdminPage } from '@/lib/auth'
import { listContracts } from '@/lib/admin/contracts/store'
import {
  ARCHIVE_VIEWS,
  ARCHIVE_VIEW_LABELS,
  KIND_LABELS,
  STATUS_LABELS,
  formatCzDate,
  isContractKind,
  isTemplateKind,
  parseArchiveView,
  type ContractKind,
} from '@/lib/admin/contracts/model'
import { CONTRACT_STATUS_TONE, toneVariant } from '@/lib/admin-status'
import { inputClass } from '@/components/ui/input'
import { cn } from '@/lib/ws/utils'

export const metadata: Metadata = { title: 'Smlouvy' }
export const dynamic = 'force-dynamic'

/**
 * Smlouvy (R-205): archiv platných, končících, konceptů a neplatných smluv,
 * hledání v textu, nová smlouva. „Připravit smlouvu“ z nabídky, zakázky
 * nebo kontaktu sem vede s `?nova=1&nabidka=…` a dialog se rovnou otevře.
 */

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const uuid = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null)

const BASE = '/dashboard/smlouvy'

/** Vybraný klient nebo zakázka bez smlouvy v nabídce není — přidá se, ať výběr nezmizí. */
function withSelected(options: { id: string; name: string }[], id: string | null, label: string) {
  if (!id || options.some((o) => o.id === id)) return options
  return [{ id, name: label }, ...options]
}

function validity(from: string | null, to: string | null, autoRenew: boolean): string {
  if (!from && !to) return '—'
  const f = from ? formatCzDate(from) : '…'
  const t = to ? formatCzDate(to) : autoRenew ? 'prodlužuje se' : 'neurčito'
  return `${f} – ${t}`
}

export default async function ContractsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdminPage()
  const params = await searchParams
  const view = parseArchiveView(one(params.pohled))
  const kindParam = one(params.druh)
  const kind: ContractKind | null = isContractKind(kindParam) ? kindParam : null
  const query = (one(params.q) ?? '').slice(0, 100)
  // Klient a zakázka zužují archiv a zároveň předvyplní novou smlouvu
  // („Připravit smlouvu“ z karty zakázky nebo kontaktu sem vede s nimi).
  const contactId = uuid(one(params.kontakt))
  const projectId = uuid(one(params.zakazka))
  const list = await listContracts({ view, kind, query, contactId, projectId })
  const filtered = Boolean(query || kind || contactId || projectId || view !== 'vse')
  const clientOptions = withSelected(list.options.clients, contactId, 'Vybraný klient')
  const projectOptions = withSelected(list.options.projects, projectId, 'Vybraná zakázka')

  const source: NewContractSource = {
    offerId: uuid(one(params.nabidka)),
    projectId,
    contactId,
  }
  source.label = source.offerId ? 'přijaté nabídky' : source.projectId ? 'zakázky' : source.contactId ? 'kontaktu' : null
  const openNew = one(params.nova) === '1'
  const druhNove = one(params.typ)
  const defaultKind = isTemplateKind(druhNove) ? druhNove : 'dilo'

  const href = (next: Partial<{ pohled: string; druh: string | null; q: string }>) => {
    const sp = new URLSearchParams()
    const p = next.pohled ?? view
    if (p !== 'vse') sp.set('pohled', p)
    const d = next.druh === undefined ? kind : next.druh
    if (d) sp.set('druh', d)
    const qq = next.q ?? query
    if (qq) sp.set('q', qq)
    if (contactId) sp.set('kontakt', contactId)
    if (projectId) sp.set('zakazka', projectId)
    const s = sp.toString()
    return s ? `${BASE}?${s}` : BASE
  }

  return (
    <PageShell width="default">
      <PageHeader
        title="Smlouvy"
        subtitle="Smlouvy podle vašich Pravidel: vyplnit, upravit, podepsat a hlídat termíny."
        subtitleFont="sans"
        action={
          list.available ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`${BASE}/pravidla`}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-navy-200 px-4 text-sm font-medium text-ink hover:bg-navy-50"
              >
                <ScrollText size={16} strokeWidth={1.5} aria-hidden />
                Pravidla
              </Link>
              <ImportContractButton contactId={source.contactId} projectId={source.projectId} />
              <NewContractButton source={source} defaultKind={defaultKind} defaultOpen={openNew} />
            </div>
          ) : undefined
        }
      />

      {!list.available ? (
        <EmptyState
          size="large"
          title="Smlouvy čekají na nastavení"
          description="V databázi chybí tabulky smluv (migrace 190). Po jejím spuštění tu půjde smlouvy připravovat, podepisovat a hlídat."
        />
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <PillNav
              label="Pohledy na smlouvy"
              items={ARCHIVE_VIEWS.map((v) => ({
                key: v,
                label: ARCHIVE_VIEW_LABELS[v],
                href: href({ pohled: v }),
                active: v === view,
                count: list.counts[v],
              }))}
            />
            <form action={BASE} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              {view !== 'vse' && <input type="hidden" name="pohled" value={view} />}
              <label className="sr-only" htmlFor="contract-search">
                Hledat ve smlouvách
              </label>
              <input
                id="contract-search"
                name="q"
                defaultValue={query}
                placeholder="Hledat podle názvu, klienta, čísla nebo textu"
                className={cn(inputClass, 'sm:max-w-sm')}
              />
              <label className="sr-only" htmlFor="contract-kind">
                Druh
              </label>
              <select id="contract-kind" name="druh" defaultValue={kind ?? ''} className={cn(inputClass, 'sm:w-56')}>
                <option value="">Všechny druhy</option>
                {(Object.keys(KIND_LABELS) as ContractKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
              {clientOptions.length > 0 && (
                <>
                  <label className="sr-only" htmlFor="contract-client">
                    Klient
                  </label>
                  <select id="contract-client" name="kontakt" defaultValue={contactId ?? ''} className={cn(inputClass, 'sm:w-56')}>
                    <option value="">Všichni klienti</option>
                    {clientOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {projectOptions.length > 0 && (
                <>
                  <label className="sr-only" htmlFor="contract-project">
                    Zakázka
                  </label>
                  <select id="contract-project" name="zakazka" defaultValue={projectId ?? ''} className={cn(inputClass, 'sm:w-56')}>
                    <option value="">Všechny zakázky</option>
                    {projectOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-navy-200 px-4 text-sm font-medium text-ink hover:bg-navy-50">
                Hledat
              </button>
            </form>
          </div>

          {list.items.length === 0 ? (
            <EmptyState
              title={filtered ? 'Nic takového tu není' : 'Zatím žádná smlouva'}
              description={
                filtered
                  ? 'Zkuste jiný pohled nebo hledání.'
                  : 'Připravte první smlouvu tlačítkem Nová smlouva, nebo z přijaté nabídky a ze zakázky. Než začnete, vyplňte Pravidla: AI z nich bere platby, záruku a další podmínky.'
              }
              action={
                filtered ? (
                  <Link href={BASE} className="text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
                    Zobrazit všechny smlouvy
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <Card className="p-0 sm:p-0">
              <ul className="divide-y divide-navy-100">
                {list.items.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`${BASE}/${c.id}`}
                      className="flex min-h-11 flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-navy-50 sm:flex-row sm:items-center sm:gap-4 sm:px-6"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-ink">{c.title}</p>
                        <p className="truncate text-sm text-quiet">
                          {KIND_LABELS[c.kind]}
                          {c.counterpartyName ? ` · ${c.counterpartyName}` : ''}
                          {c.number ? ` · ${c.number}` : ''}
                          {c.source === 'uploaded' ? ' · nahraná' : ''}
                          {c.parentId ? ' · dodatek' : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="font-num text-xs text-quiet">{validity(c.validFrom, c.validTo, c.autoRenew)}</span>
                        <Badge variant={toneVariant(CONTRACT_STATUS_TONE[c.status])}>{STATUS_LABELS[c.status]}</Badge>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </PageShell>
  )
}
