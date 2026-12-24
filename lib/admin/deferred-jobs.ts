import 'server-only'
import { after } from 'next/server'
import { adminDb } from '@/lib/admin/db'
import {
  DEFERRED_MAX_ATTEMPTS,
  enqueueDeferred,
  processDeferred,
  processDueDeferred,
  type DeferredHandler,
  type DeferredHandlers,
  type DeferredJob,
  type DeferredKind,
  type DeferredNotify,
  type DueResult,
  type ProcessResult,
} from '@/lib/admin/deferred'
import { decryptSecret, encryptSecret } from '@/lib/admin/google/crypto'
import { deleteMeetingInGoogle } from '@/lib/admin/meetings/google'
import { sendMeetingCancellation, type CancellationNotice } from '@/lib/admin/meeting-reminders'
import { sendGuestInvite } from '@/lib/admin/meetings/guests'
import { sendReportNow } from '@/lib/admin/sites/reports'
import { sendContractNow } from '@/lib/admin/contracts/send'
import { prepareProjectDoneDraft } from '@/lib/admin/invoice-drafts'
import { sendPhaseEmailIfDue } from '@/lib/admin/phase-email'
import { sendProjectChangeEmail } from '@/lib/admin/project-email'
import { claimDetractorAlert } from '@/lib/admin/survey-answers'
import { alertDetractor } from '@/lib/admin/survey-notify'
import { sendSurveyRequest } from '@/lib/admin/surveys'
import { projectPath } from '@/lib/lead-origins'
import { createNotification } from '@/lib/notifications'
import { deliverPortalInvite, type PortalInviteDelivery } from '@/lib/portal/project-access'
import { deliverTeamInvite, type TeamInviteDelivery } from '@/lib/admin/team/service'
import { deliverTaskNotice } from '@/lib/admin/team/tasks'
import type { ProjectStatus } from '@/lib/types'

/**
 * Co který druh odložené zprávy dělá (plán Z6, fronta `lib/admin/deferred.ts`).
 *
 * Každá obsluha si stav přečte z databáze znovu, takže „Zpět", které zrušení
 * záměru nestihlo, zprávu stejně zastaví. Výjimka = přechodná chyba (zkusí se
 * znovu), `cancelled` = už není co poslat.
 */

type ProjectRow = {
  status: ProjectStatus
  progress: number
  client_name: string
  client_email: string | null
  project_url: string | null
  public_token: string
}

async function loadProject(id: string): Promise<ProjectRow | null> {
  const [rows] = await adminDb.batch([
    {
      text: `SELECT status, progress, client_name, client_email, project_url, public_token::text AS public_token
               FROM projects WHERE id = $1::uuid`,
      params: [id],
    },
  ])
  const row = rows[0]
  return row ? ({ ...row, progress: Number(row.progress ?? 0) } as unknown as ProjectRow) : null
}

const FINISHED: ProjectStatus[] = ['done', 'paid']

/**
 * E-mail klientovi po změně zakázky.
 * `stage` (změna stavu jedním klikem): jen když zakázka pořád má cílový stav.
 * `update` (uložení formuláře, které zakázku dokončilo): vždy, s aktuálními údaji.
 * Hotová nebo zaplacená zakázka dostane místo zprávy dotazník, pokud ještě neodešel.
 */
async function projectEmail(job: DeferredJob) {
  const p = await loadProject(job.refId)
  if (!p) return 'cancelled' as const
  const target = typeof job.payload.status === 'string' ? (job.payload.status as ProjectStatus) : null
  if (job.payload.mode === 'stage' && p.status !== target) return 'cancelled' as const
  if (FINISHED.includes(p.status) && (await sendSurveyRequest(job.refId))) return 'sent' as const
  if (!p.client_email) return 'cancelled' as const
  if (!(await sendProjectChangeEmail(p, 'updated'))) throw new Error('Zpráva klientovi neodešla.')
  return 'sent' as const
}

type SealedInvite = Omit<PortalInviteDelivery, 'expiresAt'> & { expiresAt: string | null }

function openInvite(payload: Record<string, unknown>): PortalInviteDelivery | null {
  if (typeof payload.sealed !== 'string') return null
  const data = JSON.parse(decryptSecret(payload.sealed)) as SealedInvite
  return { ...data, expiresAt: data.expiresAt ? new Date(data.expiresAt) : null }
}

