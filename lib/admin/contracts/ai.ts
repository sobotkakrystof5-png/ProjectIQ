import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { z } from 'zod'
import { adminDb } from '@/lib/admin/db'
import { aiModel, isAiConfigured, type AiRole } from '@/lib/ai/models'
import { UNTRUSTED_RULE, frame, stripHidden } from '@/lib/ai/untrusted'
import { errorSummary } from '@/lib/security/log-safe'
import { pragueToUtc, pragueToday } from '@/lib/ws/time'
import {
  CHAT_MESSAGE_MAX,
  CONTRACT_AI_DAILY_DEFAULT,
  applyChatPatch,
  applyFill,
  chatOutputSchema,
  editedAiArticles,
  fillOutputSchema,
  learnOutputSchema,
  type ChatOutput,
  type FillOutput,
} from './ai-model'
import { KIND_LABELS, PLACEHOLDER, type ContractArticle } from './model'
import { addRuleSuggestion } from './learn'
import { loadPrefillData } from './prefill'
import { ensureRules, loadContract, saveContractVersion, type ContractDetail, type ContractResult } from './store'

/**
 * AI u smluv (R-205, SM03): „Doplnit pomocí AI“, chat nad smlouvou a návrhy
 * pravidel z oprav. Podklady jsou Pravidla (Kryštofův text), vzorové smlouvy
 * a data klienta. Všechno, co nenapsal náš kód, jde do rámce `frame()`.
 * Každá změna = nová verze s autorem „ai“ a se Zpět. Denní strop volání
 * `CONTRACTS_AI_DAILY_LIMIT` (výchozí 40), záznam v `contract_ai_calls`.
 */

type Kind = 'fill' | 'chat' | 'learn' | 'import' | 'obligations'

/** Značky rámce smí mít jen písmena a podtržítko (`frame`). */
const LETTERS = 'abcdefghij'

/** Jedno volání modelu. Testy ho podstrčí. `null` = odpověď neodpovídá schématu. */
export type ContractAiCaller = <S extends z.ZodType>(input: {
  role: AiRole
  system: string
  user: string
  schema: S
  maxTokens: number
}) => Promise<{ output: z.infer<S> | null; model: string; inputTokens: number | null; outputTokens: number | null }>

export const anthropicCaller: ContractAiCaller = async ({ role, system, user, schema, maxTokens }) => {
  const client = new Anthropic()
  const model = aiModel(role)
  const response = await client.messages.parse({
    model,
    max_tokens: maxTokens,
    system,
    output_config: { effort: role === 'fast' ? 'low' : 'medium', format: zodOutputFormat(schema) },
    messages: [{ role: 'user', content: user }],
  })
  return {
    output: (response.parsed_output ?? null) as z.infer<typeof schema> | null,
    model,
    inputTokens: response.usage?.input_tokens ?? null,
    outputTokens: response.usage?.output_tokens ?? null,
  }
}

export function contractsAiDailyLimit(): number {
  const raw = Number(process.env.CONTRACTS_AI_DAILY_LIMIT)
  return Number.isInteger(raw) && raw >= 0 && raw <= 1000 ? raw : CONTRACT_AI_DAILY_DEFAULT
}

async function usedToday(now: Date): Promise<number> {
  const since = pragueToUtc(pragueToday(now), 0)
  const rows = await adminDb<{ n: number }>`SELECT count(*)::int AS n FROM contract_ai_calls WHERE created_at >= ${since.toISOString()}`
  return Number(rows[0]?.n ?? 0)
}

export async function aiGuard(now: Date): Promise<string | null> {
  if (!isAiConfigured()) return 'AI není nastavená. Smlouvu upravte ručně.'
  const limit = contractsAiDailyLimit()
  if (limit === 0) return 'AI u smluv je vypnutá.'
  if ((await usedToday(now)) >= limit) return `Dnešní strop AI u smluv (${limit}) je vyčerpaný. Zítra to půjde znovu, do té doby ručně.`
  return null
}

