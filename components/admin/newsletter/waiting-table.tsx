import Link from 'next/link'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { RecordConsentButton } from '@/components/admin/mailing/consent'
import { czDay } from '@/components/admin/newsletter/bits'
import { RemoveWaiting } from '@/components/admin/newsletter/remove-waiting'
import { BLOCK_LABEL } from '@/lib/admin/mailing/model'
import { sourceLabel } from '@/lib/admin/newsletter/model'
import type { WaitingContact } from '@/lib/admin/newsletter/transfer-model'

/** Převedené kontakty, kterým zatím nic nechodí (R-222). Zapsaný souhlas je zařadí mezi odběratele. */
export function WaitingTable({ rows, toolbar }: { rows: WaitingContact[]; toolbar: React.ReactNode }) {
  return (
    <DataTable
      rows={rows}
      columns={COLUMNS}
      rowKey={(row) => row.contactId}
      toolbar={toolbar}
      empty={{
        title: 'Nikdo na souhlas nečeká',
        description: 'Kontakty sem přidáte v Kontaktech, v Hovorech nebo u AI asistenta tlačítkem Přidat do newsletteru.',
      }}
    />
  )
}

const COLUMNS: AdminColumn<WaitingContact>[] = [
  {
    key: 'jmeno',
    header: 'Kontakt',
    mobile: 'title',
    cell: (row) => (
      <span className="block min-w-0">
        <Link href={`/dashboard/kontakty/${row.contactId}`} className="block font-medium text-ink hover:underline">{row.name}</Link>
        {row.company && row.company !== row.name && <span className="block text-xs font-normal text-quiet">{row.company}</span>}
      </span>
    ),
  },
  { key: 'email', header: 'E-mail', cell: (row) => <span className="break-all">{row.email ?? <span className="text-quiet">kontakt už e-mail nemá</span>}</span> },
  { key: 'odkud', header: 'Odkud', cell: (row) => sourceLabel(row.source) },
  { key: 'pridano', header: 'Přidáno', cell: (row) => <span className="font-num whitespace-nowrap">{czDay(row.addedAt)}</span> },
  {
    key: 'akce',
    header: 'Akce',
    align: 'right',
    cell: (row) => (
      <span className="flex flex-wrap items-center justify-end gap-2 max-sm:justify-start">
        {row.blocked ? (
          <span className="text-sm text-quiet">Neposílat: {BLOCK_LABEL[row.blocked].toLocaleLowerCase('cs-CZ')}</span>
        ) : (
          row.email && <RecordConsentButton email={row.email} name={row.company ?? row.name} />
        )}
        <RemoveWaiting contactId={row.contactId} source={row.source} name={row.name} />
      </span>
    ),
  },
]
