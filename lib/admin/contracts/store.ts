import 'server-only'
import { randomUUID } from 'node:crypto'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { likeContains } from '@/lib/security/sql'
import { pragueToday, addDays } from '@/lib/ws/time'
import {
  isContractKind,
  isContractStatus,
  parseArticles,
  parseFieldDefs,
  parseFieldValues,
  parseParty,
  type ArchiveView,
  type ContractArticle,
  type ContractFieldDef,
  type ContractKind,
  type ContractParty,
  type ContractStatus,
  type FieldValues,
  type TemplateKind,
} from './model'
import { AMENDMENT_FIELDS, DEFAULT_TEMPLATES, DEFAULT_TEMPLATES_VERSION, EMPTY_TEMPLATE_FIELDS } from './templates'
import { defaultRulesBody } from './rules-text'

/**
 * Smlouvy (R-205) — čtení a zápis v DB (migrace 190). Jeden admin, bez
 * `account_id`, práva jen `admin_app`. Každá změna textu = nová verze
 * (D-SM4) a vrací, co potřebuje Zpět. Podepsanou verzi hlídá i databáze.
 */

export const MISSING_190 = 'Smlouvy čekají na nastavení databáze (migrace 190).'

export type ContractResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const fail = (error: string) => ({ ok: false as const, error })

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v))
const day = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  return String(v).slice(0, 10)
}
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v))
const strOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))

export function isMissingTable(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code
  return code === '42P01' || code === '42703'
}

let ready: boolean | null = null

/** Je migrace 190 v databázi? Kladný výsledek se pamatuje, záporný ne (běžící server ji uvidí bez restartu). */
export async function isContractsReady(): Promise<boolean> {
  if (ready) return true
  const rows = await adminDb<{ ok: boolean }>`SELECT to_regclass('public.contracts') IS NOT NULL AS ok`
  ready = rows[0]?.ok === true
  return ready
}

export function resetContractsReadyForTests(): void {
  ready = null
}

// ================================================================ Pravidla

export type RulesVersion = { id: string; body: string; source: 'manual' | 'learned'; note: string | null; createdAt: string; usedBy: number }

const mapRules = (r: AdminRow): RulesVersion => ({
  id: String(r.id),
  body: str(r.body),
  source: r.source === 'learned' ? 'learned' : 'manual',
  note: strOrNull(r.note),
  createdAt: iso(r.created_at) ?? '',
  usedBy: Number(r.used_by ?? 0),
})

export type RulesState = { available: boolean; current: RulesVersion | null; versions: RulesVersion[]; defaultBody: string }

export async function loadRules(): Promise<RulesState> {
  if (!(await isContractsReady())) return { available: false, current: null, versions: [], defaultBody: defaultRulesBody() }
  const rows = await adminDb`
    SELECT r.id, r.body, r.source, r.note, r.created_at,
           (SELECT count(*) FROM contracts c WHERE c.rules_version_id = r.id) AS used_by
      FROM contract_rules r ORDER BY r.created_at DESC, r.id DESC LIMIT 30
  `
  const versions = rows.map(mapRules)
  return { available: true, current: versions[0] ?? null, versions, defaultBody: defaultRulesBody() }
}

/** Aktuální Pravidla; když ještě žádná nejsou, uloží výchozí text (všude [DOPLNIT]). */
export async function ensureRules(): Promise<{ id: string; body: string }> {
  const rows = await adminDb<{ id: string; body: string }>`
    SELECT id::text AS id, body FROM contract_rules ORDER BY created_at DESC, id DESC LIMIT 1
  `
  if (rows[0]) return rows[0]
  const body = defaultRulesBody()
  const ins = await adminDb<{ id: string }>`
    INSERT INTO contract_rules (body, source, note) VALUES (${body}, 'manual', 'Výchozí text, témata k doplnění') RETURNING id::text AS id
  `
  return { id: ins[0].id, body }
}

