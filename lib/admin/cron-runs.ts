import 'server-only'
import { adminDb } from '@/lib/ws/admin/db'

// Záznam běhu cronů (SP04, migrace 148). Denní souhrn provozu podle něj pozná
// cron, který neběžel nebo spadl. Zápis nikdy nesmí shodit samotný cron:
// bez migrace 148 nebo při výpadku DB se jen zaloguje.

export type CronName = 'send-reminders' | 'tax-news' | 'ws-segments' | 'ws-email' | 'ws-gdpr' | 'client-retention'

/** Do kolika hodin po posledním běhu je cron v pořádku (denní 26 h, týdenní 8 dní). */
export const CRON_MAX_AGE_HOURS: Record<CronName, number> = {
  'send-reminders': 26,
  'tax-news': 8 * 24,
  'ws-segments': 26,
  'ws-email': 26,
  'ws-gdpr': 26,
  'client-retention': 26,
}

export async function recordCronRun(name: CronName, ok: boolean, error?: string): Promise<void> {
  const short = error ? error.replace(/[^\p{L}\p{N} .:_-]/gu, '').slice(0, 200) : null
  try {
    await adminDb`
      INSERT INTO cron_runs (name, last_run_at, last_ok, last_error) VALUES (${name}, now(), ${ok}, ${short})
      ON CONFLICT (name) DO UPDATE SET last_run_at = now(), last_ok = EXCLUDED.last_ok, last_error = EXCLUDED.last_error
    `
  } catch (err) {
    console.error('cron.runs: záznam běhu se nepodařilo uložit', { name, error: err instanceof Error ? err.name : 'unknown' })
  }
}

/** Pustí cron a zapíše, jestli doběhl. Výjimku pustí dál (cron vrátí 500 jako dřív). */
export async function withCronRun<T>(name: CronName, run: () => Promise<T>): Promise<T> {
  try {
    const result = await run()
    await recordCronRun(name, true)
    return result
  } catch (err) {
    await recordCronRun(name, false, err instanceof Error ? err.name : 'chyba')
    throw err
  }
}
