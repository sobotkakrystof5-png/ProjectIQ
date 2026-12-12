import type { Metadata } from 'next'
import Link from 'next/link'
import { z } from 'zod'
import { requireClient } from '@/lib/portal/context'
import { listClientThreads } from '@/lib/portal/chat'
import { loadClientOverview } from '@/lib/portal/overview'
import { loadStudio } from '@/lib/portal/studio'
import { loadClientMedia } from '@/lib/portal/media'
import { loadProductNews } from '@/lib/portal/product-news'
import { latestSnapshots } from '@/lib/project-media/model'
import { buildDeadlines, handoverCountdown, isDoneStatus, newsFeed, statusLine } from '@/lib/portal/dashboard'
import { getPragueTodayISO } from '@/lib/prague-time'
import { ClientPageHeader, ClientShell } from '@/components/portal/client-shell'
import { OverviewBody, StudioCard } from '@/components/portal/dashboard'

export const metadata: Metadata = { title: 'Přehled' }

/**
 * Přehled klienta (KP18, R-162; dřív KP16). Nahoře jedna věta, jak zakázka
 * stojí, s rychlými akcemi. Pod tím na počítači dva sloupce (vlevo Na tahu
 * jste vy, Postup, Co je nového; vpravo kontakt, Termíny, Peníze), na telefonu
 * jeden sloupec v pořadí podle důležitosti. Hotové zakázky jsou dole.
 * `?zakazka=` zúží Přehled na jednu zakázku (jen když jich je víc).
 */
export default async function KlientPage({ searchParams }: { searchParams: Promise<{ zakazka?: string }> }) {
  const ctx = await requireClient()
  const threads = await listClientThreads(ctx.clientId).catch(() => [])
  const [overview, studio, media, productNews] = await Promise.all([
    loadClientOverview(ctx.clientId, ctx.memberId, threads),
    loadStudio(ctx.clientId),
    loadClientMedia(ctx.clientId),
    loadProductNews(ctx.clientId),
  ])
  const today = getPragueTodayISO()

  const allActive = overview.projects.filter((p) => !isDoneStatus(p.project.status))
  const wanted = z.string().uuid().safeParse((await searchParams).zakazka)
  const focus = wanted.success && overview.projects.some((p) => p.project.id === wanted.data) ? wanted.data : null
  const projects = focus ? overview.projects.filter((p) => p.project.id === focus) : overview.projects
  const active = projects.filter((p) => !isDoneStatus(p.project.status))
  const finished = projects.filter((p) => isDoneStatus(p.project.status))
  const waiting = focus ? overview.waiting.filter((w) => w.projectId === focus) : overview.waiting

  // Živá verze (KP23): jen zakázky, které mají aspoň jeden snímek.
  const live = active.flatMap((p) => {
    const shots = latestSnapshots(media.filter((m) => m.projectId === p.project.id))
    return shots.pc || shots.tel ? [{ projectId: p.project.id, name: p.project.name, url: p.project.projectUrl, ...shots }] : []
  })

  const deadlines = buildDeadlines(projects, today)
  const status = statusLine(projects, deadlines, waiting, today)
  const countdown = handoverCountdown(projects, today)
  const news = newsFeed(projects, overview.activity, productNews)
  const single = active.length === 1 ? active[0].project.id : projects.length === 1 ? projects[0].project.id : null
  const chatHref = single ? `/klient/zpravy/${single}` : '/klient/zpravy'
  const consultHref = overview.consultationsEnabled && projects.length > 0 ? `/klient/konzultace${single ? `?zakazka=${single}` : ''}` : null

  return (
    <ClientShell ctx={ctx} section="prehled" threads={threads}>
      <ClientPageHeader title="Přehled" clientName={ctx.clientName} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 sm:px-6">
        <div className="mx-auto max-w-6xl">
          {overview.projects.length === 0 ? (
            <div className="mt-6 grid gap-4 lg:grid-cols-3 lg:items-start">
              <section className="rounded-box border border-navy-100 bg-surface p-6 lg:col-span-2">
                <h2 className="text-lg font-semibold text-ink">Zatím tu žádná zakázka není.</h2>
                <p className="mt-1 text-sm text-quiet">
                  Jakmile na vaší zakázce začneme pracovat, uvidíte ji tady. Hned potom mi můžete psát ve Zprávách.
                </p>
              </section>
              <StudioCard contact={studio} chatHref="/klient/zpravy" />
            </div>
          ) : (
            <OverviewBody
              switchProjects={allActive.length > 1 ? allActive.map((p) => ({ id: p.project.id, name: p.project.name })) : null}
              focus={focus}
              status={status}
              countdown={countdown}
              chatHref={chatHref}
              consultHref={consultHref}
              uploadHref={single ? `/klient/projekt/${single}#podklady` : undefined}
              waiting={waiting}
              active={active}
              finished={finished}
              projects={projects}
              news={news}
              studio={studio}
              deadlines={deadlines}
              today={today}
              live={live}
            />
          )}
          {/* Na telefonu levý sloupec chybí — odkaz na údaje je tady. */}
          <p className="mt-8 text-center md:hidden">
            <Link href="/klient/soukromi" className="inline-flex min-h-11 items-center px-3 text-sm text-quiet hover:text-ink">
              Vaše údaje
            </Link>
          </p>
        </div>
      </div>
    </ClientShell>
  )
}
