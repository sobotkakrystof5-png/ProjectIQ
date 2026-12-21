'use server'

import { revalidatePath } from 'next/cache'
import { after as nextAfter } from 'next/server'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import {
  articlesSchema,
  fieldValuesSchema,
  isTemplateKind,
  partySchema,
  type ContractArticle,
  type ContractParty,
  type FieldValues,
} from '@/lib/admin/contracts/model'
import { RULES_BODY_MAX } from '@/lib/admin/contracts/rules-text'
import {
  createContract,
  deleteContractDraft,
  ensureRules,
  loadContract,
  loadContractVersion,
  loadTemplate,
  restoreContractVersion,
  restoreRulesVersion,
  saveContractMeta,
  saveContractVersion,
  saveRules,
  undoContractVersion,
  undoRulesSave,
  isContractsReady,
  MISSING_190,
  type ContractMeta,
  type ContractResult,
} from '@/lib/admin/contracts/store'
import { buildPrefill } from '@/lib/admin/contracts/prefill-model'
import { loadPrefillData, resolveIds } from '@/lib/admin/contracts/prefill'
import { learnFromEdit } from '@/lib/admin/contracts/ai'
import { syncDeadlineObligations } from '@/lib/admin/contracts/obligations'

// Smlouvy (R-205). Logika a SQL jsou v lib/admin/contracts/, tady jen přihlášení,
// Zod a obnovení stránek. Každá změna vrací, co potřebuje Zpět.

const LIST = '/dashboard/smlouvy'
const refresh = (id?: string) => {
  revalidatePath(LIST)
  if (id) revalidatePath(`${LIST}/${id}`)
}

const fail = (error: string) => ({ ok: false as const, error })
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? 'Neplatné údaje.'
const idSchema = z.string().uuid()
const optId = idSchema.nullable().optional().transform((v) => v ?? null)
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Neplatné datum.')
  .nullable()
  .optional()
  .transform((v) => v || null)

// ---------------------------------------------------------------- Pravidla

export async function saveRulesAction(body: unknown, note: unknown): Promise<ContractResult<{ id: string; previousId: string | null }>> {
  await requireAuth()
  const parsed = z
    .object({
      body: z.string().max(RULES_BODY_MAX, `Pravidla mají nejvýš ${RULES_BODY_MAX.toLocaleString('cs-CZ')} znaků.`).transform((t) => t.replace(/\r\n?/g, '\n').trim()),
      note: z.string().max(300).nullable().optional().transform((v) => v?.trim() || null),
    })
    .safeParse({ body, note })
  if (!parsed.success) return fail(firstIssue(parsed.error))
  if (!parsed.data.body) return fail('Pravidla nesmí být prázdná.')
  const res = await saveRules(parsed.data.body, parsed.data.note)
  if (res.ok) revalidatePath(`${LIST}/pravidla`)
  return res
}

export async function undoRulesSaveAction(id: unknown): Promise<ContractResult> {
  await requireAuth()
  const parsed = idSchema.safeParse(id)
  if (!parsed.success) return fail('Verze nenalezena.')
  const res = await undoRulesSave(parsed.data)
  if (res.ok) revalidatePath(`${LIST}/pravidla`)
  return res
}

export async function restoreRulesVersionAction(id: unknown): Promise<ContractResult<{ id: string; previousId: string | null }>> {
  await requireAuth()
  const parsed = idSchema.safeParse(id)
  if (!parsed.success) return fail('Verze nenalezena.')
  const res = await restoreRulesVersion(parsed.data)
  if (res.ok) revalidatePath(`${LIST}/pravidla`)
  return res
}

// ---------------------------------------------------------------- Nová smlouva

const createSchema = z.object({
  kind: z.string().refine(isTemplateKind, 'Vyberte druh smlouvy.'),
  contactId: optId,
  projectId: optId,
  offerId: optId,
  parentId: optId,
  /** Firma z cold callingu nebo od AI asistenta bez kontaktu (R-199): strana rovnou. */
  counterparty: partySchema.partial().nullable().optional(),
})

