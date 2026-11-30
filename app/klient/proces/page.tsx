import type { Metadata } from 'next'
import Link from 'next/link'
import { FileDown } from 'lucide-react'
import { z } from 'zod'
import { requireClient } from '@/lib/portal/context'
import { listClientThreads } from '@/lib/portal/chat'
import { loadClientWorkItems } from '@/lib/portal/process'
import { isAgreement } from '@/lib/process/model'
import { ClientPageHeader, ClientShell } from '@/components/portal/client-shell'
import { WorkItems } from '@/components/process/work-items'
import { cn } from '@/lib/utils'
import { loadClientPins } from '@/lib/portal/documents'
import { loadClientMedia } from '@/lib/portal/media'
import { clientMediaUrl } from '@/lib/project-media/model'
import { pinPreviews } from '@/lib/project-documents/model'
import { confirmWorkItem, reviewWorkItem } from './actions'

export const metadata: Metadata = { title: 'Proces' }

// Proces (KP19, R-162, D-K25): všechno, co jste chtěli, na jednom místě se
// stavem. Položka vzniká u zprávy v chatu („Chci tohle udělat"), nebo ji
// navrhne Kryštof a vy ji potvrdíte. `?zakazka=` zúží na jednu zakázku,
// `?pohled=dohody` ukáže jen to, co máte potvrzené oběma stranami, s PDF.

const chip = (active: boolean) =>
  cn(
    'inline-flex min-h-11 max-w-full items-center truncate rounded-full border px-4 text-sm',
    active ? 'border-navy-700 bg-navy-700 font-semibold text-white' : 'border-navy-100 bg-surface text-ink hover:border-navy-300',
  )

export default async function KlientProcesPage({
  searchParams,
}: {
  searchParams: Promise<{ zakazka?: string; pohled?: string }>
}) {
  const ctx = await requireClient()
  const [threads, items, pinRows, media] = await Promise.all([
    listClientThreads(ctx.clientId).catch(() => []),
    loadClientWorkItems(ctx.clientId),
    // Komentáře do obrázku (KP24): výřez se špendlíkem u položky.
    loadClientPins(ctx.clientId),
    loadClientMedia(ctx.clientId),
  ])
  const pins = pinPreviews(pinRows, media, clientMediaUrl)
  const sp = await searchParams
  const wanted = z.string().uuid().safeParse(sp.zakazka)
  const projectFilter = wanted.success && threads.some((t) => t.projectId === wanted.data) ? wanted.data : null
  const agreements = sp.pohled === 'dohody'

  const projectIds = new Set(items.map((i) => i.projectId))
  const projects = threads.filter((t) => projectIds.has(t.projectId))
  const many = projects.length > 1
  const shown = items.filter((i) => (!projectFilter || i.projectId === projectFilter) && (!agreements || isAgreement(i)))
  const pdfProject = projectFilter ?? (projects.length === 1 ? projects[0].projectId : null)
  const hasAgreements = items.some((i) => isAgreement(i) && (!projectFilter || i.projectId === projectFilter))

  const href = (p: { zakazka?: string | null; pohled?: string | null }) => {
    const q = new URLSearchParams()
    const z2 = p.zakazka === undefined ? projectFilter : p.zakazka
    const v = p.pohled === undefined ? (agreements ? 'dohody' : null) : p.pohled
    if (z2) q.set('zakazka', z2)
    if (v) q.set('pohled', v)
    const s = q.toString()
    return s ? `/klient/proces?${s}` : '/klient/proces'
  }

  return (
    <ClientShell ctx={ctx} section="proces" threads={threads}>
      <ClientPageHeader title="Proces" clientName={ctx.clientName} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <p className="mt-6 text-sm text-quiet">
            Co jste chtěli, co dělám a co čeká na vás. Novou věc přidáte u své zprávy ve Zprávách tlačítkem „Chci tohle udělat".
          </p>

          <nav aria-label="Pohled" className="mt-4 flex flex-wrap gap-2">
            <Link href={href({ pohled: null })} aria-current={!agreements ? 'page' : undefined} className={chip(!agreements)}>
              Všechno
            </Link>
            <Link href={href({ pohled: 'dohody' })} aria-current={agreements ? 'page' : undefined} className={chip(agreements)}>
              Co jsme si domluvili
            </Link>
          </nav>

          {many && (
            <nav aria-label="Zakázky" className="mt-2 flex flex-wrap gap-2">
              <Link href={href({ zakazka: null })} aria-current={projectFilter === null ? 'page' : undefined} className={chip(projectFilter === null)}>
                Všechny zakázky
              </Link>
              {projects.map((p) => (
                <Link
                  key={p.projectId}
                  href={href({ zakazka: p.projectId })}
                  aria-current={projectFilter === p.projectId ? 'page' : undefined}
                  className={chip(projectFilter === p.projectId)}
                >
                  {p.title}
                </Link>
              ))}
            </nav>
          )}

          {agreements && hasAgreements && (
            <div className="mt-4">
              {pdfProject ? (
                <a
                  href={`/api/klient/proces/${pdfProject}/pdf`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex min-h-11 items-center gap-2 rounded-chip border border-navy-100 bg-surface px-4 text-sm font-semibold text-ink hover:border-navy-300"
                >
                  <FileDown size={16} strokeWidth={1.5} aria-hidden="true" />
                  Stáhnout PDF „Co jsme si domluvili"
                </a>
              ) : (
                <p className="text-sm text-quiet">PDF si stáhnete po výběru zakázky.</p>
              )}
            </div>
          )}

          <div className="mt-6">
            <WorkItems
              viewer="client"
              items={shown}
              showProject={many && !projectFilter}
              chatHref="/klient/zpravy"
              onConfirm={confirmWorkItem}
              onReview={reviewWorkItem}
              pins={pins}
              empty={
                agreements
                  ? 'Zatím tu nic potvrzeného není. Dohoda vznikne, když jednu věc potvrdíme oba.'
                  : 'Zatím tu nic není. Ve Zprávách u své zprávy klepněte na „Chci tohle udělat" a objeví se tady.'
              }
            />
          </div>
        </div>
      </div>
    </ClientShell>
  )
}