// Pozvánka hostovi schůzky (R-177): stav čte z řádku hosta, „Zpět" ji zastaví
// i tehdy, když zrušení záměru nestihlo. Přechodnou chybu zkusí fronta znovu.
const meetingInvite: DeferredHandler = async (job) => {
  const last = job.attempts >= DEFERRED_MAX_ATTEMPTS
  const res = await sendGuestInvite(job.refId, { onFail: last ? 'mark' : 'retry' })
  if (res === 'sent') return 'sent'
  if (res === 'skipped') return 'cancelled'
  await createNotification({
    type: 'meeting_reminder_failed',
    title: 'Pozvánka na schůzku neodešla',
    body: 'Zkuste ji poslat znovu z detailu schůzky v kalendáři.',
    link: '/dashboard/calendar',
  })
  return 'failed'
}

export const DEFERRED_HANDLERS: DeferredHandlers = {
  meeting_invite: meetingInvite,

  // Podepsaná smlouva klientovi (R-205): stav čte znovu, Zpět ji zastaví i bez zrušení záměru.
  contract_send: async (job) => sendContractNow(job.refId),

  // Zpráva o webu klientovi (R-213): zabere koncept s `send_to`, Zpět ho vymaže, takže nic nepošle.
  site_report_send: async (job) => sendReportNow(job.refId),

  // Pozvánka do týmu (R-214). Odkaz s kódem zná paměť `after()`, nebo
  // zašifrovaná kopie v řádku; bez obojího se poslat nedá.
  team_invite: async (job, memo) => {
    const delivery = (memo as TeamInviteDelivery | undefined) ?? openSealed<TeamInviteDelivery>(job.payload)
    if (!delivery) {
      await createNotification({
        type: 'team_invite_failed',
        title: 'Pozvánka do týmu neodešla',
        body: 'Odeslání se přerušilo. Pošlete prosím pozvánku znovu v sekci Tým.',
        link: '/dashboard/tym',
      })
      return 'failed'
    }
    // `deliverTeamInvite` neúspěch sama nahlásí, proto se neopakuje.
    return deliverTeamInvite(delivery)
  },

  // Úkol týmu (R-214, TM04): ref = záznam historie; Zpět ho smaže, pak nic neodejde.
  team_task_notice: async (job) => deliverTaskNotice(job.refId),

  project_email: projectEmail,

  // Uzavření zakázky (AD16). Uzavření posílalo dotazník i před migrací 112.
  survey_request: async (job) =>
    (await sendSurveyRequest(job.refId, { fallbackWithoutColumn: true })) ? 'sent' : 'cancelled',

  // Hotová zakázka → koncept faktury na doplatek (R-117). Stav čte znovu.
  invoice_draft_done: async (job) => {
    const id = await prepareProjectDoneDraft(job.refId)
    if (!id) return 'cancelled'
    await createNotification({
      type: 'invoice_draft',
      title: 'Faktura ke schválení',
      body: 'Zakázka je hotová, koncept faktury na to, co zbývá, čeká ve Fakturách.',
      link: '/dashboard/faktury',
    })
    return 'sent'
  },

  // Nízká známka bez dokončeného formuláře (R-119). Zámek zajistí jedno upozornění.
  detractor_alert: async (job) => {
    const alert = await claimDetractorAlert(job.refId, { onlyUnfinished: true })
    if (!alert) return 'cancelled'
    await alertDetractor(alert.answer, alert.project)
    return 'sent'
  },

  // Hotová etapa (KP16, R-128). Nejvýš jednou za 24 h hlídá `sendPhaseEmailIfDue`.
  phase_email: async (job) => {
    const res = await sendPhaseEmailIfDue(job.refId)
    if (res === 'failed') throw new Error('E-mail o etapě neodešel.')
    return res === 'sent' ? 'sent' : 'cancelled'
  },

  // Pozvánka do klientského prostoru (R-161). Odkaz s kódem zná paměť `after()`,
  // nebo zašifrovaná kopie v řádku. Bez obojího se poslat nedá.
  portal_invite: async (job, memo) => {
    const delivery = (memo as PortalInviteDelivery | undefined) ?? openInvite(job.payload)
    if (!delivery) {
      await createNotification({
        type: 'portal_invite_failed',
        title: 'Pozvánka do prostoru neodešla',
        body: 'Odeslání se přerušilo. Pošlete prosím pozvánku znovu z detailu zakázky.',
        link: projectPath(job.refId),
      })
      return 'failed'
    }
    // `deliverPortalInvite` neúspěch sama nahlásí, proto se neopakuje.
    return deliverPortalInvite(delivery)
  },

  // Smazaná schůzka zmizí i z Google Kalendáře, když ji „Zpět" neobnovilo.
  google_event_delete: async (job) => {
    const [back] = await adminDb.batch([
      { text: 'SELECT 1 FROM calendar_events WHERE id = $1::uuid', params: [job.refId] },
    ])
    if (back.length > 0) return 'cancelled'
    const googleId = typeof job.payload.googleEventId === 'string' ? job.payload.googleEventId : null
    if (!googleId) return 'cancelled'
    await deleteMeetingInGoogle(googleId)
    return 'sent'
  },

  // Zrušená schůzka: e-mail a SMS klientovi, když ji „Zpět" neobnovilo.
  // Údaje klienta nese zašifrovaný payload (událost už neexistuje).
  // Schůzka s hosty (migrace 162) má záměr na každého hosta (`ref_id` = host):
  // `scope: 'event'` = zrušená celá schůzka, `scope: 'guest'` = odebraný host.
  meeting_cancel_notice: async (job, memo) => {
    const scope = job.payload.scope
    const eventId = typeof job.payload.eventId === 'string' ? job.payload.eventId : job.refId
    const [back] = await adminDb.batch([
      scope === 'guest'
        ? { text: 'SELECT 1 FROM meeting_guests WHERE id = $1::uuid AND removed_at IS NULL', params: [job.refId] }
        : { text: 'SELECT 1 FROM calendar_events WHERE id = $1::uuid', params: [eventId] },
    ])
    if (back.length > 0) return 'cancelled'
    const notice = (memo as CancellationNotice | undefined) ?? openSealed<CancellationNotice>(job.payload)
    if (!notice) return 'cancelled'
    const res = await sendMeetingCancellation(notice, { smsAllowed: job.attempts >= DEFERRED_MAX_ATTEMPTS })
    if (res.email === 'failed') throw new Error(res.error ?? 'E-mail o zrušení neodešel.')
    if (res.sms === 'failed') {
      // SMS se znovu naslepo neposílá, jen se ozve upozornění.
      await createNotification({
        type: 'meeting_reminder_failed',
        title: 'SMS o zrušení schůzky neodešla',
        body: (res.error ?? '').slice(0, 500),
        link: '/dashboard/calendar',
      })
    }
    return res.email === 'none' && res.sms === 'none' ? 'cancelled' : 'sent'
  },
}