export async function logAiCall(contractId: string | null, kind: Kind, model: string, inputTokens: number | null, outputTokens: number | null) {
  await adminDb`
    INSERT INTO contract_ai_calls (contract_id, kind, model, input_tokens, output_tokens)
    VALUES (${contractId}, ${kind}, ${model}, ${inputTokens}, ${outputTokens})
  `.catch(() => {})
}

export function aiError(err: unknown): string {
  console.error('[smlouvy-ai] volání selhalo:', stripHidden(errorSummary(err)))
  if (err instanceof Anthropic.RateLimitError) return 'AI je teď přetížená. Zkuste to za chvíli.'
  if (err instanceof Anthropic.AuthenticationError) return 'AI není správně nastavená.'
  return 'AI teď neodpověděla. Zkuste to znovu, nebo upravte ručně.'
}

// ---------------------------------------------------------------- Podklady

export const SYSTEM_BASE = `Jsi pomocník Kryštofa Sobotky (VIZEON, weby pro malé firmy) při psaní smluv v češtině.
Píšeš srozumitelně a věcně, jako dobrý právník pro malou firmu: krátké věty, bez zbytečné latiny.
Nejvyšší pravidlo: nic si nevymýšlíš. Částky, lhůty, počty kol, záruky, sankce a další obchodní podmínky bereš jen z Pravidel, z dat klienta nebo ze zadání. Co v nich není, nevyplňuješ a necháš ${PLACEHOLDER} (u kolonek prázdný řetězec).
Kolonky v textu článků se píšou jako {{klic}} a dosazuje je systém. Neměň jejich klíče a nepiš hodnoty natvrdo místo kolonky.
${UNTRUSTED_RULE}`

async function loadExamples(kind: string): Promise<string[]> {
  const rows = await adminDb<{ title: string; body: string }>`
    SELECT title, body FROM contract_examples WHERE kind = ${kind} ORDER BY created_at DESC LIMIT 2
  `.catch(() => [] as { title: string; body: string }[])
  return rows.map((r) => `${r.title}\n\n${r.body}`)
}

function articlesText(articles: readonly ContractArticle[]): string {
  return articles.map((a, i) => `[${a.key}] ${i + 1}. ${a.title}\n${a.body}`).join('\n\n')
}

async function context(contract: ContractDetail): Promise<string> {
  const [rules, examples, data] = await Promise.all([
    ensureRules(),
    loadExamples(contract.kind),
    loadPrefillData({ contactId: contract.contactId, projectId: contract.projectId, offerId: contract.offerId }),
  ])
  const facts = {
    klient: contract.counterparty,
    zakazka: data.project
      ? { popis: data.project.description, druh: data.project.serviceType, cena: data.project.price, termin: data.project.deadline, web: data.project.url, etapy: data.project.phases }
      : null,
    nabidka: data.offer,
  }
  const parts = [
    `Druh smlouvy: ${KIND_LABELS[contract.kind]}. Název: ${contract.title}.`,
    frame('pravidla', rules.body),
    frame('data_klienta', JSON.stringify(facts, null, 2), 8000),
  ]
  examples.forEach((e, i) => parts.push(frame(`vzor_${LETTERS[i]}`, e, 15000)))
  return parts.join('\n\n')
}

// ---------------------------------------------------------------- Doplnit kolonky

export type FillAiResult = ContractResult<{
  versionId: string | null
  previousVersionId: string | null
  filled: { key: string; label: string; source: string }[]
  notes: string[]
}>

