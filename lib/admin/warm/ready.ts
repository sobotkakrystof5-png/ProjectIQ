import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'

export type WarmResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }
export const WARM_MISSING = 'Warm Calls čekají na nastavení databáze (migrace 213).'

let ready = false

/** Proběhla migrace 213? Pamatuje se jen kladná odpověď, po migraci se sekce ukáže bez restartu. */
export async function warmReady(): Promise<boolean> {
  if (ready) return true
  const [row] = await adminDb<{ ok: boolean }>`SELECT to_regclass('public.warm_leads') IS NOT NULL AS ok`
  ready = row?.ok === true
  return ready
}

/** Háček volaný odjinud (schůzky, Hovory, cold calling): chybějící migrace nevadí, jiná chyba jen do logu. */
export async function warmHook(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
  } catch (err) {
    if (isMissingSchema(err)) return
    console.error(`[warm calls] ${name} selhalo:`, (err as Error).message?.slice(0, 160))
  }
}
