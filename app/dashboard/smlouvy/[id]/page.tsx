import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Badge } from '@/components/ui/badge'
import { ContractEditor } from '@/components/admin/contracts/contract-editor'
import { ContractActionsBar } from '@/components/admin/contracts/contract-actions-bar'
import { requireAdminPage } from '@/lib/auth'
import { loadContract } from '@/lib/admin/contracts/store'
import { loadSignatureRecord, signBlockers } from '@/lib/admin/contracts/sign'
import { loadContractChat } from '@/lib/admin/contracts/ai'
import { loadContractFiles } from '@/lib/admin/contracts/import'
import { ContractFilesCard } from '@/components/admin/contracts/contract-files-card'
import { ObligationsCard } from '@/components/admin/contracts/obligations-card'
import { loadObligations } from '@/lib/admin/contracts/obligations'
import { pragueToday } from '@/lib/ws/time'
import { isAiConfigured } from '@/lib/ai/models'
import { KIND_LABELS, STATUS_LABELS, formatCzDate, isTemplateKind } from '@/lib/admin/contracts/model'
import { CONTRACT_STATUS_TONE, toneVariant } from '@/lib/admin-status'

export const metadata: Metadata = { title: 'Smlouva' }
export const dynamic = 'force-dynamic'

/**
 * Detail smlouvy (R-205, SM02): editor s náhledem a verzemi, podpis,
 * odeslání, stažení a dodatek. Podepsaná smlouva se jen čte.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await params
  if (!UUID_RE.test(id)) notFound()
  const contract = await loadContract(id)
  if (!contract) notFound()

  const isDraft = contract.status === 'draft'
  const [blockers, record, chat, files, replacement, obligations] = await Promise.all([
    isDraft ? signBlockers(contract.id) : Promise.resolve([] as string[]),
    isDraft ? Promise.resolve(null) : loadSignatureRecord(contract.id),
    isDraft ? loadContractChat(contract.id) : Promise.resolve([]),
    isDraft ? Promise.resolve([]) : loadContractFiles(contract.id),
    contract.replacedById ? loadContract(contract.replacedById) : Promise.resolve(null),
    isDraft ? Promise.resolve([]) : loadObligations(contract.id),
  ])

  const subtitle = [
    KIND_LABELS[contract.kind],
    contract.number,
    contract.counterparty.name || contract.contactName,
    contract.source === 'uploaded' ? 'nahraná' : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <PageShell width="wide">
      <div>
        <Link href="/dashboard/smlouvy" className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm text-quiet transition-colors hover:text-ink">
          <ArrowLeft size={14} strokeWidth={1.5} aria-hidden />
          Zpět na smlouvy
        </Link>
        <PageHeader
          title={contract.title}
          subtitleFont="sans"
          subtitle={
            <span className="flex flex-wrap items-center gap-2">
              <Badge variant={toneVariant(CONTRACT_STATUS_TONE[contract.status])}>{STATUS_LABELS[contract.status]}</Badge>
              <span>{subtitle}</span>
            </span>
          }
          action={<ContractActionsBar contractId={contract.id} status={contract.status} kind={isTemplateKind(contract.kind) ? contract.kind : 'vlastni'} />}
        />
      </div>

      {(contract.parent || contract.amendments.length > 0 || contract.replacedById || contract.projectId) && (
        <nav aria-label="Související" className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-quiet">
          {contract.parent && (
            <Link href={`/dashboard/smlouvy/${contract.parent.id}`} className="inline-flex min-h-11 items-center text-navy-700 underline-offset-4 hover:underline">
              Dodatek ke smlouvě {contract.parent.number ?? contract.parent.title}
            </Link>
          )}
          {contract.amendments.map((a) => (
            <Link key={a.id} href={`/dashboard/smlouvy/${a.id}`} className="inline-flex min-h-11 items-center text-navy-700 underline-offset-4 hover:underline">
              {a.title} ({STATUS_LABELS[a.status].toLowerCase()})
            </Link>
          ))}
          {contract.replacedById && (
            <Link href={`/dashboard/smlouvy/${contract.replacedById}`} className="inline-flex min-h-11 items-center text-navy-700 underline-offset-4 hover:underline">
              {replacement && replacement.status !== 'draft' ? 'Nahrazena novou smlouvou' : 'Rozpracovaná nová verze'}
            </Link>
          )}
          {contract.projectId && (
            <Link href={`/dashboard/${contract.projectId}`} className="inline-flex min-h-11 items-center text-navy-700 underline-offset-4 hover:underline">
              Zakázka {contract.projectTitle ?? ''}
            </Link>
          )}
          {contract.validTo && <span className="inline-flex min-h-11 items-center">Platí do {formatCzDate(contract.validTo)}</span>}
        </nav>
      )}

      <ContractEditor
        contract={contract}
        ai={{ configured: isAiConfigured(), chat: chat.map(({ id, role, text, versionId }) => ({ id, role, text, versionId })) }}
        sign={{
          blockers,
          signed: isDraft ? null : { number: contract.number, signedAt: record?.signedAt ?? contract.signedAt, sha256: record?.sha256 ?? null },
        }}
      />

      {!isDraft && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <ObligationsCard
            contractId={contract.id}
            obligations={obligations}
            today={pragueToday()}
            clientReminders={contract.clientReminders}
            hasClientEmail={Boolean(contract.sentTo || contract.counterparty.email)}
          />
          <ContractFilesCard
            contractId={contract.id}
            status={contract.status}
            files={files}
            replacedById={contract.replacedById}
            replacementSigned={Boolean(replacement && replacement.status !== 'draft')}
          />
        </div>
      )}
    </PageShell>
  )
}