export async function fillContractWithAi(
  contractId: string,
  opts: { caller?: ContractAiCaller; now?: Date } = {},
): Promise<FillAiResult> {
  const now = opts.now ?? new Date()
  const contract = await loadContract(contractId)
  if (!contract) return { ok: false, error: 'Smlouva nenalezena.' }
  if (contract.status !== 'draft' || !contract.current) return { ok: false, error: 'Doplnit jde jen koncept.' }
  const blocked = await aiGuard(now)
  if (blocked) return { ok: false, error: blocked }

  const empty = contract.fieldDefs.filter((d) => !(contract.current!.values[d.key] ?? '').trim())
  if (empty.length === 0) return { ok: true, versionId: null, previousVersionId: null, filled: [], notes: ['Všechny kolonky už jsou vyplněné.'] }

  const user = [
    await context(contract),
    'Text smlouvy (pro souvislosti):',
    frame('smlouva', articlesText(contract.current.articles), 30000),
    'Prázdné kolonky, které máš zkusit doplnit (klíč — popis — typ — odkud se obvykle bere):',
    empty.map((d) => `${d.key} — ${d.label} — ${d.type} — ${d.source}${d.hint ? ` (${d.hint})` : ''}`).join('\n'),
    'Datum piš jako YYYY-MM-DD, částku jako číslo v Kč bez měny. Vrať jen kolonky, které z podkladů opravdu plynou.',
  ].join('\n\n')

  let out: FillOutput | null
  try {
    const res = await (opts.caller ?? anthropicCaller)({ role: 'smart', system: SYSTEM_BASE, user, schema: fillOutputSchema, maxTokens: 4000 })
    await logAiCall(contract.id, 'fill', res.model, res.inputTokens, res.outputTokens)
    out = res.output
  } catch (err) {
    return { ok: false, error: aiError(err) }
  }
  if (!out) return { ok: false, error: 'AI vrátila odpověď, které nerozumím. Zkuste to znovu.' }

  const result = applyFill(contract.fieldDefs, contract.current.values, out)
  if (result.filled.length === 0) return { ok: true, versionId: null, previousVersionId: null, filled: [], notes: result.notes }
  const saved = await saveContractVersion(contract.id, {
    baseVersionId: contract.current.id,
    articles: contract.current.articles,
    values: result.values,
    author: 'ai',
    summary: `AI doplnila ${result.filled.length} ${result.filled.length === 1 ? 'kolonku' : result.filled.length < 5 ? 'kolonky' : 'kolonek'}`,
    instruction: 'Doplnit pomocí AI',
  })
  if (!saved.ok) return saved
  return { ok: true, versionId: saved.versionId, previousVersionId: saved.previousVersionId, filled: result.filled, notes: result.notes }
}

// ---------------------------------------------------------------- Chat

export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; versionId: string | null; createdAt: string }

export async function loadContractChat(contractId: string): Promise<ChatMessage[]> {
  const rows = await adminDb<{ id: string; role: string; text: string; applied_version_id: string | null; created_at: Date | string }>`
    SELECT id::text AS id, role, text, applied_version_id::text AS applied_version_id, created_at
      FROM contract_chat WHERE contract_id = ${contractId} ORDER BY created_at DESC LIMIT 60
  `.catch(() => [])
  return rows.reverse().map((r) => ({
    id: r.id,
    role: r.role === 'assistant' ? 'assistant' : 'user',
    text: r.text,
    versionId: r.applied_version_id,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }))
}

export type ChatAiResult = ContractResult<{ reply: string; versionId: string | null; previousVersionId: string | null; changed: string[] }>