export async function createContractAction(raw: unknown): Promise<ContractResult<{ id: string }>> {
  await requireAuth()
  if (!(await isContractsReady())) return fail(MISSING_190)
  const parsed = createSchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  const input = parsed.data
  const kind = input.kind as 'dilo' | 'sprava' | 'nda' | 'vlastni'

  let parent: Awaited<ReturnType<typeof loadContract>> = null
  if (input.parentId) {
    parent = await loadContract(input.parentId)
    if (!parent) return fail('Původní smlouva nenalezena.')
    if (parent.status === 'draft') return fail('Dodatek jde udělat jen k podepsané smlouvě.')
  }

  const ids = await resolveIds({
    contactId: input.contactId ?? parent?.contactId ?? null,
    projectId: input.projectId ?? parent?.projectId ?? null,
    offerId: input.offerId ?? null,
  })
  const [template, rules, data] = await Promise.all([loadTemplate(kind), ensureRules(), loadPrefillData(ids)])
  if (!template) return fail('Šablona smlouvy chybí.')
  const prefill = buildPrefill(kind, template.fields, data, template.title)

  const counterparty: ContractParty = parent
    ? parent.counterparty
    : { ...prefill.counterparty, ...Object.fromEntries(Object.entries(input.counterparty ?? {}).filter(([, v]) => typeof v === 'string' && v.trim())) }

  // Dodatek: hlavička odkazuje na původní smlouvu, články jen pro změnu.
  const articles: ContractArticle[] = parent
    ? [
        { key: 'predmet_dodatku', title: 'Předmět dodatku', body: `Tímto dodatkem se mění smlouva ${parent.number ?? parent.title} takto:\n\n{{zmena}}` },
        { key: 'zaver', title: 'Závěrečná ustanovení', body: 'Ostatní ujednání smlouvy zůstávají beze změny. Dodatek nabývá platnosti a účinnosti dnem podpisu oběma stranami.' },
      ]
    : template.articles
  const values: FieldValues = parent ? {} : prefill.values
  const title = parent ? `Dodatek ke smlouvě ${parent.number ?? parent.title}`.slice(0, 300) : prefill.title

  const res = await createContract({
    kind,
    title,
    contactId: ids.contactId,
    projectId: ids.projectId,
    offerId: ids.offerId,
    parentId: parent?.id ?? null,
    templateId: parent ? null : template.id,
    rulesVersionId: rules.id,
    counterparty,
    articles,
    values,
    summary: parent ? 'Založení dodatku' : `Založení smlouvy (předvyplněno z ${prefill.sources.join(', ') || 'ničeho'})`,
  })
  if (res.ok) refresh(res.id)
  return res.ok ? { ok: true, id: res.id } : res
}

// ---------------------------------------------------------------- Editor

const versionSchema = z.object({
  baseVersionId: optId,
  articles: articlesSchema,
  values: fieldValuesSchema,
  summary: z.string().max(300).nullable().optional().transform((v) => v?.trim() || null),
})

export async function saveContractVersionAction(
  contractId: unknown,
  raw: unknown,
): Promise<ContractResult<{ versionId: string; n: number; previousVersionId: string | null }>> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  if (!id.success) return fail('Smlouva nenalezena.')
  const parsed = versionSchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  if (parsed.data.articles.length === 0) return fail('Smlouva musí mít aspoň jeden článek.')
  // Učení z oprav (D-SM5): základ psala AI a Kryštof ho přepsal → návrh pravidla na pozadí.
  const base = parsed.data.baseVersionId ? await loadContractVersion(id.data, parsed.data.baseVersionId) : null
  const res = await saveContractVersion(id.data, {
    baseVersionId: parsed.data.baseVersionId,
    articles: parsed.data.articles,
    values: parsed.data.values,
    author: 'krystof',
    summary: parsed.data.summary ?? 'Úprava',
  })
  if (res.ok) {
    refresh(id.data)
    if (base?.author === 'ai') {
      const contractId = id.data
      const after = parsed.data.articles
      nextAfter(async () => {
        await learnFromEdit(contractId, base.articles, after).catch(() => false)
      })
    }
  }
  return res
}

