import 'server-only'
import { portalDb, pq } from '@/lib/portal/db'
import type { ContractKind, ContractStatus } from '@/lib/admin/contracts/model'

/**
 * Smlouvy v klientském prostoru (SM07, D-SM13, migrace 190). Klient vidí jen
 * podepsané smlouvy svých zakázek a povinnosti své strany. Cestu k PDF nevidí,
 * soubor vydá jen routa `/api/klient/smlouvy/[id]` přes `portal.contract_pdf`.
 * Bez migrace vrací prázdné seznamy, prostor se nerozbije.
 */

export type PortalContract = {
  id: string
  projectId: string
  number: string | null
  title: string
  kind: ContractKind
  status: ContractStatus
  signedAt: string
  validFrom: string | null
  validTo: string | null
  autoRenew: boolean
  noticeDays: number | null
  hasPdf: boolean
}

export type PortalObligation = {
  id: string
  contractId: string
  projectId: string
  title: string
  detail: string | null
  dueOn: string | null
  recurrence: 'monthly' | 'yearly' | null
  recurrenceDay: number | null
}

const TOLERATED = new Set(['42P01', '42883', '42501', '42703', 'P0002'])
const pgCode = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined

const day = (v: unknown): string | null => {
  if (!v) return null
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).slice(0, 10)
}

/** Smlouvy a povinnosti klienta; s `projectId` jen té zakázky. */
export async function loadClientContracts(
  clientId: string,
  memberId: string,
  projectId?: string,
): Promise<{ contracts: PortalContract[]; obligations: PortalObligation[] }> {
  try {
    const [contractRows, obligationRows] = await portalDb({ clientId }).batch([
      pq`SELECT * FROM portal.contracts(${memberId})`,
      pq`SELECT * FROM portal.contract_obligations(${memberId})`,
    ])
    const contracts = contractRows
      .map((r) => ({
        id: String(r.id),
        projectId: String(r.project_id),
        number: (r.number as string | null) ?? null,
        title: String(r.title),
        kind: r.kind as ContractKind,
        status: r.status as ContractStatus,
        signedAt: new Date(r.signed_at as string).toISOString(),
        validFrom: day(r.valid_from),
        validTo: day(r.valid_to),
        autoRenew: Boolean(r.auto_renew),
        noticeDays: r.notice_days == null ? null : Number(r.notice_days),
        hasPdf: Boolean(r.has_pdf),
      }))
      .filter((c) => !projectId || c.projectId === projectId)
    const obligations = obligationRows
      .map((r) => ({
        id: String(r.id),
        contractId: String(r.contract_id),
        projectId: String(r.project_id),
        title: String(r.title),
        detail: (r.detail as string | null) ?? null,
        dueOn: day(r.due_on),
        recurrence: (r.recurrence as 'monthly' | 'yearly' | null) ?? null,
        recurrenceDay: r.recurrence_day == null ? null : Number(r.recurrence_day),
      }))
      .filter((o) => !projectId || o.projectId === projectId)
    return { contracts, obligations }
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return { contracts: [], obligations: [] }
    throw err
  }
}
