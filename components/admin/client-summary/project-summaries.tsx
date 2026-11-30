import Link from 'next/link'
import { Card, CardHead } from '@/components/admin/card'
import { loadSummariesForProject } from '@/lib/admin/client-summary/store'
import { adminDb } from '@/lib/admin/db'
import { formatDateTime } from '@/lib/utils'
import { PrepareSummary } from './prepare-button'
import { SummaryEditor } from './summary-editor'

const STATUS = { draft: 'Koncept', sending: 'Odesílá se', sent: 'Odesláno' } as const

/**
 * „Shrnutí schůzek" v záložce Proces zakázky (KP21): rozpracované a odeslané
 * shrnutí, k tomu konzultace z posledních 30 dnů bez shrnutí. Zakázka mimo
 * klientský prostor nebo databáze bez migrace 152 = karta se neukáže.
 */
export async function ProjectSummaries({ projectId }: { projectId: string }) {
  const summaries = await loadSummariesForProject(projectId)
  const consultations = await adminDb`
    SELECT cs.id::text AS id, cs.scheduled_at
      FROM consultation_slots cs
     WHERE cs.project_id = ${projectId} AND cs.scheduled_at < now() AND cs.scheduled_at > now() - interval '30 days'
       AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.consultation_id = cs.id)
     ORDER BY cs.scheduled_at DESC LIMIT 5
  `.catch(() => [])

  const open = summaries.filter((s) => s.status !== 'sent')
  const sent = summaries.filter((s) => s.status === 'sent')

  return (
    <Card>
      <CardHead title="Shrnutí schůzek" hint="Po schůzce nebo konzultaci pošlete klientovi, na čem jste se domluvili." />
      <div className="space-y-4">
        {open.map((s) => (
          <details key={s.id} open className="rounded-box border border-navy-100 p-3">
            <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 text-sm font-medium text-ink">
              {s.content.subject}
              <span className="text-xs font-normal text-quiet">{STATUS[s.status]}</span>
            </summary>
            <div className="mt-3">
              {s.source === 'voice' && s.voiceMeetingId && s.status === 'draft' ? (
                // Shrnutí schůzky z Voice se upravuje a posílá u schůzky (R-170), ať je jen jedno.
                <Link href={`/dashboard/schuzky?schuzka=${s.voiceMeetingId}`} className="inline-flex min-h-11 items-center text-sm font-medium text-navy-700 underline-offset-2 hover:underline">
                  Upravit a poslat u schůzky
                </Link>
              ) : (
                <SummaryEditor summary={s} recipients={null} />
              )}
            </div>
          </details>
        ))}
        {consultations.map((c) => (
          <div key={String(c.id)} className="rounded-box border border-navy-100 p-3">
            <p className="mb-3 text-sm text-ink">Konzultace {formatDateTime(new Date(c.scheduled_at as string).toISOString())} bez shrnutí</p>
            <PrepareSummary consultationId={String(c.id)} projects={[{ id: projectId, name: 'Tahle zakázka' }]} />
          </div>
        ))}
        {open.length === 0 && consultations.length === 0 && (
          <div className="rounded-box border border-navy-100 p-3">
            <p className="mb-3 text-sm text-ink">Shrnutí jiné schůzky</p>
            <PrepareSummary projects={[{ id: projectId, name: 'Tahle zakázka' }]} />
          </div>
        )}
        {sent.length > 0 && (
          <ul className="space-y-2">
            {sent.map((s) => (
              <li key={s.id}>
                <details className="rounded-box border border-navy-100 p-3">
                  <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    {s.content.subject}
                    <span className="text-xs font-normal text-quiet">odesláno {s.sentAt ? formatDateTime(s.sentAt) : ''}</span>
                  </summary>
                  <div className="mt-3">
                    <SummaryEditor summary={s} recipients={s.recipients} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}