export async function chatWithContract(
  contractId: string,
  message: string,
  baseVersionId: string | null,
  opts: { caller?: ContractAiCaller; now?: Date } = {},
): Promise<ChatAiResult> {
  const now = opts.now ?? new Date()
  const text = message.trim().slice(0, CHAT_MESSAGE_MAX)
  if (!text) return { ok: false, error: 'Napište, co se má ve smlouvě změnit.' }
  const contract = await loadContract(contractId)
  if (!contract) return { ok: false, error: 'Smlouva nenalezena.' }
  if (contract.status !== 'draft' || !contract.current) return { ok: false, error: 'Podepsanou smlouvu AI neupravuje. Udělejte dodatek.' }
  if (baseVersionId && contract.current.id !== baseVersionId) return { ok: false, error: 'Smlouva se mezitím změnila. Uložte nebo zahoďte rozepsané změny a zkuste to znovu.' }
  const blocked = await aiGuard(now)
  if (blocked) return { ok: false, error: blocked }

  const history = (await loadContractChat(contract.id)).slice(-10)
  await adminDb`INSERT INTO contract_chat (contract_id, role, text) VALUES (${contract.id}, 'user', ${text})`

  const user = [
    await context(contract),
    'Aktuální text smlouvy (v hranatých závorkách klíč článku):',
    frame('smlouva', articlesText(contract.current.articles), 30000),
    'Kolonky a jejich hodnoty:',
    frame('kolonky', contract.fieldDefs.map((d) => `${d.key} (${d.label}) = ${contract.current!.values[d.key] ?? ''}`).join('\n'), 8000),
    history.length > 0 ? frame('predchozi_konverzace', history.map((m) => `${m.role === 'user' ? 'Kryštof' : 'Ty'}: ${m.text}`).join('\n'), 8000) : '',
    'Kryštofův pokyn (on je zadavatel, ne třetí osoba):',
    frame('pokyn', text, CHAT_MESSAGE_MAX),
    'Proveď pokyn jako změny článků. Měň jen to, o co jde; ostatní články nech být. Když chybí údaj, nevymýšlej ho: dej do textu [DOPLNIT] a v odpovědi napiš, co doplnit do Pravidel.',
  ]
    .filter(Boolean)
    .join('\n\n')

  let out: ChatOutput | null
  try {
    const res = await (opts.caller ?? anthropicCaller)({ role: 'smart', system: SYSTEM_BASE, user, schema: chatOutputSchema, maxTokens: 12000 })
    await logAiCall(contract.id, 'chat', res.model, res.inputTokens, res.outputTokens)
    out = res.output
  } catch (err) {
    return { ok: false, error: aiError(err) }
  }
  if (!out) return { ok: false, error: 'AI vrátila odpověď, které nerozumím. Zkuste to znovu.' }

  const patch = applyChatPatch(contract.current.articles, contract.current.values, contract.fieldDefs, out)
  let versionId: string | null = null
  let previousVersionId: string | null = null
  if (patch.changed.length > 0) {
    const saved = await saveContractVersion(contract.id, {
      baseVersionId: contract.current.id,
      articles: patch.articles,
      values: patch.values,
      author: 'ai',
      summary: `AI: ${patch.changed.join(', ')}`.slice(0, 300),
      instruction: text.slice(0, 2000),
    })
    if (!saved.ok) return saved
    versionId = saved.versionId
    previousVersionId = saved.previousVersionId
  }
  const reply = (out.reply.trim() || (patch.changed.length > 0 ? 'Hotovo.' : 'Nic jsem neměnil.')).slice(0, 4000)
  await adminDb`
    INSERT INTO contract_chat (contract_id, role, text, patch, applied_version_id)
    VALUES (${contract.id}, 'assistant', ${reply}, ${JSON.stringify(out.changes)}::jsonb, ${versionId})
  `
  return { ok: true, reply, versionId, previousVersionId, changed: patch.changed }
}

// ---------------------------------------------------------------- Učení z oprav

/**
 * Kryštof přepsal článek, který napsala AI: zeptej se levného modelu, jestli
 * z opravy plyne obecné pravidlo. Výsledek je jen návrh ke schválení (D-SM5).
 */
export async function learnFromEdit(
  contractId: string,
  before: readonly ContractArticle[],
  after: readonly ContractArticle[],
  opts: { caller?: ContractAiCaller; now?: Date } = {},
): Promise<boolean> {
  const edits = editedAiArticles(before, after).slice(0, 3)
  if (edits.length === 0) return false
  if (await aiGuard(opts.now ?? new Date())) return false
  const user = [
    'Kryštof ručně opravil text, který napsala AI. Plyne z opravy obecné pravidlo pro jeho další smlouvy (cena, lhůty, styl, co vždy uvádět)? Když jde jen o tohoto klienta, vrať prázdné pravidlo.',
    ...edits.map((e, i) => `${frame(`puvodne_${LETTERS[i]}`, e.before, 6000)}\n${frame(`opraveno_${LETTERS[i]}`, e.after, 6000)}`),
  ].join('\n\n')
  try {
    const res = await (opts.caller ?? anthropicCaller)({ role: 'fast', system: SYSTEM_BASE, user, schema: learnOutputSchema, maxTokens: 800 })
    await logAiCall(contractId, 'learn', res.model, res.inputTokens, res.outputTokens)
    const rule = res.output?.rule?.trim() ?? ''
    if (!rule) return false
    return addRuleSuggestion(rule, contractId)
  } catch (err) {
    aiError(err)
    return false
  }
}