export async function undoContractVersionAction(contractId: unknown, versionId: unknown, previousVersionId: unknown): Promise<ContractResult> {
  await requireAuth()
  const parsed = z.object({ c: idSchema, v: idSchema, p: idSchema.nullable() }).safeParse({ c: contractId, v: versionId, p: previousVersionId ?? null })
  if (!parsed.success) return fail('Neplatné údaje.')
  const res = await undoContractVersion(parsed.data.c, parsed.data.v, parsed.data.p)
  if (res.ok) refresh(parsed.data.c)
  return res
}

export async function restoreContractVersionAction(
  contractId: unknown,
  versionId: unknown,
  currentVersionId: unknown,
): Promise<ContractResult<{ versionId: string; n: number; previousVersionId: string | null }>> {
  await requireAuth()
  const parsed = z.object({ c: idSchema, v: idSchema, cur: idSchema.nullable() }).safeParse({ c: contractId, v: versionId, cur: currentVersionId ?? null })
  if (!parsed.success) return fail('Neplatné údaje.')
  const res = await restoreContractVersion(parsed.data.c, parsed.data.v, parsed.data.cur)
  if (res.ok) refresh(parsed.data.c)
  return res
}

const metaSchema = z
  .object({
    title: z.string().transform((v) => v.replace(/\s+/g, ' ').trim()).refine((v) => v.length >= 1 && v.length <= 300, 'Smlouva musí mít název.'),
    counterparty: partySchema,
    contactId: optId,
    projectId: optId,
    validFrom: isoDate,
    validTo: isoDate,
    autoRenew: z.boolean(),
    noticeDays: z.number().int().min(0).max(3650).nullable(),
    clientVisible: z.boolean(),
    clientReminders: z.boolean(),
  })
  .refine((m) => !m.validFrom || !m.validTo || m.validTo >= m.validFrom, { message: 'Konec platnosti nesmí být před začátkem.', path: ['validTo'] })

export async function saveContractMetaAction(contractId: unknown, raw: unknown): Promise<ContractResult<{ before: ContractMeta }>> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  if (!id.success) return fail('Smlouva nenalezena.')
  const parsed = metaSchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  const res = await saveContractMeta(id.data, parsed.data as ContractMeta)
  if (res.ok) {
    // Konec platnosti a výpovědní lhůta jsou povinnosti; po změně platnosti se srovnají (SM06).
    await syncDeadlineObligations(id.data).catch(() => {})
    refresh(id.data)
  }
  return res
}

export async function deleteContractDraftAction(contractId: unknown): Promise<ContractResult> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  if (!id.success) return fail('Smlouva nenalezena.')
  const res = await deleteContractDraft(id.data)
  if (res.ok) refresh()
  return res
}

/** Prázdné kolonky znovu z dat (zakázka mezitím dostala termín, kontakt IČO…). Nic neuloží, vrátí hodnoty. */
export async function prefillFromDataAction(contractId: unknown): Promise<ContractResult<{ values: FieldValues; counterparty: ContractParty }>> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  if (!id.success) return fail('Smlouva nenalezena.')
  const contract = await loadContract(id.data)
  if (!contract) return fail('Smlouva nenalezena.')
  if (contract.kind === 'ostatni') return fail('U nahrané smlouvy se z dat nic nedoplňuje.')
  const data = await loadPrefillData({ contactId: contract.contactId, projectId: contract.projectId, offerId: contract.offerId })
  const prefill = buildPrefill(contract.kind, contract.fieldDefs, data, contract.title)
  return { ok: true, values: prefill.values, counterparty: prefill.counterparty }
}

/** Obsah jedné verze pro porovnání v panelu Verze. */
export async function loadContractVersionAction(
  contractId: unknown,
  versionId: unknown,
): Promise<ContractResult<{ version: { n: number; articles: ContractArticle[]; values: FieldValues } }>> {
  await requireAuth()
  const parsed = z.object({ c: idSchema, v: idSchema }).safeParse({ c: contractId, v: versionId })
  if (!parsed.success) return fail('Verze nenalezena.')
  const v = await loadContractVersion(parsed.data.c, parsed.data.v)
  if (!v) return fail('Verze nenalezena.')
  return { ok: true, version: { n: v.n, articles: v.articles, values: v.values } }
}