export async function saveRules(
  body: string,
  note: string | null,
  source: 'manual' | 'learned' = 'manual',
): Promise<ContractResult<{ id: string; previousId: string | null }>> {
  if (!(await isContractsReady())) return fail(MISSING_190)
  const prev = await adminDb<{ id: string; body: string }>`
    SELECT id::text AS id, body FROM contract_rules ORDER BY created_at DESC, id DESC LIMIT 1
  `
  if (prev[0] && prev[0].body === body) return fail('Pravidla se nezměnila.')
  const rows = await adminDb<{ id: string }>`
    INSERT INTO contract_rules (body, source, note) VALUES (${body}, ${source}, ${note}) RETURNING id::text AS id
  `
  return { ok: true, id: rows[0].id, previousId: prev[0]?.id ?? null }
}

/** Zpět po uložení: smaže verzi, pokud je nejnovější a žádná smlouva z ní nevznikla. */
export async function undoRulesSave(id: string): Promise<ContractResult> {
  const rows = await adminDb<{ id: string }>`
    DELETE FROM contract_rules r
     WHERE r.id = ${id}
       AND r.id = (SELECT id FROM contract_rules ORDER BY created_at DESC, id DESC LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.rules_version_id = r.id)
    RETURNING r.id::text AS id
  `
  return rows[0] ? { ok: true } : fail('Tuhle verzi už vrátit nejde, smlouva z ní vznikla nebo je novější.')
}

/** Obnoví starší verzi jako novou (historie se nepřepisuje). */
export async function restoreRulesVersion(id: string): Promise<ContractResult<{ id: string; previousId: string | null }>> {
  const rows = await adminDb<{ body: string; created_at: Date }>`SELECT body, created_at FROM contract_rules WHERE id = ${id}`
  if (!rows[0]) return fail('Verze Pravidel nenalezena.')
  const when = new Date(rows[0].created_at).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' })
  return saveRules(rows[0].body, `Obnovená verze z ${when}`)
}

// ================================================================ Šablony

export type ContractTemplate = {
  id: string
  kind: TemplateKind
  title: string
  articles: ContractArticle[]
  fields: ContractFieldDef[]
  version: number
}

const mapTemplate = (r: AdminRow): ContractTemplate | null => {
  const kind = r.kind
  if (kind !== 'dilo' && kind !== 'sprava' && kind !== 'nda' && kind !== 'vlastni') return null
  return {
    id: String(r.id),
    kind,
    title: str(r.title),
    articles: parseArticles(r.articles),
    fields: parseFieldDefs(r.fields),
    version: Number(r.version ?? 1),
  }
}

/** Doplní chybějící výchozí šablony (jednu platnou na druh). Existující se nemění. */
export async function ensureDefaultTemplates(): Promise<void> {
  const queries: AdminQuery[] = Object.values(DEFAULT_TEMPLATES).map(
    (t) => q`
      INSERT INTO contract_templates (kind, title, articles, fields, version, active)
      SELECT ${t.kind}, ${t.title}, ${JSON.stringify(t.articles)}::jsonb, ${JSON.stringify(t.fields)}::jsonb, ${DEFAULT_TEMPLATES_VERSION}, true
       WHERE NOT EXISTS (SELECT 1 FROM contract_templates WHERE kind = ${t.kind} AND active)
      ON CONFLICT (kind) WHERE active DO NOTHING
    `,
  )
  await adminDb.batch(queries)
}

export async function loadTemplates(): Promise<ContractTemplate[]> {
  await ensureDefaultTemplates()
  const rows = await adminDb`
    SELECT id, kind, title, articles, fields, version FROM contract_templates WHERE active ORDER BY kind
  `
  return rows.map(mapTemplate).filter((t): t is ContractTemplate => t !== null)
}

export async function loadTemplate(kind: TemplateKind): Promise<ContractTemplate | null> {
  return (await loadTemplates()).find((t) => t.kind === kind) ?? null
}