function openSealed<T>(payload: Record<string, unknown>): T | null {
  if (typeof payload.sealed !== 'string') return null
  try {
    return JSON.parse(decryptSecret(payload.sealed)) as T
  } catch {
    return null
  }
}

/** Zašifrovaná kopie údajů pro spouštěč. Bez `GOOGLE_TOKEN_KEY` se neukládá nic. */
export function sealPayload(data: unknown): Record<string, unknown> {
  try {
    return { sealed: encryptSecret(JSON.stringify(data)) }
  } catch {
    return {}
  }
}

const KIND_LABELS: Record<DeferredKind, string> = {
  project_email: 'Zpráva klientovi o zakázce',
  survey_request: 'Dotazník spokojenosti',
  invoice_draft_done: 'Koncept faktury',
  detractor_alert: 'Upozornění na nespokojeného klienta',
  phase_email: 'E-mail o hotové etapě',
  portal_invite: 'Pozvánka do prostoru',
  google_event_delete: 'Smazání schůzky v Google Kalendáři',
  meeting_cancel_notice: 'Zpráva klientovi o zrušení schůzky',
  meeting_invite: 'Pozvánka na schůzku',
  contract_send: 'Smlouva klientovi',
  site_report_send: 'Zpráva o webu klientovi',
  team_invite: 'Pozvánka do týmu',
  team_task_notice: 'Upozornění na úkol v týmu',
}

