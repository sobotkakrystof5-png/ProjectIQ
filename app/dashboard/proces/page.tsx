import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card, CardHead } from '@/components/admin/card'
import { RunningTimerBar } from '@/components/admin/process/add-time-entry'
import { StartTimerButton } from '@/components/admin/process/item-time'
import { requireAdminPage } from '@/lib/auth'
import { loadWorkBoard, type BoardItem } from '@/lib/admin/work-time'
import { projectPath } from '@/lib/lead-origins'
import type { WorkItemStatus } from '@/lib/process/model'
import { effectiveRate, formatHours, formatMinutes, formatRate, monthLabel } from '@/lib/process/time'

export const metadata: Metadata = { title: 'Proces' }
export const dynamic = 'force-dynamic'

/**
 * Práce › Proces (KP20, R-162): rozpracované položky přes všechny klienty
 * ve čtyřech sloupcích, běžící stopky nahoře a výkaz času za 12 měsíců
 * s efektivní hodinovou sazbou zakázky. Délky a sazba jsou jen pro Kryštofa.
 */

const COLUMNS: { status: WorkItemStatus; title: string; hint: string }[] = [
  { status: 'pending', title: 'Čeká', hint: 'na přijetí nebo na potvrzení klienta' },
  { status: 'accepted', title: 'Přijato', hint: 'domluvené, ještě nezačaté' },
  { status: 'in_progress', title: 'Pracuji', hint: 'rozpracované' },
  { status: 'review', title: 'Ke kontrole', hint: 'čeká na „Sedí" od klienta' },
]

function ItemCard({ item, otherRunning }: { item: BoardItem; otherRunning: boolean }) {
  const waitingForMe = item.status === 'pending' && item.proposedBy === 'client'
  return (
    <li className={`rounded-box border bg-surface p-3 ${waitingForMe ? 'border-signal-line' : 'border-navy-100'}`}>
      <Link href={`${projectPath(item.projectId)}?zalozka=proces`} className="block rounded-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="block truncate text-xs text-quiet">{item.projectName}</span>
        <span className="mt-1 line-clamp-3 block break-words text-sm text-ink">{item.body}</span>
      </Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-quiet">
        <span>
          {waitingForMe ? 'Čeká na vás' : item.status === 'pending' ? 'Čeká na klienta' : item.minutes > 0 ? formatMinutes(item.minutes) : 'Bez záznamu práce'}
        </span>
        {(item.status === 'accepted' || item.status === 'in_progress') && <StartTimerButton itemId={item.id} otherRunning={otherRunning} />}
      </div>
    </li>
  )
}

export default async function ProcessBoardPage() {
  await requireAdminPage()
  const board = await loadWorkBoard()
  const totalMinutes = board.months.reduce((a, m) => a + m.minutes, 0)

  return (
    <PageShell width="wide">
      <PageHeader title="Proces" subtitle="Co se dělá u všech klientů a kolik času to vzalo." />

      {!board.available ? (
        <Card>
          <p className="text-sm text-quiet">Proces tu bude, až se v databázi objeví záznam práce (migrace 151).</p>
        </Card>
      ) : (
        <>
          {board.running && <RunningTimerBar timer={board.running} />}

          <section aria-label="Položky podle stavu" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((col) => {
              const items = board.items.filter((i) => i.status === col.status)
              return (
                <div key={col.status} className="min-w-0">
                  <h2 className="text-sm font-semibold text-ink">
                    {col.title} <span className="font-normal text-quiet">· {items.length}</span>
                  </h2>
                  <p className="mb-2 text-xs text-quiet">{col.hint}</p>
                  {items.length === 0 ? (
                    <p className="rounded-box border border-dashed border-navy-100 p-3 text-sm text-quiet">Nic.</p>
                  ) : (
                    <ul className="space-y-2">
                      {items.map((i) => (
                        <ItemCard key={i.id} item={i} otherRunning={board.running !== null} />
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </section>
          {board.items.length === 0 && (
            <p className="text-sm text-quiet">
              Zatím žádná rozpracovaná položka. Vznikají v chatu u zakázky: klient klepne „Chci tohle udělat“, vy „Přidat do Procesu“.
            </p>
          )}

          <Card>
            <CardHead title="Výkaz času" hint="Posledních 12 měsíců. Jen pro vás, klient délky nevidí." />
            {board.months.length === 0 ? (
              <p className="text-sm text-quiet">Zatím žádná zapsaná práce. Spusťte stopky u položky tlačítkem Začít, nebo zapište práci ručně v detailu zakázky.</p>
            ) : (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <div className="min-w-0">
                  <h3 className="mb-2 text-sm font-semibold text-ink">Po měsících</h3>
                  <ul className="divide-y divide-navy-100">
                    {board.months.map((m) => (
                      <li key={m.month} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                        <span className="text-ink first-letter:uppercase">{monthLabel(m.month)}</span>
                        <span className="font-num text-ink">{formatHours(m.minutes)}</span>
                      </li>
                    ))}
                    <li className="flex items-baseline justify-between gap-3 py-2 text-sm font-semibold">
                      <span className="text-ink">Celkem</span>
                      <span className="font-num text-ink">{formatHours(totalMinutes)}</span>
                    </li>
                  </ul>
                </div>
                <div className="min-w-0">
                  <h3 className="mb-2 text-sm font-semibold text-ink">Po zakázkách</h3>
                  <ul className="divide-y divide-navy-100">
                    {board.projects.map((p) => {
                      const rate = effectiveRate(p.price, p.minutes)
                      return (
                        <li key={p.projectId} className="py-2 text-sm">
                          <div className="flex items-baseline justify-between gap-3">
                            <Link href={`${projectPath(p.projectId)}?zalozka=proces`} className="-my-3 inline-flex min-h-11 min-w-0 items-center truncate text-ink hover:underline">
                              {p.projectName}
                            </Link>
                            <span className="shrink-0 font-num text-ink">{formatHours(p.minutes)}</span>
                          </div>
                          <p className="text-xs text-quiet">
                            {rate !== null ? `Vychází na ${formatRate(rate)}` : p.price ? 'Hodinová sazba po prvních 15 minutách' : 'Zakázka nemá cenu'}
                            {p.withoutLength > 0 ? ` · ${p.withoutLength}× bez délky` : ''}
                          </p>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </div>
            )}
          </Card>
        </>
      )}
    </PageShell>
  )
}
