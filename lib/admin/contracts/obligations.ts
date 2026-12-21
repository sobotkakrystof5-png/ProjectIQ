import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { frame } from '@/lib/ai/untrusted'
import { createNotification } from '@/lib/notifications'
import { sendPlainEmail } from '@/lib/email'
import { pragueToday } from '@/lib/ws/time'
import { addDiaryItems } from '@/lib/admin/diary/store'
import { loadProjectPhases } from '@/lib/admin/phases'
import { aiError, aiGuard, anthropicCaller, logAiCall, SYSTEM_BASE, type ContractAiCaller } from './ai'
import {
  DEADLINE_KEYS,
  OBLIGATION_DETAIL_MAX,
  OBLIGATION_TITLE_MAX,
  cleanSuggestions,
  clientReminderEmail,
  contractDeadlines,
  diaryDayFor,
  dueText,
  nextDue,
  obligationsAiSchema,
  phaseObligations,
  shouldRemind,
  type Obligation,
  type ObligationParty,
} from './obligations-model'
import { cleanLine } from './model'
import { isContractsReady, loadContract, type ContractResult } from './store'

/**
 * Povinnosti ze smluv (R-205, SM06): návrhy po podpisu a importu (etapy
 * zakázky, AI z článků), potvrzení, Hotovo se Zpět, opakování, termíny ze
 * samotné smlouvy a připomínky do zvonku týden a den předem.
 */

const day = (v: unknown): string | null => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null)

function mapObligation(r: Record<string, unknown>): Obligation {
  return {
    id: String(r.id),
    contractId: String(r.contract_id),
    party: r.party === 'client' ? 'client' : 'us',
    title: String(r.title ?? ''),
    detail: r.detail ? String(r.detail) : null,
    dueOn: day(r.due_on),
    recurrence: r.recurrence === 'monthly' || r.recurrence === 'yearly' ? r.recurrence : null,
    recurrenceDay: r.recurrence_day === null || r.recurrence_day === undefined ? null : Number(r.recurrence_day),
    remindDays: Array.isArray(r.remind_days) ? (r.remind_days as unknown[]).map(Number) : [7, 1],
    status: (['suggested', 'active', 'done', 'dropped'] as const).find((s) => s === r.status) ?? 'active',
    source: r.source === 'ai' ? 'ai' : 'manual',
    articleKey: r.article_key ? String(r.article_key) : null,
    clientVisible: r.client_visible !== false,
    doneAt: r.done_at ? (r.done_at instanceof Date ? r.done_at.toISOString() : String(r.done_at)) : null,
    lastRemindedFor: day(r.last_reminded_for),
  }
}

const COLS = `id::text AS id, contract_id::text AS contract_id, party, title, detail, due_on, recurrence, recurrence_day,
  remind_days, status, source, article_key, client_visible, done_at, last_reminded_for`
const O_COLS = `o.id::text AS id, o.contract_id::text AS contract_id, o.party, o.title, o.detail, o.due_on, o.recurrence, o.recurrence_day,
  o.remind_days, o.status, o.source, o.article_key, o.client_visible, o.done_at, o.last_reminded_for`

export async function loadObligations(contractId: string): Promise<Obligation[]> {
  const rows = await adminDb
    .batch([{ text: `SELECT ${COLS} FROM contract_obligations WHERE contract_id = $1 ORDER BY due_on NULLS LAST, created_at`, params: [contractId] }])
    .then(([r]) => r)
    .catch(() => [])
  return rows.map(mapObligation)
}

// ---------------------------------------------------------------- Ruční změny

export type ObligationInput = {
  title: string
  detail: string | null
  dueOn: string | null
  party: ObligationParty
  monthlyDay: number | null
  clientVisible: boolean
}

function clean(input: ObligationInput) {
  const title = cleanLine(input.title, OBLIGATION_TITLE_MAX)
  const monthly = input.monthlyDay && input.monthlyDay >= 1 && input.monthlyDay <= 31 ? input.monthlyDay : null
  return {
    title,
    detail: input.detail ? cleanLine(input.detail, OBLIGATION_DETAIL_MAX) || null : null,
    dueOn: input.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(input.dueOn) ? input.dueOn : null,
    party: input.party,
    recurrence: monthly ? 'monthly' : null,
    recurrenceDay: monthly,
    clientVisible: input.clientVisible,
  }
}

