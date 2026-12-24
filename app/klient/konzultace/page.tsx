import type { Metadata } from 'next'
import { z } from 'zod'
import { requireClient } from '@/lib/portal/context'
import { listClientThreads } from '@/lib/portal/chat'
import { loadClientOverview } from '@/lib/portal/overview'
import { getPragueTodayISO } from '@/lib/prague-time'
import { ClientPageHeader, ClientShell } from '@/components/portal/client-shell'
import { ClientCalendar } from '@/components/portal/calendar'
import { DeadlinesCard } from '@/components/portal/dashboard'
import { buildDeadlines } from '@/lib/portal/dashboard'
import { loadClientCalendar } from '@/lib/portal/calendar'

export const metadata: Metadata = { title: 'Kalendář' }

const isDone = (s: string) => s === 'done' || s === 'paid'

// Kalendář (od KP18; dřív Konzultace, KP15, KP16). Nahoře Termíny — co musíme
// dodržet a do kdy (KP18, R-162) —, pod nimi společný kalendář (KP22): měsíc,
// týden a seznam s konzultacemi, událostmi označenými „Vidí klient" a termíny,
// volná okna pro konzultace a odběr do vlastního kalendáře. Pod ním domluvené
// konzultace s rezervací v Kryštofově volnu (KP14) a výběrem zakázky.
// `?zakazka=` z panelu O zakázce ji rovnou předvybere.
export default async function KlientKonzultacePage({ searchParams }: { searchParams: Promise<{ zakazka?: string }> }) {
  const ctx = await requireClient()
  const threads = await listClientThreads(ctx.clientId).catch(() => [])
  const overview = await loadClientOverview(ctx.clientId, ctx.memberId, threads)
  const calendar = await loadClientCalendar(ctx.clientId, ctx.memberId, overview)
  const wanted = z.string().uuid().safeParse((await searchParams).zakazka)
  const ordered = [...overview.projects].sort((a, b) => Number(isDone(a.project.status)) - Number(isDone(b.project.status)))
  const preselected =
    (wanted.success ? ordered.find((p) => p.project.id === wanted.data) : undefined) ?? ordered[0] ?? null
  const today = getPragueTodayISO()
  const upcoming = ordered
    .flatMap((p) => p.consultations.map((c) => ({ ...c, projectId: p.project.id, projectName: p.project.name })))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))

  return (
    <ClientShell ctx={ctx} section="konzultace" threads={threads}>
      <ClientPageHeader title="Kalendář" clientName={ctx.clientName} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 sm:px-6">
        <div className="mx-auto max-w-3xl">
          {ordered.length > 0 && (
            <div className="mt-6">
              <DeadlinesCard
                deadlines={buildDeadlines(ordered, today).filter((d) => d.kind !== 'consultation')}
                today={today}
                showProject={ordered.length > 1}
                emptyHref={null}
              />
            </div>
          )}
          {!preselected ? (
            <p className="mt-6 rounded-box border border-navy-100 bg-surface p-5 text-sm text-quiet">
              Konzultaci si domluvíte, jakmile spolu začneme na zakázce pracovat.
            </p>
          ) : (
            <>
              {!overview.consultationsEnabled && (
                <p className="mt-6 rounded-box border border-navy-100 bg-surface p-5 text-sm text-quiet">
                  Konzultaci si zatím domluvte ve Zprávách. Rezervace tady brzy přibude.
                </p>
              )}
              <ClientCalendar
                items={calendar.items}
                freeSlots={overview.freeSlots}
                slotsByProject={overview.slotsByProject}
                today={today}
                projects={ordered.map((p) => ({ id: p.project.id, name: p.project.name }))}
                upcoming={upcoming}
                preselectedProjectId={preselected.project.id}
                consultationsEnabled={overview.consultationsEnabled}
                feed={calendar.feed}
              />
            </>
          )}
        </div>
      </div>
    </ClientShell>
  )
}