/** Nová verze šablony druhu: stará zůstane (smlouvy z ní) a přestane být platná. */
export async function saveTemplate(
  kind: TemplateKind,
  input: { title: string; articles: ContractArticle[]; fields: ContractFieldDef[] },
): Promise<ContractResult<{ id: string }>> {
  const current = await loadTemplate(kind)
  const id = randomUUID()
  await adminDb.batch([
    q`UPDATE contract_templates SET active = false, updated_at = now() WHERE kind = ${kind} AND active`,
    q`INSERT INTO contract_templates (id, kind, title, articles, fields, version, active)
      VALUES (${id}, ${kind}, ${input.title}, ${JSON.stringify(input.articles)}::jsonb, ${JSON.stringify(input.fields)}::jsonb,
              ${(current?.version ?? 0) + 1}, true)`,
  ])
  return { ok: true, id }
}

// ================================================================ Smlouvy

export type ContractListItem = {
  id: string
  number: string | null
  kind: ContractKind
  title: string
  status: ContractStatus
  source: 'generated' | 'uploaded'
  counterpartyName: string
  contactId: string | null
  projectId: string | null
  projectTitle: string | null
  parentId: string | null
  validFrom: string | null
  validTo: string | null
  autoRenew: boolean
  noticeDays: number | null
  signedAt: string | null
  sentAt: string | null
  updatedAt: string
}

const LIST_COLS = `c.id::text AS id, c.number, c.kind, c.title, c.status, c.source,
  coalesce(c.counterparty->>'name', '') AS counterparty_name, c.contact_id::text AS contact_id,
  c.project_id::text AS project_id, p.client_name AS project_title, c.parent_contract_id::text AS parent_id,
  c.valid_from, c.valid_to, c.auto_renew, c.notice_days, c.signed_at, c.sent_at, c.updated_at`

function mapListItem(r: AdminRow): ContractListItem | null {
  if (!isContractKind(r.kind) || !isContractStatus(r.status)) return null
  return {
    id: String(r.id),
    number: strOrNull(r.number),
    kind: r.kind,
    title: str(r.title),
    status: r.status,
    source: r.source === 'uploaded' ? 'uploaded' : 'generated',
    counterpartyName: str(r.counterparty_name),
    contactId: strOrNull(r.contact_id),
    projectId: strOrNull(r.project_id),
    projectTitle: strOrNull(r.project_title),
    parentId: strOrNull(r.parent_id),
    validFrom: day(r.valid_from),
    validTo: day(r.valid_to),
    autoRenew: r.auto_renew === true,
    noticeDays: r.notice_days === null || r.notice_days === undefined ? null : Number(r.notice_days),
    signedAt: iso(r.signed_at),
    sentAt: iso(r.sent_at),
    updatedAt: iso(r.updated_at) ?? '',
  }
}

export type ListFilters = {
  view: ArchiveView
  kind?: ContractKind | null
  query?: string | null
  contactId?: string | null
  projectId?: string | null
  today?: string
}

export type ContractCounts = Record<ArchiveView, number>

/** Klienti a zakázky, které mají aspoň jednu smlouvu — nabídka filtrů archivu. */
export type ContractFilterOptions = { clients: { id: string; name: string }[]; projects: { id: string; name: string }[] }

export type ContractList = {
  available: boolean
  items: ContractListItem[]
  counts: ContractCounts
  options: ContractFilterOptions
}

const EMPTY_COUNTS: ContractCounts = { platne: 0, koncepty: 0, konci: 0, neplatne: 0, vse: 0 }

