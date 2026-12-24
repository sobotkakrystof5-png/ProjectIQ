import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAdminPage } from '@/lib/auth'
import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { BlockButton, RepliedButton, WaveControls } from '@/components/admin/mailing/actions'
import { StatsGrid } from '@/components/admin/mailing/stats'
import { WaveForm } from '@/components/admin/mailing/wave-form'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { parseTableParams, tableLinks } from '@/lib/admin-table'
import { WAVE_STATUS, segmentLabel } from '@/lib/admin/mailing/model'
import { MESSAGE_SORT, getWave, loadMessages, segmentCounts, type WaveMessage } from '@/lib/admin/mailing/store'
import { publicToken } from '@/lib/public-token'
import { formatPragueShortDateTime } from '@/lib/prague-time'

export const dynamic = 'force-dynamic'

export default async function WavePage(props: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  const id = publicToken((await props.params).id)
  const wave = id ? await getWave(id) : null
  if (!wave) notFound()

  if (wave.status === 'draft') {
    return (
      <PageShell>
        <PageHeader title={wave.name} subtitle="Rozepsaná vlna" subtitleFont="sans" />
        <WaveForm id={wave.id} draft={wave} parentName={wave.parentName} counts={await segmentCounts()} />
      </PageShell>
    )
  }

  const searchParams = await props.searchParams
  const params = parseTableParams(searchParams, { allowed: MESSAGE_SORT, defaultSort: 'odeslano', pageSize: 50, tiebreak: 'm.id' })
  const messages = await loadMessages(wave.id, params)
  const links = tableLinks(`/dashboard/mailing/${wave.id}`, searchParams)
  const when = wave.startedAt ? `začala ${formatPragueShortDateTime(wave.startedAt)}` : wave.sendAt ? `začne ${formatPragueShortDateTime(wave.sendAt)}` : ''
  return (
    <PageShell>
      <PageHeader
        title={wave.name}
        subtitle={`${WAVE_STATUS[wave.status]}, ${when}`}
        subtitleFont="sans"
        action={
          <>
            <WaveControls id={wave.id} status={wave.status} />
            {wave.status !== 'paused' && <Button asChild variant={wave.status === 'done' ? 'primary' : 'outline'}><Link href={`/dashboard/mailing/nova?po=${wave.id}`}>Navazující vlna</Link></Button>}
          </>
        }
      />
      {wave.pauseReason && <p role="alert" className="text-sm text-danger">Zastavilo se to samo: {wave.pauseReason} Zkontrolujte adresy, než budete pokračovat.</p>}
      <StatsGrid stats={wave.stats} />
      <Card>
        <CardHead title="Co odešlo" className="mb-3" hint={wave.parentName ? `Lidem z vlny ${wave.parentName}, kteří nereagovali` : wave.segments.map(segmentLabel).join(', ')} />
        <p className="font-semibold text-ink">{wave.subject}</p>
        <p className="mt-2 text-sm break-words whitespace-pre-wrap text-ink">{wave.body}</p>
      </Card>
      <DataTable
        rows={messages}
        columns={COLUMNS}
        rowKey={(m) => m.id}
        sort={{ params, links }}
        page={{ params, total: wave.stats.total, links }}
        empty={{ title: 'Zatím nic neodešlo', description: 'Příjemci se vyberou, až vlna začne.' }}
      />
    </PageShell>
  )
}

function MessageState({ m }: { m: WaveMessage }) {
  if (m.status === 'queued' || m.status === 'sending') return <Badge variant="outline">Čeká</Badge>
  if (m.status === 'skipped') return <Badge variant="neutral">Vynechaný</Badge>
  if (m.status === 'failed' || m.delivery === 'bounced' || m.delivery === 'failed' || m.delivery === 'suppressed') return <Badge variant="danger">Nedorazil</Badge>
  if (m.delivery === 'complained') return <Badge variant="danger">Ve spamu</Badge>
  return <Badge variant="confirmed">{m.delivery === 'delivered' ? 'Doručený' : 'Odeslaný'}</Badge>
}

const time = (value: string | null) => <span className="font-num whitespace-nowrap">{value ? formatPragueShortDateTime(value) : '–'}</span>

const COLUMNS: AdminColumn<WaveMessage>[] = [
  {
    key: 'email', header: 'Komu', mobile: 'title',
    cell: (m) => (
      <span className="block min-w-0">
        <span className="block font-medium break-all">{m.email}</span>
        {m.company && <span className="block text-xs font-normal text-quiet">{m.company}</span>}
      </span>
    ),
  },
  { key: 'stav', header: 'Stav', mobile: 'badge', cell: (m) => <MessageState m={m} /> },
  { key: 'odeslano', header: 'Odesláno', sortable: true, cell: (m) => time(m.sentAt) },
  { key: 'kliknuti', header: 'Klikl', sortable: true, cell: (m) => time(m.clickedAt) },
  { key: 'odpoved', header: 'Odpověděl', sortable: true, cell: (m) => time(m.repliedAt) },
  {
    key: 'akce', header: 'Akce', align: 'right',
    cell: (m) => (
      <span className="flex flex-wrap justify-end gap-1">
        {m.sentAt && <RepliedButton id={m.id} replied={m.repliedAt !== null} />}
        {m.optedOut ? <Badge variant="neutral">Neposílat</Badge> : <BlockButton email={m.email} blocked={false} />}
      </span>
    ),
  },
]