export async function addObligation(contractId: string, input: ObligationInput): Promise<ContractResult<{ id: string }>> {
  const c = clean(input)
  if (!c.title) return { ok: false, error: 'Napište, co je potřeba udělat.' }
  if (c.recurrence && !c.dueOn) return { ok: false, error: 'U opakované povinnosti vyplňte první termín.' }
  const rows = await adminDb<{ id: string }>`
    INSERT INTO contract_obligations (contract_id, party, title, detail, due_on, recurrence, recurrence_day, status, source, client_visible)
    SELECT id, ${c.party}, ${c.title}, ${c.detail}, ${c.dueOn}, ${c.recurrence}, ${c.recurrenceDay}, 'active', 'manual', ${c.clientVisible}
      FROM contracts WHERE id = ${contractId}
    RETURNING id::text AS id
  `
  return rows[0] ? { ok: true, id: rows[0].id } : { ok: false, error: 'Smlouva nenalezena.' }
}

export async function updateObligation(id: string, input: ObligationInput): Promise<ContractResult> {
  const c = clean(input)
  if (!c.title) return { ok: false, error: 'Napište, co je potřeba udělat.' }
  if (c.recurrence && !c.dueOn) return { ok: false, error: 'U opakované povinnosti vyplňte první termín.' }
  const rows = await adminDb`
    UPDATE contract_obligations SET title = ${c.title}, detail = ${c.detail}, due_on = ${c.dueOn}, party = ${c.party},
           recurrence = ${c.recurrence}, recurrence_day = ${c.recurrenceDay}, client_visible = ${c.clientVisible}, updated_at = now()
     WHERE id = ${id} AND article_key IS DISTINCT FROM ${DEADLINE_KEYS.end} AND article_key IS DISTINCT FROM ${DEADLINE_KEYS.notice}
    RETURNING id
  `
  return rows[0] ? { ok: true } : { ok: false, error: 'Tuhle povinnost upravíte změnou platnosti smlouvy.' }
}

export type ObligationSnapshot = { status: Obligation['status']; dueOn: string | null; doneAt: string | null; lastRemindedFor: string | null }

async function snapshot(id: string): Promise<ObligationSnapshot | null> {
  const rows = await adminDb.batch([{ text: `SELECT ${COLS} FROM contract_obligations WHERE id = $1`, params: [id] }]).then(([r]) => r)
  if (!rows[0]) return null
  const o = mapObligation(rows[0])
  return { status: o.status, dueOn: o.dueOn, doneAt: o.doneAt, lastRemindedFor: o.lastRemindedFor }
}

/** Potvrdit návrh, zahodit, nebo Hotovo. Vrací předchozí stav pro Zpět. */
export async function setObligationStatus(
  id: string,
  action: 'confirm' | 'drop' | 'done',
): Promise<ContractResult<{ before: ObligationSnapshot; nextDueOn: string | null }>> {
  const rows = await adminDb.batch([{ text: `SELECT ${COLS} FROM contract_obligations WHERE id = $1`, params: [id] }]).then(([r]) => r)
  if (!rows[0]) return { ok: false, error: 'Povinnost nenalezena.' }
  const o = mapObligation(rows[0])
  const before: ObligationSnapshot = { status: o.status, dueOn: o.dueOn, doneAt: o.doneAt, lastRemindedFor: o.lastRemindedFor }
  if (action === 'confirm') {
    if (o.status !== 'suggested') return { ok: false, error: 'Povinnost už není návrh.' }
    await adminDb`UPDATE contract_obligations SET status = 'active', updated_at = now() WHERE id = ${id}`
    return { ok: true, before, nextDueOn: o.dueOn }
  }
  if (action === 'drop') {
    await adminDb`UPDATE contract_obligations SET status = 'dropped', updated_at = now() WHERE id = ${id}`
    return { ok: true, before, nextDueOn: null }
  }
  if (o.status !== 'active') return { ok: false, error: 'Hotovo jde jen u platné povinnosti.' }
  const next = nextDue(o)
  if (next) {
    await adminDb`UPDATE contract_obligations SET due_on = ${next}, done_at = now(), last_reminded_for = NULL, updated_at = now() WHERE id = ${id}`
  } else {
    await adminDb`UPDATE contract_obligations SET status = 'done', done_at = now(), updated_at = now() WHERE id = ${id}`
  }
  return { ok: true, before, nextDueOn: next }
}

