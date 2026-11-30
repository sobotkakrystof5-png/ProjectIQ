import { sql } from '@/lib/db'

// Retence dat klientů (D-K10, R-076): dokončená zakázka bez pohybu tolik let
// přijde o aktivitu, požadavky, zprávy a slovní hodnocení. Pravidla jsou
// v migraci 098 (public.purge_client_retention), tady jen volání z cronu.

export const CLIENT_RETENTION_YEARS = 3

export type ClientRetentionRun = {
  projects: number
  activity: number
  requests: number
  messages: number
  feedback_texts: number
  invites: number
  /** Od migrace 127: témata konzultací po lhůtě. Do té doby chybí. */
  consultation_topics?: number
  /** Od migrace 150: položky Procesu dokončených zakázek po lhůtě. */
  work_items?: number
  /** Od migrace 155: podklady od klienta u dokončených zakázek po lhůtě. */
  documents?: number
}

export async function purgeClientRetention(): Promise<ClientRetentionRun> {
  const [row] = await sql`SELECT public.purge_client_retention(${CLIENT_RETENTION_YEARS}) AS r`
  const run = row.r as ClientRetentionRun
  try {
    const [w] = await sql`SELECT public.purge_work_items_retention(${CLIENT_RETENTION_YEARS}) AS n`
    run.work_items = Number(w.n)
  } catch (err) {
    // Databáze bez migrace 150 Proces nemá — nic k úklidu.
    const code = (err as { code?: string } | null)?.code
    if (code !== '42883' && code !== '42P01') throw err
  }
  try {
    const [d] = await sql`SELECT public.purge_documents_retention(${CLIENT_RETENTION_YEARS}) AS n`
    run.documents = Number(d.n)
  } catch (err) {
    // Databáze bez migrace 155 podklady nemá.
    const code = (err as { code?: string } | null)?.code
    if (code !== '42883' && code !== '42P01') throw err
  }
  return run
}