export async function listContracts(filters: ListFilters): Promise<ContractList> {
  if (!(await isContractsReady())) {
    return { available: false, items: [], counts: { ...EMPTY_COUNTS }, options: { clients: [], projects: [] } }
  }
  const today = filters.today ?? pragueToday()
  const soon = addDays(today, 60)
  const kind = filters.kind ?? null
  const like = filters.query?.trim() ? likeContains(filters.query.trim(), 100) : null
  const contactId = filters.contactId ?? null
  const projectId = filters.projectId ?? null
  const view = filters.view

  const [rows, counts, optionRows] = await adminDb.batch([
    {
      text: `SELECT ${LIST_COLS}
        FROM contracts c
        LEFT JOIN projects p ON p.id = c.project_id
        LEFT JOIN contract_versions v ON v.id = c.current_version_id
       WHERE ($1::text IS NULL OR c.kind = $1)
         AND ($2::uuid IS NULL OR c.contact_id = $2::uuid)
         AND ($3::uuid IS NULL OR c.project_id = $3::uuid)
         AND ($4::text IS NULL OR c.title ILIKE $4 OR coalesce(c.number, '') ILIKE $4
              OR coalesce(c.counterparty->>'name', '') ILIKE $4 OR coalesce(v.articles::text, '') ILIKE $4)
         AND CASE $5::text
               WHEN 'platne' THEN c.status IN ('signed', 'active')
               WHEN 'koncepty' THEN c.status = 'draft'
               WHEN 'konci' THEN c.status IN ('signed', 'active') AND c.valid_to IS NOT NULL
                                  AND c.valid_to BETWEEN $6::date AND $7::date
               WHEN 'neplatne' THEN c.status IN ('ended', 'terminated', 'replaced')
               ELSE true
             END
       ORDER BY CASE WHEN c.status = 'draft' THEN 0 ELSE 1 END, c.updated_at DESC
       LIMIT 300`,
      params: [kind, contactId, projectId, like, view, today, soon],
    },
    q`SELECT
        count(*) FILTER (WHERE status IN ('signed', 'active')) AS platne,
        count(*) FILTER (WHERE status = 'draft') AS koncepty,
        count(*) FILTER (WHERE status IN ('signed', 'active') AND valid_to IS NOT NULL
                          AND valid_to BETWEEN ${today}::date AND ${soon}::date) AS konci,
        count(*) FILTER (WHERE status IN ('ended', 'terminated', 'replaced')) AS neplatne,
        count(*) AS vse
       FROM contracts c
      WHERE (${contactId}::uuid IS NULL OR c.contact_id = ${contactId}::uuid)
        AND (${projectId}::uuid IS NULL OR c.project_id = ${projectId}::uuid)`,
    q`SELECT 'klient' AS t, c.contact_id::text AS id,
             coalesce(max(ct.display_name), max(c.counterparty->>'name'), '') AS name
        FROM contracts c LEFT JOIN contacts ct ON ct.id = c.contact_id
       WHERE c.contact_id IS NOT NULL
       GROUP BY c.contact_id
      UNION ALL
      SELECT 'zakazka', c.project_id::text,
             coalesce(max(p.client_name || coalesce(' · ' || left(nullif(p.description, ''), 60), '')), '')
        FROM contracts c JOIN projects p ON p.id = c.project_id
       GROUP BY c.project_id
       ORDER BY 1, 3
       LIMIT 600`,
  ])
  const c = counts[0] ?? {}
  const option = (r: AdminRow) => ({ id: String(r.id), name: str(r.name) || 'Bez jména' })
  return {
    available: true,
    options: {
      clients: optionRows.filter((r) => r.t === 'klient').map(option),
      projects: optionRows.filter((r) => r.t === 'zakazka').map(option),
    },
    items: rows.map(mapListItem).filter((x): x is ContractListItem => x !== null),
    counts: {
      platne: Number(c.platne ?? 0),
      koncepty: Number(c.koncepty ?? 0),
      konci: Number(c.konci ?? 0),
      neplatne: Number(c.neplatne ?? 0),
      vse: Number(c.vse ?? 0),
    },
  }
}

export type ContractVersion = {
  id: string
  n: number
  articles: ContractArticle[]
  values: FieldValues
  author: 'krystof' | 'ai' | 'import'
  instruction: string | null
  summary: string | null
  contentSha256: string | null
  pdfPath: string | null
  createdAt: string
}

export type ContractVersionInfo = Omit<ContractVersion, 'articles' | 'values'>

export type ContractDetail = ContractListItem & {
  offerId: string | null
  contactName: string | null
  parent: { id: string; title: string; number: string | null } | null
  amendments: { id: string; title: string; number: string | null; status: ContractStatus }[]
  replacedById: string | null
  counterparty: ContractParty
  ourParty: ContractParty | null
  sentTo: string | null
  sentProviderId: string | null
  clientVisible: boolean
  clientReminders: boolean
  templateId: string | null
  rulesVersionId: string | null
  fieldDefs: ContractFieldDef[]
  current: ContractVersion | null
  signedVersionId: string | null
  versions: ContractVersionInfo[]
}

