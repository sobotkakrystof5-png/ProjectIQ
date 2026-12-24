import { adminDb } from '@/lib/admin/db'

/**
 * Retence údajů člověka, který z týmu odešel (R-214, migrace 205): tři roky po
 * vypnutí se jméno, e-mail, telefon a fotka anonymizují, záznam zůstane jako
 * „Bývalý člen týmu". Fotku smaže z úložiště fronta storage_deletions v témže
 * cronu (purgeDeletedAttachments). Bez schématu team nebo migrace 205 vrátí null.
 */
export async function purgeDepartedTeamMembers(): Promise<{ anonymized: number } | null> {
  try {
    const rows = await adminDb`SELECT team.purge_departed_members() AS n`
    return { anonymized: Number((rows[0] as { n: number } | undefined)?.n ?? 0) }
  } catch (err) {
    const code = (err as { code?: string }).code
    if (code === '42883' || code === '3F000') return null
    throw err
  }
}
