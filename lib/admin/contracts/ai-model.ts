import { z } from 'zod'
import {
  ARTICLES_MAX,
  ARTICLE_BODY_MAX,
  ARTICLE_TITLE_MAX,
  FIELD_VALUE_MAX,
  PLACEHOLDER,
  articleKeyFrom,
  cleanBody,
  cleanLine,
  type ContractArticle,
  type ContractFieldDef,
  type FieldValues,
} from './model'

/**
 * AI u smluv (R-205, SM03) — čistá část: tvar odpovědi modelu a jak se z ní
 * stane nová verze. Model jen navrhuje; co smí změnit, hlídá tenhle kód:
 * „Doplnit“ plní jen prázdné kolonky ze šablony, chat mění jen články podle
 * klíče. Hodnota, kterou model nezná, zůstane prázdná (v textu `[DOPLNIT]`).
 */

export const CHAT_MESSAGE_MAX = 4000
export const CONTRACT_AI_DAILY_DEFAULT = 40

// ---------------------------------------------------------------- Doplnit kolonky

export const fillOutputSchema = z.object({
  values: z
    .array(
      z.object({
        key: z.string().describe('Klíč kolonky přesně podle seznamu.'),
        value: z.string().describe('Hodnota pro smlouvu. Když ji z podkladů neznáš, napiš prázdný řetězec.'),
        source: z.string().describe('Odkud hodnota je: Pravidla, data zakázky, nabídka, vzor smlouvy.'),
      }),
    )
    .describe('Jen kolonky, které z podkladů opravdu plynou.'),
  notes: z.array(z.string()).describe('Krátké poznámky pro Kryštofa: co chybí v Pravidlech, na co si dát pozor.'),
})
export type FillOutput = z.infer<typeof fillOutputSchema>

export type FillResult = { values: FieldValues; filled: { key: string; label: string; source: string }[]; notes: string[] }

/** Z odpovědi modelu vezme jen prázdné kolonky, které šablona zná. */
export function applyFill(defs: readonly ContractFieldDef[], current: FieldValues, out: FillOutput): FillResult {
  const byKey = new Map(defs.map((d) => [d.key, d]))
  const values: FieldValues = { ...current }
  const filled: FillResult['filled'] = []
  for (const item of out.values) {
    const def = byKey.get(item.key)
    if (!def) continue
    if ((current[item.key] ?? '').trim()) continue // vyplněné nepřepisuje
    const value = cleanBody(item.value, FIELD_VALUE_MAX)
    if (!value || value.includes(PLACEHOLDER) || /^\[?doplnit\]?$/i.test(value)) continue
    values[item.key] = value
    filled.push({ key: item.key, label: def.label, source: cleanLine(item.source, 80) })
  }
  return { values, filled, notes: out.notes.map((n) => cleanLine(n, 300)).filter(Boolean).slice(0, 8) }
}

// ---------------------------------------------------------------- Chat nad smlouvou

export const chatOutputSchema = z.object({
  reply: z.string().describe('Krátká odpověď Kryštofovi česky: co jsi změnil a proč, nebo na co se ptáš.'),
  changes: z
    .array(
      z.object({
        op: z.enum(['replace', 'add', 'remove']).describe('replace = přepsat článek, add = nový článek, remove = smazat článek.'),
        key: z.string().describe('Klíč článku. U add nový krátký klíč.'),
        title: z.string().describe('Nadpis článku (u remove prázdný).'),
        body: z.string().describe('Celý nový text článku včetně {{kolonek}} (u remove prázdný).'),
        after: z.string().describe('U add klíč článku, za který patří; prázdné = před závěrečná ustanovení.'),
      }),
    )
    .describe('Změny textu. Prázdné, když se jen ptáš nebo vysvětluješ.'),
  values: z
    .array(z.object({ key: z.string(), value: z.string() }))
    .describe('Změny hodnot existujících kolonek (jen když o to Kryštof žádá).'),
})
export type ChatOutput = z.infer<typeof chatOutputSchema>

export type PatchResult = { articles: ContractArticle[]; values: FieldValues; changed: string[] }

/** Použije změny z chatu. Neznámý článek u replace/remove se přeskočí, nic se nevymýšlí. */
export function applyChatPatch(
  articles: readonly ContractArticle[],
  values: FieldValues,
  defs: readonly ContractFieldDef[],
  out: Pick<ChatOutput, 'changes' | 'values'>,
): PatchResult {
  let next = articles.map((a) => ({ ...a }))
  const changed: string[] = []
  for (const c of out.changes) {
    const idx = next.findIndex((a) => a.key === c.key)
    if (c.op === 'remove') {
      if (idx === -1 || next.length <= 1) continue
      changed.push(`smazán článek ${next[idx].title}`)
      next = next.filter((_, i) => i !== idx)
      continue
    }
    const title = cleanLine(c.title, ARTICLE_TITLE_MAX)
    const body = cleanBody(c.body, ARTICLE_BODY_MAX)
    if (!title || !body) continue
    if (c.op === 'replace') {
      if (idx === -1) continue
      if (next[idx].title === title && next[idx].body === body) continue
      next[idx] = { key: next[idx].key, title, body }
      changed.push(`upraven článek ${title}`)
      continue
    }
    if (next.length >= ARTICLES_MAX) continue
    const key = articleKeyFrom(c.key || title, next.map((a) => a.key))
    const afterIdx = c.after ? next.findIndex((a) => a.key === c.after) : -1
    const zaverIdx = next.findIndex((a) => a.key === 'zaver')
    const at = afterIdx >= 0 ? afterIdx + 1 : zaverIdx >= 0 ? zaverIdx : next.length
    next.splice(at, 0, { key, title, body })
    changed.push(`přidán článek ${title}`)
  }
  const known = new Set(defs.map((d) => d.key))
  const nextValues: FieldValues = { ...values }
  for (const v of out.values) {
    if (!known.has(v.key)) continue
    const value = cleanBody(v.value, FIELD_VALUE_MAX)
    if (value === (values[v.key] ?? '')) continue
    nextValues[v.key] = value
    const def = defs.find((d) => d.key === v.key)
    changed.push(`kolonka ${def?.label ?? v.key}`)
  }
  return { articles: next, values: nextValues, changed }
}

// ---------------------------------------------------------------- Učení z oprav

export const learnOutputSchema = z.object({
  rule: z
    .string()
    .describe('Jedna obecná věta do Pravidel, která by příště opravu ušetřila. Prázdné, když jde o jednorázovou změnu pro tohoto klienta.'),
})

/** Co z oprav po AI stojí za návrh pravidla: změněné články, které předtím psala AI. */
export function editedAiArticles(
  before: readonly ContractArticle[],
  after: readonly ContractArticle[],
): { key: string; title: string; before: string; after: string }[] {
  const prev = new Map(before.map((a) => [a.key, a]))
  return after.flatMap((a) => {
    const p = prev.get(a.key)
    if (!p || p.body === a.body) return []
    return [{ key: a.key, title: a.title, before: p.body, after: a.body }]
  })
}