const mapVersion = (r: AdminRow): ContractVersion => ({
  id: String(r.id),
  n: Number(r.n),
  articles: parseArticles(r.articles),
  values: parseFieldValues(r.fields),
  author: r.author === 'ai' ? 'ai' : r.author === 'import' ? 'import' : 'krystof',
  instruction: strOrNull(r.instruction),
  summary: strOrNull(r.summary),
  contentSha256: strOrNull(r.content_sha256),
  pdfPath: strOrNull(r.pdf_path),
  createdAt: iso(r.created_at) ?? '',
})

/** Popisy kolonek pro smlouvu: ze šablony, ze které vznikla, jinak výchozí podle druhu. */
export function fieldDefsFor(kind: ContractKind, templateFields: ContractFieldDef[] | null, amendment = false): ContractFieldDef[] {
  if (templateFields && templateFields.length > 0) return templateFields
  if (amendment) return AMENDMENT_FIELDS
  if (kind === 'ostatni') return EMPTY_TEMPLATE_FIELDS
  return DEFAULT_TEMPLATES[kind].fields
}

export async function loadContract(id: string): Promise<ContractDetail | null> {
  if (!(await isContractsReady())) return null
  const [rows, versions, amendments] = await adminDb.batch([
    {
      text: `SELECT ${LIST_COLS}, c.offer_proposal_id::text AS offer_id, c.replaced_by_id::text AS replaced_by_id,
             c.counterparty, c.our_party, c.sent_to, c.sent_provider_id, c.client_visible, c.client_reminders,
             c.template_id::text AS template_id, c.rules_version_id::text AS rules_version_id,
             c.current_version_id::text AS current_version_id, c.signed_version_id::text AS signed_version_id,
             t.fields AS template_fields, ct.display_name AS contact_name,
             pc.title AS parent_title, pc.number AS parent_number,
             cv.id AS cv_id, cv.n AS cv_n, cv.articles AS cv_articles, cv.fields AS cv_fields, cv.author AS cv_author,
             cv.instruction AS cv_instruction, cv.summary AS cv_summary, cv.content_sha256 AS cv_sha,
             cv.pdf_path AS cv_pdf, cv.created_at AS cv_created
        FROM contracts c
        LEFT JOIN projects p ON p.id = c.project_id
        LEFT JOIN contract_templates t ON t.id = c.template_id
        LEFT JOIN contacts ct ON ct.id = c.contact_id
        LEFT JOIN contracts pc ON pc.id = c.parent_contract_id
        LEFT JOIN contract_versions cv ON cv.id = c.current_version_id
       WHERE c.id = $1`,
      params: [id],
    },
    q`SELECT id::text AS id, n, author, instruction, summary, content_sha256, pdf_path, created_at
        FROM contract_versions WHERE contract_id = ${id} ORDER BY n DESC LIMIT 200`,
    q`SELECT id::text AS id, title, number, status FROM contracts WHERE parent_contract_id = ${id} ORDER BY created_at`,
  ])
  const r = rows[0]
  if (!r) return null
  const base = mapListItem(r)
  if (!base) return null
  const current: ContractVersion | null = r.cv_id
    ? mapVersion({
        id: r.cv_id,
        n: r.cv_n,
        articles: r.cv_articles,
        fields: r.cv_fields,
        author: r.cv_author,
        instruction: r.cv_instruction,
        summary: r.cv_summary,
        content_sha256: r.cv_sha,
        pdf_path: r.cv_pdf,
        created_at: r.cv_created,
      })
    : null
  return {
    ...base,
    offerId: strOrNull(r.offer_id),
    contactName: strOrNull(r.contact_name),
    parent: base.parentId ? { id: base.parentId, title: str(r.parent_title), number: strOrNull(r.parent_number) } : null,
    amendments: amendments.flatMap((a) =>
      isContractStatus(a.status) ? [{ id: String(a.id), title: str(a.title), number: strOrNull(a.number), status: a.status }] : [],
    ),
    replacedById: strOrNull(r.replaced_by_id),
    counterparty: parseParty(r.counterparty),
    ourParty: r.our_party ? parseParty(r.our_party) : null,
    sentTo: strOrNull(r.sent_to),
    sentProviderId: strOrNull(r.sent_provider_id),
    clientVisible: r.client_visible !== false,
    clientReminders: r.client_reminders === true,
    templateId: strOrNull(r.template_id),
    rulesVersionId: strOrNull(r.rules_version_id),
    fieldDefs: fieldDefsFor(base.kind, parseFieldDefs(r.template_fields), base.parentId !== null),
    current,
    signedVersionId: strOrNull(r.signed_version_id),
    versions: versions.map((v) => {
      const { articles: _a, values: _v, ...info } = mapVersion(v)
      void _a
      void _v
      return info
    }),
  }
}

