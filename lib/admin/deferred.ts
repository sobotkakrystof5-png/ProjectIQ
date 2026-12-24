import 'server-only'
import { adminDb, type AdminRow } from '@/lib/admin/db'

/**
 * Fronta odložených zpráv kvůli „Zpět" (plán Z6, audit K1, migrace 158).
 *
 * Akce, která má poslat e-mail nebo upozornění až po odkladu na „Zpět",
 * nejdřív zapíše **záměr** do `admin_deferred` (`send_after` = teď + odklad).
 * Doručit ho zkusí `after()` hned po odkladu (`processDeferred`) a když funkce
 * skončí dřív, doručí ho minutový spouštěč (`processDueDeferred` z
 * `/api/cron/meeting-reminders`). Řádek se zabírá jedním UPDATE
 * `pending` → `sending`, takže zpráva neodejde dvakrát ani při souběhu
 * `after()` a spouštěče.
 *
 * „Zpět" záměr zruší (`cancelDeferred`) a doručení si navíc stav přečte
 * z databáze znovu (obsluha v `deferred-jobs.ts`), takže zrušená změna nic
 * nepošle, i kdyby zrušení nedoletělo.
 *
 * Tenhle soubor je jen fronta. Co který druh dělá, je v `deferred-jobs.ts`;
 * obsluha se sem předává, aby šla fronta testovat bez sítě.
 */

export const DEFERRED_KINDS = [
  'project_email',
  'survey_request',
  'invoice_draft_done',
  'detractor_alert',
  'phase_email',
  'portal_invite',
  'google_event_delete',
  'meeting_cancel_notice',
  // Pozvánka hostovi schůzky (R-177, migrace 162).
  'meeting_invite',
  // Podepsaná smlouva klientovi e-mailem (R-205, migrace 190).
  'contract_send',
  // Měsíční zpráva o webu klientovi (R-213, migrace 194).
  'site_report_send',
  // Pozvánka do týmu (R-214, migrace 195).
  'team_invite',
  // Upozornění člověku z týmu na nový, vrácený, schválený a zrušený úkol (R-214, migrace 198).
  'team_task_notice',
] as const

export type DeferredKind = (typeof DEFERRED_KINDS)[number]

export type DeferredJob = {
  id: string
  kind: DeferredKind
  refId: string
  payload: Record<string, unknown>
  attempts: number
}

/**
 * `sent` = doručeno, `cancelled` = už nebylo co poslat (Zpět, stav se změnil),
 * `failed` = konečný neúspěch, který obsluha už sama nahlásila. Výjimka znamená
 * přechodnou chybu: zkusí se znovu, nejvýš `DEFERRED_MAX_ATTEMPTS`×.
 */
export type DeferredOutcome = 'sent' | 'cancelled' | 'failed'

/** `memo` = údaje, které má jen `after()` v paměti (odkaz pozvánky). */
export type DeferredHandler = (job: DeferredJob, memo?: unknown) => Promise<DeferredOutcome>
export type DeferredHandlers = Record<DeferredKind, DeferredHandler>

export type DeferredFailure = { job: DeferredJob; error: string }
export type DeferredNotify = (failure: DeferredFailure) => Promise<void>

export const DEFERRED_MAX_ATTEMPTS = 3

/** Klíč proti zdvojení: druhý záměr téhož druhu u téhož záznamu jen posune čas. */
export function deferredKey(kind: DeferredKind, refId: string): string {
  return `${kind}:${refId}`
}

/** Migrace 158 ještě neproběhla. */
export function isMissingDeferred(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703'
}