export async function restoreObligation(id: string, before: ObligationSnapshot): Promise<ContractResult> {
  const rows = await adminDb`
    UPDATE contract_obligations SET status = ${before.status}, due_on = ${before.dueOn}, done_at = ${before.doneAt},
           last_reminded_for = ${before.lastRemindedFor}, updated_at = now()
     WHERE id = ${id} RETURNING id
  `
  return rows[0] ? { ok: true } : { ok: false, error: 'Povinnost nenalezena.' }
}

/** Přidat do Efektivity (R-189): úkol na den termínu s odkazem na zakázku smlouvy. */
export async function addObligationToDiary(id: string, today: string = pragueToday()): Promise<ContractResult<{ day: string }>> {
  const rows = await adminDb<{ title: string; due_on: string | Date | null; project_id: string | null; client: string | null }>`
    SELECT o.title, o.due_on, c.project_id::text AS project_id, p.client_name AS client
      FROM contract_obligations o JOIN contracts c ON c.id = o.contract_id LEFT JOIN projects p ON p.id = c.project_id
     WHERE o.id = ${id}
  `
  const r = rows[0]
  if (!r) return { ok: false, error: 'Povinnost nenalezena.' }
  const due = day(r.due_on) ?? today
  const target = diaryDayFor(due, today)
  const res = await addDiaryItems(
    target,
    [{ text: r.title, link: r.project_id ? { kind: 'project', id: r.project_id, label: r.client ?? 'Zakázka', state: 'confirmed' } : null }],
    'assistant',
  )
  return res.ok ? { ok: true, day: target } : { ok: false, error: 'error' in res ? res.error : 'Do Efektivity se to nepovedlo přidat.' }
}

// ---------------------------------------------------------------- Termíny ze smlouvy

/** Konec platnosti a poslední den výpovědi jako povinnosti (srovná se po každé změně platnosti). */
export async function syncDeadlineObligations(contractId: string): Promise<void> {
  const rows = await adminDb<{ status: string; valid_to: string | Date | null; notice_days: number | null; auto_renew: boolean }>`
    SELECT status, valid_to, notice_days, auto_renew FROM contracts WHERE id = ${contractId}
  `
  const c = rows[0]
  if (!c) return
  const live = c.status === 'signed' || c.status === 'active'
  const wanted = live ? contractDeadlines({ validTo: day(c.valid_to), noticeDays: c.notice_days, autoRenew: c.auto_renew }) : []
  const queries = [DEADLINE_KEYS.end, DEADLINE_KEYS.notice].map((key) => {
    const w = wanted.find((x) => x.key === key)
    return w
      ? q`INSERT INTO contract_obligations (contract_id, party, title, due_on, status, source, article_key, client_visible)
          SELECT ${contractId}, 'us', ${w.title}, ${w.dueOn}, 'active', 'manual', ${key}, false
           WHERE NOT EXISTS (SELECT 1 FROM contract_obligations WHERE contract_id = ${contractId} AND article_key = ${key})`
      : q`UPDATE contract_obligations SET status = 'dropped', updated_at = now()
           WHERE contract_id = ${contractId} AND article_key = ${key} AND status IN ('active', 'suggested')`
  })
  const updates = wanted.map(
    (w) => q`UPDATE contract_obligations SET title = ${w.title}, due_on = ${w.dueOn},
                    status = CASE WHEN status = 'dropped' THEN 'active' ELSE status END,
                    last_reminded_for = CASE WHEN due_on IS DISTINCT FROM ${w.dueOn}::date THEN NULL ELSE last_reminded_for END,
                    updated_at = now()
              WHERE contract_id = ${contractId} AND article_key = ${w.key} AND status <> 'done'`,
  )
  await adminDb.batch([...queries, ...updates])
}

// ---------------------------------------------------------------- Návrhy