export async function loadContractVersion(contractId: string, versionId: string): Promise<ContractVersion | null> {
  const rows = await adminDb`
    SELECT id, n, articles, fields, author, instruction, summary, content_sha256, pdf_path, created_at
      FROM contract_versions WHERE id = ${versionId} AND contract_id = ${contractId}
  `
  return rows[0] ? mapVersion(rows[0]) : null
}

export type CreateContractInput = {
  kind: ContractKind
  title: string
  contactId: string | null
  projectId: string | null
  offerId: string | null
  parentId?: string | null
  templateId: string | null
  rulesVersionId: string | null
  counterparty: ContractParty
  articles: ContractArticle[]
  values: FieldValues
  validFrom?: string | null
  validTo?: string | null
  noticeDays?: number | null
  autoRenew?: boolean
  source?: 'generated' | 'uploaded'
  author?: 'krystof' | 'ai' | 'import'
  summary?: string
}

/** Založí koncept smlouvy s první verzí. Id se generují tady, aby šlo všechno jedním požadavkem. */
export async function createContract(input: CreateContractInput): Promise<ContractResult<{ id: string; versionId: string }>> {
  if (!(await isContractsReady())) return fail(MISSING_190)
  const id = randomUUID()
  const versionId = randomUUID()
  try {
    await adminDb.batch([
      q`INSERT INTO contracts (id, kind, title, status, source, contact_id, project_id, offer_proposal_id, parent_contract_id,
                               template_id, rules_version_id, counterparty, valid_from, valid_to, notice_days, auto_renew)
        VALUES (${id}, ${input.kind}, ${input.title}, 'draft', ${input.source ?? 'generated'}, ${input.contactId}, ${input.projectId},
                ${input.offerId}, ${input.parentId ?? null}, ${input.templateId}, ${input.rulesVersionId},
                ${JSON.stringify(input.counterparty)}::jsonb, ${input.validFrom ?? null}, ${input.validTo ?? null},
                ${input.noticeDays ?? null}, ${input.autoRenew ?? false})`,
      q`INSERT INTO contract_versions (id, contract_id, n, articles, fields, author, summary)
        VALUES (${versionId}, ${id}, 1, ${JSON.stringify(input.articles)}::jsonb, ${JSON.stringify(input.values)}::jsonb,
                ${input.author ?? 'krystof'}, ${input.summary ?? 'Založení smlouvy'})`,
      q`UPDATE contracts SET current_version_id = ${versionId} WHERE id = ${id}`,
    ])
  } catch (err) {
    if ((err as { code?: string }).code === '23503') return fail('Kontakt, zakázka nebo nabídka mezitím zmizela.')
    throw err
  }
  return { ok: true, id, versionId }
}

export type SaveVersionInput = {
  baseVersionId: string | null
  articles: ContractArticle[]
  values: FieldValues
  author: 'krystof' | 'ai' | 'import'
  summary: string | null
  instruction?: string | null
}

const CONFLICT = 'Smlouva se mezitím změnila (třeba v jiném okně). Načtěte ji znovu.'

