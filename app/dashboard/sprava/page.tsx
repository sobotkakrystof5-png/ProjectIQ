import type { Metadata } from 'next'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { EmptyState } from '@/components/ws/brand'
import { SitesList } from '@/components/admin/sites/sites-list'
import { inputClass } from '@/components/ui/input'
import { requireAdminPage } from '@/lib/auth'
import { getPragueTodayISO } from '@/lib/prague-time'
import { listSites } from '@/lib/admin/sites/queries'
import { isReportsReady, readyDraftIds } from '@/lib/admin/sites/reports'
import { periodName, previousPeriod } from '@/lib/admin/sites/report-model'
import { Card } from '@/components/admin/card'
import { SendAllReportsButton } from '@/components/admin/sites/reports-panel'
import { SITE_VIEWS, SITE_VIEW_LABEL, parseSiteView } from '@/lib/admin/sites/model'
import { cn } from '@/lib/ws/utils'

export const metadata: Metadata = { title: 'Správa webů' }
export const dynamic = 'force-dynamic'

/**
 * Správa webů (R-210, SW01): weby, o které se stará, oddělené od rozpracovaných
 * i dokončených zakázek. U každého klient, tarif, práce v měsíci a poslední faktura.
 */

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const BASE = '/dashboard/sprava'

export default async function SitesPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdminPage()
  const params = await searchParams
  const view = parseSiteView(one(params.pohled))
  const query = (one(params.q) ?? '').slice(0, 100)
  const screen = await listSites({ view, query })
  const period = previousPeriod(getPragueTodayISO())
  // Koncepty měsíčních zpráv (R-213), které jde poslat hned. Bez migrace 194 nic.
  const ready = screen.available && (await isReportsReady()) ? await readyDraftIds(period) : []

  const href = (next: Partial<{ pohled: string; q: string }>) => {
    const sp = new URLSearchParams()
    const p = next.pohled ?? view
    if (p !== 'vse') sp.set('pohled', p)
    const qq = next.q ?? query
    if (qq) sp.set('q', qq)
    const s = sp.toString()
    return s ? `${BASE}?${s}` : BASE
  }

  return (
    <PageShell width="default">
      <PageHeader
        title="Správa webů"
        subtitle="Weby, o které se staráte: tarif, co jste udělali tento měsíc a platby."
        subtitleFont="sans"
        action={
          screen.available ? (
            <Link
              href={`${BASE}/novy`}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-navy-700 px-5 text-[15px] font-semibold text-white hover:bg-navy-800"
            >
              <Plus size={16} strokeWidth={1.5} aria-hidden />
              Přidat web
            </Link>
          ) : undefined
        }
      />

      {!screen.available ? (
        <EmptyState
          size="large"
          title="Správa webů čeká na nastavení"
          description="V databázi chybí tabulky Správy webů (migrace 192 a 193). Po jejím spuštění tu uvidíte weby, o které se staráte."
        />
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <PillNav
              label="Pohledy na weby"
              items={SITE_VIEWS.map((v) => ({
                key: v,
                label: SITE_VIEW_LABEL[v],
                href: href({ pohled: v }),
                active: v === view,
                count: screen.counts[v],
              }))}
            />
            <form action={BASE} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {view !== 'vse' && <input type="hidden" name="pohled" value={view} />}
              <label className="sr-only" htmlFor="site-search">
                Hledat web nebo klienta
              </label>
              <input
                id="site-search"
                name="q"
                defaultValue={query}
                placeholder="Hledat podle webu nebo klienta"
                className={cn(inputClass, 'sm:max-w-sm')}
              />
              <button
                type="submit"
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-navy-200 px-4 text-sm font-medium text-ink hover:bg-navy-50"
              >
                Hledat
              </button>
            </form>
          </div>

          {ready.length > 0 && (
            <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-ink">Zprávy za {periodName(period)} čekají na odeslání</p>
                <p className="text-sm text-quiet">Projděte je v detailu webu (Zprávy), nebo je pošlete všechny najednou. Odejdou za 15 s, do té doby jde dát Zpět.</p>
              </div>
              <SendAllReportsButton period={period} count={ready.length} />
            </Card>
          )}

          {screen.items.length === 0 ? (
            <EmptyState
              title={query || view !== 'vse' ? 'Nic takového tu není' : 'Zatím žádný web ve správě'}
              description={
                query || view !== 'vse'
                  ? 'Zkuste jiný pohled nebo hledání.'
                  : 'Hotovou zakázku převedete tlačítkem Převést do správy v jejím detailu. Web, který jste nestavěli, přidáte tlačítkem Přidat web.'
              }
              action={
                query || view !== 'vse' ? (
                  <Link href={BASE} className="text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
                    Zobrazit všechny weby
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <SitesList items={screen.items} today={getPragueTodayISO()} nowMs={Date.now()} />
          )}
        </>
      )}
    </PageShell>
  )
}
