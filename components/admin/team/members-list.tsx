import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { MemberEnableButton, MemberNdaField } from './member-actions'
import { TEAM_STATUS_LABEL, memberLine, type TeamMemberRow } from '@/lib/admin/team/model'

/** Seznam lidí v týmu (R-214): stav, NDA, co má na starost, Vypnout / Zapnout. */

const czDate = (isoDay: string) => {
  const [y, m, d] = isoDay.split('-').map(Number)
  return `${d}. ${m}. ${y}`
}

function StatusBadge({ status }: { status: TeamMemberRow['status'] }) {
  const variant = status === 'active' ? 'confirmed' : status === 'invited' ? 'neutral' : 'danger'
  return <Badge variant={variant}>{TEAM_STATUS_LABEL[status]}</Badge>
}

export function TeamMembersList({ members }: { members: TeamMemberRow[] }) {
  return (
    <>
      {members.length === 0 ? (
        <p className="text-sm text-quiet">Zatím tu nikdo není. Pozvěte prvního člověka formulářem výš.</p>
      ) : (
        <ul className="-mx-2 divide-y divide-navy-100">
          {members.map((m) => (
            <li key={m.id} className="flex flex-col gap-3 px-2 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/dashboard/tym/clovek/${m.id}`}
                    className="-my-2 inline-flex min-h-11 items-center text-[15px] font-semibold text-ink underline-offset-2 hover:underline"
                  >
                    {m.name}
                  </Link>
                  <StatusBadge status={m.status} />
                  {m.status !== 'disabled' && !m.ndaOn && <Badge variant="outline">Bez NDA</Badge>}
                </div>
                <p className="mt-1 break-all text-sm text-quiet">{m.email}</p>
                <p className="mt-1 text-sm text-ink">{memberLine(m)}</p>
                {m.ndaOn && <p className="mt-1 text-xs text-quiet">NDA podepsaná {czDate(m.ndaOn)}</p>}
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <MemberNdaField memberId={m.id} ndaOn={m.ndaOn} />
                <MemberEnableButton memberId={m.id} name={m.name} status={m.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