/** Po podpisu a importu: povinnosti z etap zakázky a (s AI) z článků. Vrací počet nových návrhů. */
export async function suggestObligations(
  contractId: string,
  opts: { caller?: ContractAiCaller; now?: Date; useAi?: boolean } = {},
): Promise<ContractResult<{ added: number; note: string | null }>> {
  const now = opts.now ?? new Date()
  const today = pragueToday(now)
  const contract = await loadContract(contractId)
  if (!contract) return { ok: false, error: 'Smlouva nenalezena.' }
  const articles = contract.current?.articles ?? []

  type Row = { party: ObligationParty; title: string; detail: string | null; dueOn: string | null; recurrence: string | null; recurrenceDay: number | null; articleKey: string | null; source: 'ai' | 'manual' }
  const rows: Row[] = []
  if (contract.kind === 'dilo' && contract.projectId) {
    const phases = (await loadProjectPhases(contract.projectId).catch(() => null)) ?? []
    for (const p of phaseObligations(phases.map((x) => ({ name: x.name, dueDate: x.dueDate })), today)) {
      rows.push({ party: 'us', title: p.title, detail: null, dueOn: p.dueOn, recurrence: null, recurrenceDay: null, articleKey: null, source: 'manual' })
    }
  }

  let note: string | null = null
  if (opts.useAi !== false && articles.length > 0) {
    const blocked = await aiGuard(now)
    if (blocked) note = blocked
    else {
      try {
        const user = [
          `Dnešní datum: ${today}. Smlouva: ${contract.title}. Strany: VIZEON (us) a klient (client).`,
          frame('smlouva', articles.map((a) => `[${a.key}] ${a.title}\n${a.body}`).join('\n\n'), 30000),
          frame('kolonky', JSON.stringify(contract.current?.values ?? {}), 8000),
          'Vypiš povinnosti s termínem nebo pravidelným opakováním, které ze smlouvy plynou. Etapy díla a konec platnosti už systém má, ty vynech.',
        ].join('\n\n')
        const res = await (opts.caller ?? anthropicCaller)({ role: 'fast', system: SYSTEM_BASE, user, schema: obligationsAiSchema, maxTokens: 3000 })
        await logAiCall(contract.id, 'obligations', res.model, res.inputTokens, res.outputTokens)
        if (res.output) {
          for (const s of cleanSuggestions(res.output, articles.map((a) => a.key), today)) rows.push({ ...s, source: 'ai' })
        }
      } catch (err) {
        note = aiError(err)
      }
    }
  }
  if (rows.length === 0) return { ok: true, added: 0, note }

  const inserted = await adminDb.batch(
    rows.map(
      (r) => q`INSERT INTO contract_obligations (contract_id, party, title, detail, due_on, recurrence, recurrence_day, status, source, article_key)
               SELECT ${contract.id}, ${r.party}, ${r.title}, ${r.detail}, ${r.dueOn}, ${r.recurrence}, ${r.recurrenceDay}, 'suggested', ${r.source}, ${r.articleKey}
                WHERE NOT EXISTS (SELECT 1 FROM contract_obligations
                                   WHERE contract_id = ${contract.id} AND lower(title) = lower(${r.title}) AND due_on IS NOT DISTINCT FROM ${r.dueOn}::date)
               RETURNING id`,
    ),
  )
  return { ok: true, added: inserted.reduce((n, r) => n + r.length, 0), note }
}

// ---------------------------------------------------------------- Připomínky

