import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { pragueToday } from '@/lib/ws/time'
import { createContract, ensureRules, isContractsReady, loadContract, type ContractResult } from './store'

/**
 * Stav smlouvy v čase (R-205, SM05). Denní cron: podepsaná → platná v den
 * začátku platnosti, platná → skončila den po konci (bez automatického
 * prodloužení). Ručně: ukončit (výpověď, dohoda) se Zpět. Nahraná smlouva
 * jde převést na upravitelný koncept; po jeho podpisu je stará „nahrazená“.
 */

/** Denní přechod stavů podle data. Vrací počty pro výstup cronu. */
export async function applyContractStatusByDate(now: Date = new Date()): Promise<{ activated: number; ended: number }> {
  if (!(await isContractsReady())) return { activated: 0, ended: 0 }
  const today = pragueToday(now)
  const [ended, activated] = await adminDb.batch([
    q`UPDATE contracts SET status = 'ended', ended_at = now(), updated_at = now()
       WHERE status IN ('signed', 'active') AND valid_to IS NOT NULL AND valid_to < ${today}::date AND NOT auto_renew
       RETURNING id`,
    q`UPDATE contracts SET status = 'active', updated_at = now()
       WHERE status = 'signed' AND (valid_from IS NULL OR valid_from <= ${today}::date)
       RETURNING id`,
  ])
  return { activated: activated.length, ended: ended.length }
}

/** Ukončení smlouvy (výpověď, dohoda). Vrací předchozí stav pro Zpět. */
export async function terminateContract(contractId: string, endedOn: string | null): Promise<ContractResult<{ previousStatus: string }>> {
  const day = endedOn && /^\d{4}-\d{2}-\d{2}$/.test(endedOn) ? endedOn : pragueToday()
  const rows = await adminDb<{ previous: string }>`
    UPDATE contracts c SET status = 'terminated', ended_at = ${`${day}T12:00:00Z`}, updated_at = now()
      FROM (SELECT id, status AS previous FROM contracts WHERE id = ${contractId} FOR UPDATE) p
     WHERE c.id = p.id AND c.status IN ('signed', 'active')
    RETURNING p.previous
  `
  return rows[0] ? { ok: true, previousStatus: rows[0].previous } : { ok: false, error: 'Ukončit jde jen podepsanou nebo platnou smlouvu.' }
}

export async function undoTerminateContract(contractId: string, previousStatus: string): Promise<ContractResult> {
  if (previousStatus !== 'signed' && previousStatus !== 'active') return { ok: false, error: 'Neplatný stav.' }
  const rows = await adminDb`
    UPDATE contracts SET status = ${previousStatus}, ended_at = NULL, updated_at = now()
     WHERE id = ${contractId} AND status = 'terminated' RETURNING id
  `
  return rows[0] ? { ok: true } : { ok: false, error: 'Smlouva už není ukončená.' }
}

/**
 * Nová upravitelná smlouva z existující (nahrané nebo podepsané): stejný klient,
 * zakázka a články. Stará dostane odkaz na novou; „nahrazená“ bude až po podpisu nové.
 */
export async function convertToEditable(contractId: string): Promise<ContractResult<{ id: string }>> {
  const old = await loadContract(contractId)
  if (!old) return { ok: false, error: 'Smlouva nenalezena.' }
  if (old.status === 'draft') return { ok: false, error: 'Koncept upravíte rovnou.' }
  if (old.replacedById) return { ok: true, id: old.replacedById }
  const rules = await ensureRules()
  const kind = old.kind === 'ostatni' ? 'vlastni' : old.kind
  const res = await createContract({
    kind,
    title: old.title,
    contactId: old.contactId,
    projectId: old.projectId,
    offerId: old.offerId,
    templateId: null,
    rulesVersionId: rules.id,
    counterparty: old.counterparty,
    articles: old.current?.articles ?? [],
    values: old.current?.values ?? {},
    validFrom: null,
    validTo: old.validTo,
    noticeDays: old.noticeDays,
    autoRenew: old.autoRenew,
    summary: `Nová verze smlouvy ${old.number ?? old.title}`,
  })
  if (!res.ok) return res
  await adminDb`UPDATE contracts SET replaced_by_id = ${res.id}, updated_at = now() WHERE id = ${contractId} AND replaced_by_id IS NULL`
  return { ok: true, id: res.id }
}

/** Po podpisu nové smlouvy: ty, které nahrazuje, přejdou na „nahrazená“. */
export const markReplacedQuery = (newContractId: string) =>
  q`UPDATE contracts SET status = 'replaced', ended_at = now(), updated_at = now()
     WHERE replaced_by_id = ${newContractId} AND status IN ('signed', 'active')`