/**
 * Uloží novou verzi konceptu. Kontrola, že se ukládá nad poslední verzí
 * (`baseVersionId`), jde v témž příkazu jako zápis, takže dvě okna nepřepíšou
 * jedno druhé potichu.
 */
export async function saveContractVersion(
  contractId: string,
  input: SaveVersionInput,
): Promise<ContractResult<{ versionId: string; n: number; previousVersionId: string | null }>> {
  const versionId = randomUUID()
  const [inserted] = await adminDb.batch([
    q`WITH c AS (
      SELECT id, current_version_id FROM contracts
       WHERE id = ${contractId} AND status = 'draft'
         AND current_version_id IS NOT DISTINCT FROM ${input.baseVersionId}::uuid
       FOR UPDATE
    ), ins AS (
      INSERT INTO contract_versions (id, contract_id, n, articles, fields, author, summary, instruction)
      SELECT ${versionId}, c.id,
             coalesce((SELECT max(n) FROM contract_versions WHERE contract_id = c.id), 0) + 1,
             ${JSON.stringify(input.articles)}::jsonb, ${JSON.stringify(input.values)}::jsonb,
             ${input.author}, ${input.summary}, ${input.instruction ?? null}
        FROM c
      RETURNING n, contract_id
    )
    SELECT ins.n, c.current_version_id::text AS previous FROM ins JOIN c ON c.id = ins.contract_id`,
    q`UPDATE contracts SET current_version_id = ${versionId}, updated_at = now()
       WHERE id = ${contractId} AND EXISTS (SELECT 1 FROM contract_versions WHERE id = ${versionId})`,
  ])
  const rows = inserted as { n: number; previous: string | null }[]
  if (!rows[0]) {
    const st = await adminDb<{ status: string }>`SELECT status FROM contracts WHERE id = ${contractId}`
    if (!st[0]) return fail('Smlouva nenalezena.')
    if (st[0].status !== 'draft') return fail('Podepsanou smlouvu nejde upravit. Udělejte dodatek.')
    return fail(CONFLICT)
  }
  return { ok: true, versionId, n: Number(rows[0].n), previousVersionId: rows[0].previous }
}

/** Zpět po uložení verze: vrátí předchozí a smaže tu novou (jen u konceptu a jen poslední verzi). */
export async function undoContractVersion(contractId: string, versionId: string, previousVersionId: string | null): Promise<ContractResult> {
  const rows = await adminDb.batch([
    q`UPDATE contracts SET current_version_id = ${previousVersionId}, updated_at = now()
       WHERE id = ${contractId} AND status = 'draft' AND current_version_id = ${versionId}
         AND (${previousVersionId}::uuid IS NULL
              OR EXISTS (SELECT 1 FROM contract_versions WHERE id = ${previousVersionId}::uuid AND contract_id = ${contractId}))
       RETURNING id`,
    q`DELETE FROM contract_versions v
       WHERE v.id = ${versionId} AND v.contract_id = ${contractId} AND v.content_sha256 IS NULL
         AND EXISTS (SELECT 1 FROM contracts c WHERE c.id = ${contractId} AND c.current_version_id IS DISTINCT FROM ${versionId}::uuid)
         AND NOT EXISTS (SELECT 1 FROM contract_chat ch WHERE ch.applied_version_id = v.id)
       RETURNING id`,
  ])
  if (!rows[0][0]) return fail('Tuhle změnu už vrátit nejde.')
  return { ok: true }
}

/** Obnoví starší verzi jako novou (historie zůstává celá). */
export async function restoreContractVersion(
  contractId: string,
  versionId: string,
  currentVersionId: string | null,
): Promise<ContractResult<{ versionId: string; n: number; previousVersionId: string | null }>> {
  const old = await loadContractVersion(contractId, versionId)
  if (!old) return fail('Verze nenalezena.')
  return saveContractVersion(contractId, {
    baseVersionId: currentVersionId,
    articles: old.articles,
    values: old.values,
    author: 'krystof',
    summary: `Obnovena verze ${old.n}`,
  })
}