/** Denně: srovná termíny ze smluv a pošle do zvonku, co je za týden a zítra. */
export async function remindObligations(now: Date = new Date()): Promise<{ reminded: number; clientReminded: number }> {
  if (!(await isContractsReady())) return { reminded: 0, clientReminded: 0 }
  const today = pragueToday(now)
  const live = await adminDb<{ id: string }>`SELECT id::text AS id FROM contracts WHERE status IN ('signed', 'active')`
  for (const c of live) await syncDeadlineObligations(c.id)

  const [rows] = await adminDb.batch([
    {
      text: `SELECT ${O_COLS}, coalesce(c.number, c.title) AS contract_name
               FROM contract_obligations o JOIN contracts c ON c.id = o.contract_id
              WHERE o.status = 'active' AND o.due_on IS NOT NULL AND c.status IN ('signed', 'active')
                AND o.due_on BETWEEN $1::date AND ($1::date + 31)`,
      params: [today],
    },
  ])
  let reminded = 0
  for (const r of rows) {
    const o = mapObligation(r)
    if (!shouldRemind(o, today)) continue
    const marked = await adminDb`
      UPDATE contract_obligations SET last_reminded_for = ${today} WHERE id = ${o.id} AND last_reminded_for IS DISTINCT FROM ${today}::date RETURNING id
    `
    if (!marked[0]) continue
    await createNotification({
      type: 'contract_obligation_due',
      title: `${o.party === 'client' ? 'Klient: ' : ''}${o.title} (${dueText(o.dueOn!, today)})`,
      body: `Ze smlouvy ${String(r.contract_name ?? '')}.`,
      link: `/dashboard/smlouvy/${o.contractId}#povinnosti`,
    })
    reminded++
  }
  const clientReminded = await remindClients(today)
  return { reminded, clientReminded }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Připomínka klientovi e-mailem (SM07): jen u smluv se zapnutým
 * `client_reminders`, jen povinnosti klienta, jen viditelné a nejvýš jednou za den.
 * Adresa: kam šla smlouva, jinak e-mail smluvní strany.
 */
async function remindClients(today: string): Promise<number> {
  const [rows] = await adminDb.batch([
    {
      text: `SELECT ${O_COLS}, o.client_reminded_for, coalesce(c.number, c.title) AS contract_name,
                    coalesce(nullif(c.sent_to, ''), c.counterparty->>'email') AS email,
                    coalesce(c.our_party->>'name', '') AS sender,
                    (c.client_visible AND c.project_id IS NOT NULL) AS client_space
               FROM contract_obligations o JOIN contracts c ON c.id = o.contract_id
              WHERE o.party = 'client' AND o.status = 'active' AND o.client_visible AND o.due_on IS NOT NULL
                AND c.client_reminders AND c.status IN ('signed', 'active')
                AND o.due_on BETWEEN $1::date AND ($1::date + 31)`,
      params: [today],
    },
  ])
  let sent = 0
  for (const r of rows) {
    const o = mapObligation(r)
    const email = String(r.email ?? '').trim()
    if (!EMAIL_RE.test(email) || email.length > 254) continue
    if (!shouldRemind({ ...o, lastRemindedFor: day(r.client_reminded_for) }, today)) continue
    const marked = await adminDb`
      UPDATE contract_obligations SET client_reminded_for = ${today}
       WHERE id = ${o.id} AND client_reminded_for IS DISTINCT FROM ${today}::date RETURNING id
    `
    if (!marked[0]) continue
    const mail = clientReminderEmail({
      title: o.title,
      detail: o.detail,
      dueOn: o.dueOn!,
      today,
      contractName: String(r.contract_name ?? ''),
      senderName: String(r.sender ?? '').replace(/\s*\(.*\)\s*$/, ''),
      clientSpace: r.client_space === true,
    })
    const ok = await sendPlainEmail({ to: email, subject: mail.subject, text: mail.text })
    if (!ok) {
      await adminDb`UPDATE contract_obligations SET client_reminded_for = NULL WHERE id = ${o.id}`
      await createNotification({
        type: 'contract_obligation_due',
        title: `Připomínka klientovi neodešla: ${o.title}`,
        body: `Ze smlouvy ${String(r.contract_name ?? '')}. Zkusí se znovu zítra.`,
        link: `/dashboard/smlouvy/${o.contractId}#povinnosti`,
      })
      continue
    }
    sent++
  }
  return sent
}

/** Zapnout nebo vypnout připomínky klientovi e-mailem u jedné smlouvy. */
export async function setClientReminders(contractId: string, on: boolean): Promise<ContractResult<{ previous: boolean }>> {
  if (!(await isContractsReady())) return { ok: false, error: 'Smlouvy ještě nejsou připravené v databázi.' }
  const rows = await adminDb<{ previous: boolean }>`
    UPDATE contracts c SET client_reminders = ${on}, updated_at = now()
      FROM (SELECT id, client_reminders AS previous FROM contracts WHERE id = ${contractId}) old
     WHERE c.id = old.id
    RETURNING old.previous
  `
  if (!rows[0]) return { ok: false, error: 'Smlouva neexistuje.' }
  return { ok: true, previous: rows[0].previous === true }
}
