import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { StatTile } from '@/components/admin/mailing/stat-tile'
import { StatsGrid } from '@/components/admin/mailing/stats'
import { Badge } from '@/components/ui/badge'
import { RECORD_MIN_SENT, WAVE_STATUS, WEEKDAYS, percent, sumStats, waveRecords } from '@/lib/admin/mailing/model'
import type { MailingOverview, Wave } from '@/lib/admin/mailing/store'
import { formatPragueShortDateTime } from '@/lib/prague-time'

const PATH = '/dashboard/mailing'

/** Čísla všech vln, rekordy, dny v týdnu a seznam vln (R-216). */
export function MailingOverviewView({ data }: { data: MailingOverview }) {
  const launched = data.waves.filter((w) => w.stats.sent > 0)
  const records = waveRecords(data.waves)
  return (
    <>
      <StatsGrid stats={sumStats(data.waves.map((w) => w.stats))} />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Card className="min-w-0">
          <CardHead title="Rekordy" className="mb-2" />
          {records.length === 0 ? (
            <p className="text-sm text-quiet">Nejlepší a nejhorší vlna se ukážou, až některá odejde aspoň {RECORD_MIN_SENT} lidem.</p>
          ) : (
            <dl className="flex flex-col divide-y divide-navy-100 text-sm">
              {records.map((r) => (
                <div key={r.label} className="grid grid-cols-1 gap-1 py-3">
                  <dt className="font-medium text-ink">{r.label}</dt>
                  <dd className="flex justify-between gap-3 text-ink"><span className="min-w-0 truncate">Nejlepší: {r.best.name}</span><span className="font-num whitespace-nowrap">{r.best.value}</span></dd>
                  {r.worst && <dd className="flex justify-between gap-3 text-quiet"><span className="min-w-0 truncate">Nejhorší: {r.worst.name}</span><span className="font-num whitespace-nowrap">{r.worst.value}</span></dd>}
                </div>
              ))}
            </dl>
          )}
        </Card>
        <Card className="min-w-0">
          <CardHead title="Který den funguje" className="mb-2" />
          {data.weekdays.length === 0 ? (
            <p className="text-sm text-quiet">Po první vlně tu uvidíte, ve které dny lidé nejvíc klikají a odpovídají.</p>
          ) : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-quiet"><th className="py-2 font-medium">Den</th><th className="py-2 text-right font-medium">Odesláno</th><th className="py-2 text-right font-medium">Klikli</th><th className="py-2 text-right font-medium">Odpověděli</th></tr></thead>
              <tbody className="divide-y divide-navy-100">
                {data.weekdays.map((d) => (
                  <tr key={d.day} className="text-ink">
                    <td className="py-2">{WEEKDAYS[d.day - 1]}</td>
                    <td className="py-2 text-right font-num">{d.sent}</td>
                    <td className="py-2 text-right font-num">{percent(d.clicked, d.sent)}</td>
                    <td className="py-2 text-right font-num">{percent(d.replied, d.sent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <DataTable rows={data.waves} columns={WAVE_COLUMNS} rowKey={(w) => w.id} href={(w) => `${PATH}/${w.id}`}
        empty={{ title: 'Zatím žádná vlna', description: 'Napište první e-mail lidem, kteří chtěli ukázku webu, nebo kontaktům z Hovorů.' }} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Odeslané vlny" value={launched.length} />
        <StatTile label="AI asistent: studené e-maily" value={data.assistant.cold} hint="mimo vlny, bez měření" />
        <StatTile label="AI asistent: ukázky" value={data.assistant.demo} hint="mimo vlny, bez měření" />
      </div>
    </>
  )
}

const WAVE_COLUMNS: AdminColumn<Wave>[] = [
  {
    key: 'nazev', header: 'Vlna', mobile: 'title',
    cell: (w) => (
      <span className="block min-w-0">
        <span className="block font-medium">{w.name}</span>
        <span className="block text-xs font-normal text-quiet">{w.parentName ? `navazuje na ${w.parentName}` : w.subject}</span>
      </span>
    ),
  },
  { key: 'stav', header: 'Stav', mobile: 'badge', cell: (w) => <Badge variant={w.status === 'paused' ? 'danger' : w.status === 'done' ? 'confirmed' : w.status === 'draft' ? 'outline' : 'neutral'}>{WAVE_STATUS[w.status]}</Badge> },
  { key: 'kdy', header: 'Kdy', cell: (w) => <span className="font-num whitespace-nowrap">{(w.startedAt ?? w.sendAt) ? formatPragueShortDateTime((w.startedAt ?? w.sendAt)!) : '–'}</span> },
  { key: 'odeslano', header: 'Odesláno', align: 'right', cell: (w) => <span className="font-num">{w.stats.sent}{w.stats.total > w.stats.sent ? ` z ${w.stats.total}` : ''}</span> },
  { key: 'klikli', header: 'Klikli', align: 'right', cell: (w) => <span className="font-num">{percent(w.stats.clicked, w.stats.sent)}</span> },
  { key: 'odpovedi', header: 'Odpovědi', align: 'right', cell: (w) => <span className="font-num">{percent(w.stats.replied, w.stats.sent)}</span> },
  { key: 'schuzky', header: 'Schůzky', align: 'right', cell: (w) => <span className="font-num">{w.stats.meetings}</span> },
  { key: 'klienti', header: 'Klienti', align: 'right', cell: (w) => <span className="font-num">{w.stats.clients}</span> },
]