function failureLink(job: DeferredJob): string {
  if (job.kind === 'detractor_alert') return '/dashboard/profil'
  if (job.kind === 'contract_send') return `/dashboard/smlouvy/${job.refId}`
  if (job.kind === 'site_report_send') return '/dashboard/sprava'
  if (job.kind === 'team_invite' || job.kind === 'team_task_notice') return '/dashboard/tym'
  if (job.kind === 'google_event_delete' || job.kind === 'meeting_cancel_notice' || job.kind === 'meeting_invite') {
    return '/dashboard/calendar'
  }
  return projectPath(job.refId)
}

export const notifyDeferredFailure: DeferredNotify = async ({ job, error }) => {
  await createNotification({
    type: 'deferred_failed',
    title: `${KIND_LABELS[job.kind]} neodešlo`,
    body: `Zkusil jsem to ${job.attempts}×. ${error}`.slice(0, 500),
    link: failureLink(job),
  })
}

export type DeferInput = {
  kind: DeferredKind
  refId: string
  delayMs: number
  payload?: Record<string, unknown>
  /** Údaje jen pro `after()` této funkce (odkaz pozvánky). Do databáze nejdou. */
  memo?: unknown
}

/**
 * Smazaná schůzka zmizí v Googlu až po vypršení „Zpět" (toast drží 6 s)
 * a jen když ji „Zpět" neobnovilo — obnova vrací stejné id.
 */
export const GOOGLE_DELETE_DELAY_MS = 10_000

/** Rezerva na rozdíl hodin mezi funkcí a databází: zabírá se až po `send_after`. */
const CLOCK_MARGIN_MS = 1_000

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Zapíše záměr a po odkladu ho zkusí doručit v `after()`. Když `after()`
 * nedoběhne, doručí ho minutový spouštěč. Bez migrace 158 (nebo když zápis
 * záměru selže) pošle zprávu postaru jen z paměti, ať se akce nerozbije.
 */
export async function deferAfterUndo(input: DeferInput): Promise<void> {
  let id: string | null = null
  try {
    id = await enqueueDeferred(input)
  } catch (err) {
    console.error('[odklad] záměr se nepodařilo zapsat, jde to postaru:', err instanceof Error ? err.name : 'unknown')
  }
  const delay = Math.max(0, input.delayMs)
  if (id) {
    const jobId = id
    after(async () => {
      if (delay > 0) await sleep(delay + CLOCK_MARGIN_MS)
      await runDeferredNow(jobId, input.memo)
    })
    return
  }
  // Postaru: bez fronty zpráva přežije jen tehdy, když `after()` doběhne.
  after(async () => {
    if (delay > 0) await sleep(delay)
    const job: DeferredJob = { id: 'bez-fronty', kind: input.kind, refId: input.refId, payload: input.payload ?? {}, attempts: 1 }
    try {
      await DEFERRED_HANDLERS[input.kind](job, input.memo)
    } catch (err) {
      console.error(`[odklad] ${input.kind} bez fronty selhalo:`, err instanceof Error ? err.message : 'unknown')
    }
  })
}

/** Doručí jeden záměr (pro `after()` a testy). */
export async function runDeferredNow(id: string, memo?: unknown): Promise<ProcessResult> {
  try {
    return await processDeferred(id, { handlers: DEFERRED_HANDLERS, notify: notifyDeferredFailure, memo })
  } catch (err) {
    console.error('[odklad] doručení selhalo:', err instanceof Error ? err.name : 'unknown')
    return 'skipped'
  }
}

/** Minutový spouštěč: záměry, kterým `after()` nedoběhl. */
export function processDueDeferredJobs(options: { limit?: number; budgetMs?: number } = {}): Promise<DueResult> {
  return processDueDeferred({ handlers: DEFERRED_HANDLERS, notify: notifyDeferredFailure, ...options })
}

/**
 * Zašifrovaná kopie pozvánky pro spouštěč (odkaz obsahuje kód). Bez klíče
 * `GOOGLE_TOKEN_KEY` se neukládá nic a pozvánku pošle jen `after()`.
 */
export function sealInvite(delivery: PortalInviteDelivery): Record<string, unknown> {
  try {
    const data: SealedInvite = { ...delivery, expiresAt: delivery.expiresAt ? delivery.expiresAt.toISOString() : null }
    return { sealed: encryptSecret(JSON.stringify(data)) }
  } catch {
    return {}
  }
}