export type ContractMeta = {
  title: string
  counterparty: ContractParty
  contactId: string | null
  projectId: string | null
  validFrom: string | null
  validTo: string | null
  autoRenew: boolean
  noticeDays: number | null
  clientVisible: boolean
  clientReminders: boolean
}

/** Údaje mimo text (název, strana, platnost…). U podepsané smlouvy jde měnit jen platnost a viditelnost. */
export async function saveContractMeta(contractId: string, meta: ContractMeta): Promise<ContractResult<{ before: ContractMeta }>> {
  const before = await adminDb`
    SELECT title, counterparty, contact_id::text AS contact_id, project_id::text AS project_id, valid_from, valid_to,
           auto_renew, notice_days, client_visible, client_reminders, status
      FROM contracts WHERE id = ${contractId}
  `
  const b = before[0]
  if (!b) return fail('Smlouva nenalezena.')
  const prev: ContractMeta = {
    title: str(b.title),
    counterparty: parseParty(b.counterparty),
    contactId: strOrNull(b.contact_id),
    projectId: strOrNull(b.project_id),
    validFrom: day(b.valid_from),
    validTo: day(b.valid_to),
    autoRenew: b.auto_renew === true,
    noticeDays: b.notice_days === null || b.notice_days === undefined ? null : Number(b.notice_days),
    clientVisible: b.client_visible !== false,
    clientReminders: b.client_reminders === true,
  }
  const draft = b.status === 'draft'
  // Podepsaná: text, strana a vazby jsou součástí podepsaného obsahu, nemění se.
  const next = draft ? meta : { ...prev, validFrom: meta.validFrom, validTo: meta.validTo, autoRenew: meta.autoRenew, noticeDays: meta.noticeDays, clientVisible: meta.clientVisible, clientReminders: meta.clientReminders, projectId: meta.projectId, contactId: meta.contactId }
  try {
    await adminDb`
      UPDATE contracts SET title = ${next.title}, counterparty = ${JSON.stringify(next.counterparty)}::jsonb,
             contact_id = ${next.contactId}, project_id = ${next.projectId}, valid_from = ${next.validFrom}, valid_to = ${next.validTo},
             auto_renew = ${next.autoRenew}, notice_days = ${next.noticeDays}, client_visible = ${next.clientVisible},
             client_reminders = ${next.clientReminders}, updated_at = now()
       WHERE id = ${contractId}
    `
  } catch (err) {
    const code = (err as { code?: string }).code
    if (code === '23514') return fail('Konec platnosti nesmí být před začátkem.')
    if (code === '23503') return fail('Kontakt nebo zakázka mezitím zmizela.')
    throw err
  }
  return { ok: true, before: prev }
}

/** Smaže koncept (podepsanou smlouvu nesmaže ani databáze). */
export async function deleteContractDraft(contractId: string): Promise<ContractResult> {
  const rows = await adminDb.batch([
    q`UPDATE contracts SET current_version_id = NULL WHERE id = ${contractId} AND status = 'draft' AND signed_at IS NULL RETURNING id`,
    q`DELETE FROM contracts WHERE id = ${contractId} AND status = 'draft' AND signed_at IS NULL RETURNING id`,
  ])
  return rows[1][0] ? { ok: true } : fail('Smazat jde jen koncept.')
}

/** Smlouvy navázané na kontakt nebo zakázku (detail zakázky, karta kontaktu). */
export async function contractsFor(where: { contactId?: string; projectId?: string }): Promise<ContractListItem[]> {
  if (!(await isContractsReady())) return []
  const contactId = where.contactId ?? null
  const projectId = where.projectId ?? null
  if (!contactId && !projectId) return []
  const [rows] = await adminDb.batch([
    {
      text: `SELECT ${LIST_COLS} FROM contracts c LEFT JOIN projects p ON p.id = c.project_id
              WHERE ($1::uuid IS NOT NULL AND c.contact_id = $1::uuid)
                 OR ($2::uuid IS NOT NULL AND c.project_id = $2::uuid)
              ORDER BY c.created_at DESC LIMIT 50`,
      params: [contactId, projectId],
    },
  ])
  return rows.map(mapListItem).filter((x): x is ContractListItem => x !== null)
}