async function run(text: string, params: readonly unknown[]): Promise<AdminRow[]> {
  return (await adminDb.batch([{ text, params }]))[0]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type EnqueueInput = {
  kind: DeferredKind
  refId: string
  /** Odklad na „Zpět" v milisekundách. */
  delayMs: number
  payload?: Record<string, unknown>
}

/**
 * Zapíše záměr a vrátí jeho id. Čekající záměr se stejným klíčem jen posune
 * čas a dostane nový payload (dvě rychlé změny = jedna zpráva). Bez migrace
 * 158 vrátí `null` a volající pošle zprávu postaru z paměti.
 */
export async function enqueueDeferred(input: EnqueueInput): Promise<string | null> {
  if (!DEFERRED_KINDS.includes(input.kind)) throw new Error('Neznámý druh odložené zprávy.')
  if (!UUID.test(input.refId)) throw new Error('Neplatné id záznamu.')
  const delay = Math.max(0, Math.min(Math.round(input.delayMs), 10 * 60_000))
  try {
    const rows = await run(
      `INSERT INTO admin_deferred (kind, ref_id, dedupe_key, payload, send_after)
       VALUES ($1, $2::uuid, $3, $4::jsonb, now() + make_interval(secs => $5::double precision / 1000))
       ON CONFLICT (dedupe_key) WHERE status = 'pending' DO UPDATE
          SET payload = EXCLUDED.payload, send_after = EXCLUDED.send_after,
              attempts = 0, last_error = NULL, updated_at = now()
       RETURNING id::text AS id`,
      [input.kind, input.refId, deferredKey(input.kind, input.refId), JSON.stringify(input.payload ?? {}), delay],
    )
    return (rows[0]?.id as string | undefined) ?? null
  } catch (err) {
    if (isMissingDeferred(err)) return null
    throw err
  }
}

/**
 * „Zpět": zruší čekající záměr. Vrací počet zrušených. Chyba „Zpět" nerozbije —
 * doručení si stav stejně přečte znovu a vrácenou změnu nepošle.
 */
export async function cancelDeferred(kind: DeferredKind, refId: string): Promise<number> {
  try {
    const rows = await run(
      `UPDATE admin_deferred SET status = 'cancelled', last_error = 'Zrušeno přes Zpět.',
              payload = payload - 'sealed', updated_at = now()
        WHERE dedupe_key = $1 AND status = 'pending'
       RETURNING id`,
      [deferredKey(kind, refId)],
    )
    return rows.length
  } catch (err) {
    if (!isMissingDeferred(err)) {
      console.error('[odklad] zrušení záměru selhalo:', err instanceof Error ? err.name : 'unknown')
    }
    return 0
  }
}

const RETURNING = `RETURNING id::text AS id, kind, ref_id::text AS ref_id, payload, attempts`

function toJob(row: AdminRow): DeferredJob {
  return {
    id: String(row.id),
    kind: row.kind as DeferredKind,
    refId: String(row.ref_id),
    payload: (row.payload as Record<string, unknown> | null) ?? {},
    attempts: Number(row.attempts),
  }
}

/** Dokončí zabraný řádek podle výsledku obsluhy. */
async function settle(
  job: DeferredJob,
  outcome: DeferredOutcome | { error: string },
  notify: DeferredNotify,
): Promise<DeferredOutcome | 'retry'> {
  if (typeof outcome === 'string') {
    await run(
      `UPDATE admin_deferred
          SET status = $2, sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END,
              last_error = CASE WHEN $2 = 'sent' THEN NULL ELSE last_error END,
              payload = payload - 'sealed', updated_at = now()
        WHERE id = $1::uuid AND status = 'sending'`,
      [job.id, outcome],
    )
    return outcome
  }
  const error = outcome.error.slice(0, 300)
  if (job.attempts < DEFERRED_MAX_ATTEMPTS) {
    // Další pokus nejdřív za minutu, pak za dvě — vezme ho spouštěč.
    await run(
      `UPDATE admin_deferred
          SET status = 'pending', last_error = $2, updated_at = now(),
              send_after = now() + make_interval(mins => $3::int)
        WHERE id = $1::uuid AND status = 'sending'`,
      [job.id, error, job.attempts],
    )
    return 'retry'
  }
  await run(
    `UPDATE admin_deferred SET status = 'failed', last_error = $2, payload = payload - 'sealed', updated_at = now()
      WHERE id = $1::uuid AND status = 'sending'`,
    [job.id, error],
  )
  await notify({ job, error }).catch((err: unknown) =>
    console.error('[odklad] upozornění na neúspěch selhalo:', err instanceof Error ? err.name : 'unknown'),
  )
  return 'failed'
}

async function execute(
  job: DeferredJob,
  handlers: DeferredHandlers,
  notify: DeferredNotify,
  memo?: unknown,
): Promise<DeferredOutcome | 'retry'> {
  let outcome: DeferredOutcome | { error: string }
  try {
    const handler = handlers[job.kind]
    if (!handler) throw new Error(`Chybí obsluha pro ${job.kind}.`)
    outcome = await handler(job, memo)
  } catch (err) {
    outcome = { error: err instanceof Error ? `${err.name}: ${err.message}` : 'neznámá chyba' }
  }
  return settle(job, outcome, notify)
}

export type ProcessResult = DeferredOutcome | 'retry' | 'skipped'

/**
 * Pro `after()`: zabere jeden konkrétní záměr, pokud pořád čeká a nadešel mu
 * čas, a doručí ho. `skipped` = zrušený, už vyřízený, nebo ho mezitím posunul
 * novější záměr (ten doručí jeho vlastní `after()`).
 */
export async function processDeferred(
  id: string,
  options: { handlers: DeferredHandlers; notify: DeferredNotify; memo?: unknown },
): Promise<ProcessResult> {
  let rows: AdminRow[]
  try {
    rows = await run(
      `UPDATE admin_deferred SET status = 'sending', attempts = attempts + 1, updated_at = now()
        WHERE id = $1::uuid AND status = 'pending' AND send_after <= now()
        ${RETURNING}`,
      [id],
    )
  } catch (err) {
    if (isMissingDeferred(err)) return 'skipped'
    throw err
  }
  if (!rows[0]) return 'skipped'
  return execute(toJob(rows[0]), options.handlers, options.notify, options.memo)
}

export type DueResult = { sent: number; cancelled: number; failed: number; retried: number; stuck: number }

/**
 * Pro minutový spouštěč: doručí záměry, kterým `after()` nedoběhl. Bere jen
 * ty, které jsou po čase aspoň 20 s (dřív je má šanci doručit `after()`),
 * pozvánku bez zašifrovaného odkazu až po 2 minutách (odkaz zná jen paměť
 * funkce, která ji vytvořila). Zabírá po jednom a jen do vyčerpání času.
 */
export async function processDueDeferred(options: {
  handlers: DeferredHandlers
  notify: DeferredNotify
  limit?: number
  budgetMs?: number
}): Promise<DueResult> {
  const result: DueResult = { sent: 0, cancelled: 0, failed: 0, retried: 0, stuck: 0 }
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 50)
  const deadline = Date.now() + (options.budgetMs ?? 25_000)

  let stuck: AdminRow[]
  try {
    // Záměr, který zůstal viset rozeslaný napůl (spadlá funkce), se znovu
    // naslepo neposílá — e-mail klientovi by mohl přijít dvakrát.
    stuck = await run(
      `UPDATE admin_deferred
          SET status = 'failed', last_error = 'Nejisté, jestli odešlo. Odesílání se přerušilo.',
              payload = payload - 'sealed', updated_at = now()
        WHERE status = 'sending' AND updated_at < now() - interval '10 minutes'
        ${RETURNING}`,
      [],
    )
  } catch (err) {
    if (isMissingDeferred(err)) return result
    throw err
  }
  for (const row of stuck) {
    result.stuck++
    await options
      .notify({ job: toJob(row), error: 'Odesílání se přerušilo, není jisté, jestli zpráva odešla.' })
      .catch(() => undefined)
  }

  const touched: string[] = []
  while (touched.length < limit && Date.now() < deadline) {
    const rows = await run(
      `UPDATE admin_deferred d SET status = 'sending', attempts = d.attempts + 1, updated_at = now()
        WHERE d.id IN (
                SELECT id FROM admin_deferred
                 WHERE status = 'pending' AND send_after <= now() - interval '20 seconds'
                   AND (kind <> 'portal_invite' OR payload ? 'sealed' OR send_after <= now() - interval '2 minutes')
                   AND NOT (id::text = ANY (string_to_array($1, ',')))
                 ORDER BY send_after
                 LIMIT 1
                 FOR UPDATE SKIP LOCKED
              )
        ${RETURNING}`,
      [touched.join(',')],
    )
    const row = rows[0]
    if (!row) break
    const job = toJob(row)
    touched.push(job.id)
    const outcome = await execute(job, options.handlers, options.notify)
    if (outcome === 'sent') result.sent++
    else if (outcome === 'cancelled') result.cancelled++
    else if (outcome === 'failed') result.failed++
    else result.retried++
  }
  return result
}

/** Denní úklid: hotové řádky starší 30 dní. Bez migrace 158 nic. */
export async function purgeDoneDeferred(): Promise<number> {
  try {
    const rows = await run(
      `DELETE FROM admin_deferred
        WHERE status IN ('sent', 'cancelled', 'failed') AND updated_at < now() - interval '30 days'
       RETURNING id`,
      [],
    )
    return rows.length
  } catch (err) {
    if (isMissingDeferred(err)) return 0
    throw err
  }
}
