import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Video } from 'lucide-react'
import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PrepView } from '@/components/admin/meetings/prep-view'
import { PrintButton } from '@/components/admin/print-button'
import { loadMeetingPrep } from '@/lib/admin/meetings/prep'
import { prepQuestions } from '@/lib/admin/meetings/prep-model'
import { formatClock, formatRelativeDay, pragueParts, pragueToday } from '@/lib/ws/time'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const metadata = { title: 'Podklady ke schůzce' }

/**
 * Podklady ke schůzce na jedné stránce (R-191, RP02, D-RP4): odkaz z e-mailu
 * hodinu předem a z panelu schůzky. Čitelné na telefonu, jde vytisknout.
 */
export default async function PodkladyPage(props: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await props.params
  if (!UUID.test(id)) notFound()
  const prep = await loadMeetingPrep(id)
  if (!prep) notFound()

  const now = new Date()
  const { meeting, contact } = prep
  const past = new Date(meeting.endsAt).getTime() <= now.getTime()
  const startDay = pragueParts(meeting.startsAt).date
  const dayLabel = formatRelativeDay(startDay, pragueToday())
  const subtitle = [
    `${dayLabel.charAt(0).toUpperCase()}${dayLabel.slice(1)} ${formatClock(meeting.startsAt)}–${formatClock(meeting.endsAt)}`,
    contact ? [contact.name, contact.company && contact.company !== contact.name ? contact.company : null].filter(Boolean).join(' · ') : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <PageShell width="narrow">
      <Link
        href="/dashboard/schuzky"
        className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium text-quiet transition-colors hover:text-ink print:hidden"
      >
        <ArrowLeft size={15} strokeWidth={1.75} aria-hidden />
        Schůzky
      </Link>

      <PageHeader
        title={meeting.title}
        subtitle={subtitle}
        subtitleFont="sans"
        action={
          <>
            {!past && meeting.meetUrl && (
              <a
                href={meeting.meetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-navy-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 print:hidden"
              >
                <Video size={16} strokeWidth={1.5} aria-hidden="true" />
                Připojit se
              </a>
            )}
            <PrintButton />
          </>
        }
      />

      {meeting.note && (
        <p className="whitespace-pre-wrap rounded-box border border-navy-100 bg-surface p-4 text-sm leading-relaxed text-ink">{meeting.note}</p>
      )}

      <div className="rounded-box border border-navy-100 bg-surface p-5 sm:p-6 print:border-0 print:p-0">
        <PrepView prep={prep} questions={prepQuestions(prep, now)} nowIso={now.toISOString()} />
      </div>
    </PageShell>
  )
}
