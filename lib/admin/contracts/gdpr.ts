import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { deleteStoredFiles } from '@/lib/chat/storage'
import { isContractsReady } from './store'

/**
 * Smlouvy a GDPR (SM07, R-205). Výmaz kontaktu na žádost smaže koncepty jeho
 * smluv a AI chat u všech, podepsané smlouvy zůstávají jako doklad o smluvním
 * vztahu. Retence maže koncepty, na které 3 roky nikdo nesáhl (R-076).
 * Soubory smazaných konceptů se uklidí v úložišti (best effort).
 */

type EraseOut = { contract_drafts?: number; contracts_kept?: number; paths?: unknown }

const pathsOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String).filter((p) => p.startsWith('smlouvy/')) : []

async function dropFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return
  await deleteStoredFiles(paths).catch(() => {
    console.error('[gdpr] soubory smluv se v úložišti nepodařilo smazat', { count: paths.length })
  })
}

export async function eraseContactContracts(contactId: string): Promise<{ drafts: number; kept: number }> {
  if (!(await isContractsReady())) return { drafts: 0, kept: 0 }
  const rows = await adminDb<{ r: EraseOut }>`SELECT admin_erase_contracts_for_contact(${contactId}::uuid) AS r`
  const r = rows[0]?.r ?? {}
  await dropFiles(pathsOf(r.paths))
  return { drafts: Number(r.contract_drafts ?? 0), kept: Number(r.contracts_kept ?? 0) }
}

export async function purgeContractDrafts(): Promise<number | null> {
  if (!(await isContractsReady())) return null
  try {
    const rows = await adminDb<{ r: EraseOut }>`SELECT purge_contract_drafts() AS r`
    const r = rows[0]?.r ?? {}
    await dropFiles(pathsOf(r.paths))
    return Number(r.contract_drafts ?? 0)
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === '42883') return null
    throw err
  }
}
