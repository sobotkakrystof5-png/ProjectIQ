import 'server-only'
import { adminDb, type AdminQuery, type AdminRow } from './db'
import { isValidIco, lookupIco } from '@/lib/ares'

/**
 * Je odběratel faktury plátce DPH? (migrace 168)
 *
 * Kryštof chce v Fakturách vidět, kolik klientů je plátců a kolik neplátců
 * a kolik u kterých vydělal. Údaj leží na faktuře (`client_vat_payer`),
 * protože evidence faktur je jediné místo, kde jsou všichni odběratelé,
 * i ti z nahraných PDF bez zakázky a bez kontaktu.
 *
 * Odkud se to ví, v tomhle pořadí:
 * 1. ruční volba v detailu faktury (`rucne`) — platí pro všechny faktury
 *    téhož klienta,
 * 2. rejstřík ARES podle IČO (`rejstrik`) — doplní se sám po načtení
 *    evidence, nejvýš pár IČO najednou,
 * 3. faktura bez IČO i DIČ = soukromá osoba = neplátce; nic se nezapisuje,
 *    počítá se to v dotazu.
 *
 * Klient = IČO, a kde chybí, jméno odběratele. Počty klientů se tak nesčítají
 * dvakrát, když má firma víc faktur.
 */

export type VatFilter = 'vse' | 'platci' | 'neplatci' | 'nezjisteno'
export type VatGroupKey = Exclude<VatFilter, 'vse'>
export type ClientVatSource = 'rejstrik' | 'rucne' | 'nenalezeno' | 'bez-ico'

export const VAT_GROUPS: VatGroupKey[] = ['platci', 'neplatci', 'nezjisteno']

export function toVatFilter(value: unknown): VatFilter {
  return value === 'platci' || value === 'neplatci' || value === 'nezjisteno' ? value : 'vse'
}

let ready: boolean | null = null

/**
 * Doběhla migrace 168? Do té doby se přehled neukazuje a dotazy na sloupec nejdou.
 * Pamatuje si jen „ano": po migraci se běžící server dozví hned, ne až po restartu.
 */
export async function isClientVatReady(): Promise<boolean> {
  if (ready === true) return true
  const [rows] = await adminDb.batch([
    {
      text: `SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'invoices' AND column_name = 'client_vat_source'
             LIMIT 1`,
      params: [],
    },
  ])
  ready = rows.length > 0 ? true : null
  return ready === true
}

let contactReady: boolean | null = null

/** Doběhla migrace 169 (označení u kontaktu)? Bez ní se kontakty nepřepisují. */
export async function isContactVatReady(): Promise<boolean> {
  if (contactReady === true) return true
  if (!(await isClientVatReady())) return false
  const [rows] = await adminDb.batch([
    {
      text: `SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'contacts' AND column_name = 'vat_payer'
             LIMIT 1`,
      params: [],
    },
  ])
  contactReady = rows.length > 0 ? true : null
  return contactReady === true
}

/** Jen pro testy. */
export function resetClientVatReadyForTests(): void {
  ready = null
  contactReady = null
}

const blank = (expr: string) => `NULLIF(btrim(${expr}), '')`

/** Výsledné zařazení: ruční nebo z rejstříku, jinak bez IČO i DIČ = neplátce, jinak NULL. */
export function clientVatSql(alias = 'i'): string {
  return `CASE
    WHEN ${alias}.client_vat_payer IS NOT NULL THEN ${alias}.client_vat_payer
    WHEN ${blank(`${alias}.client_ico`)} IS NULL AND ${blank(`${alias}.client_dic`)} IS NULL THEN false
  END`
}

/** Kdo je „tentýž klient": IČO bez mezer, jinak jméno z faktury nebo ze zakázky. */
export function clientKeySql(alias = 'i', projectAlias = 'p'): string {
  return `COALESCE(
    NULLIF(regexp_replace(COALESCE(${alias}.client_ico, ''), '\\s', '', 'g'), ''),
    'jmeno:' || lower(${blank(`COALESCE(${alias}.client_name, ${projectAlias}.client_name)`)}),
    'faktura:' || ${alias}.id::text
  )`
}

/** Podmínka filtru podle DPH, nebo `null` pro všechny. */
export function vatFilterSql(filter: VatFilter, alias = 'i'): string | null {
  if (filter === 'platci') return `(${clientVatSql(alias)}) IS TRUE`
  if (filter === 'neplatci') return `(${clientVatSql(alias)}) IS FALSE`
  if (filter === 'nezjisteno') return `(${clientVatSql(alias)}) IS NULL`
  return null
}

export type VatMoney = { currency: string; total: number; paid: number }

export type VatGroup = {
  key: VatGroupKey
  /** Různých klientů ve skupině. */
  clients: number
  invoices: number
  /** Po měnách — koruny a eura se nesčítají (R-011). */
  money: VatMoney[]
}

export type VatSplit = {
  groups: Record<VatGroupKey, VatGroup>
  /** Faktur s IČO, na které se rejstřík ještě neptal. */
  pendingRegistry: number
}

/**
 * Rozdělení podle DPH pro tentýž filtr jako evidence (rok, stav, hledání),
 * bez filtru DPH samotného a bez stornovaných faktur — storno nikdo nezaplatí.
 * Jedna skupina řádků po měnách a jedna za skupinu celkem (počet klientů).
 */
export function vatSplitQuery(whereSql: string, params: unknown[]): AdminQuery {
  const cond = whereSql ? `${whereSql} AND i.cancelled_at IS NULL` : 'WHERE i.cancelled_at IS NULL'
  return {
    text: `SELECT skupina, mena,
             count(DISTINCT klient)::int AS klientu,
             count(*)::int AS faktur,
             coalesce(sum(castka), 0)::float AS celkem,
             coalesce(sum(castka) FILTER (WHERE zaplaceno), 0)::float AS zaplaceno,
             count(*) FILTER (WHERE k_rejstriku)::int AS k_rejstriku
           FROM (
             SELECT CASE (${clientVatSql('i')}) WHEN true THEN 'platci' WHEN false THEN 'neplatci' ELSE 'nezjisteno' END AS skupina,
                    i.currency AS mena,
                    ${clientKeySql('i', 'p')} AS klient,
                    i.amount AS castka,
                    i.paid_on IS NOT NULL AS zaplaceno,
                    (i.client_vat_payer IS NULL AND i.client_vat_source IS NULL AND ${blank('i.client_ico')} IS NOT NULL) AS k_rejstriku
             FROM invoices i LEFT JOIN projects p ON p.id = i.project_id
             ${cond}
           ) x
           GROUP BY GROUPING SETS ((skupina, mena), (skupina))`,
    params,
  }
}

export function toVatSplit(rows: AdminRow[]): VatSplit {
  const groups = Object.fromEntries(
    VAT_GROUPS.map((key) => [key, { key, clients: 0, invoices: 0, money: [] as VatMoney[] }]),
  ) as Record<VatGroupKey, VatGroup>
  let pendingRegistry = 0
  for (const row of rows) {
    const group = groups[row.skupina as VatGroupKey]
    if (!group) continue
    if (row.mena === null || row.mena === undefined) {
      group.clients = Number(row.klientu)
      group.invoices = Number(row.faktur)
      pendingRegistry += Number(row.k_rejstriku)
    } else {
      group.money.push({ currency: String(row.mena), total: Number(row.celkem), paid: Number(row.zaplaceno) })
    }
  }
  for (const group of VAT_GROUPS) groups[group].money.sort((a, b) => a.currency.localeCompare(b.currency))
  return { groups, pendingRegistry }
}

/**
 * Klienti podle DPH za rok vystavení — pro Finance › Podnikání (R-182).
 * Stejné počítání jako dlaždice ve Fakturách s filtrem roku, takže proklik
 * ukáže tytéž faktury. Jen přehled: do daní nevstupuje.
 */
export async function loadVatSplitForYear(year: number): Promise<VatSplit | null> {
  if (!(await isClientVatReady())) return null
  const [rows] = await adminDb.batch([
    vatSplitQuery('WHERE i.issued_on >= make_date($1, 1, 1) AND i.issued_on < make_date($1 + 1, 1, 1)', [year]),
  ])
  return toVatSplit(rows)
}

/**
 * Doplní zařazení z rejstříku ARES u faktur, které ho nemají. Volá se po
 * vykreslení evidence (`after()`), takže stránku nezdrží. Na jedno IČO se
 * ptá jednou a odpověď zapíše všem jeho fakturám. Když rejstřík neodpoví,
 * přestane a zkusí to příště. Vrací, kolik IČO vyřídil.
 */
export async function fillClientVatFromRegistry(limit = 8): Promise<number> {
  const [rows] = await adminDb.batch([
    {
      text: `SELECT DISTINCT regexp_replace(client_ico, '\\s', '', 'g') AS ico
             FROM invoices
             WHERE client_vat_payer IS NULL AND client_vat_source IS NULL AND ${blank('client_ico')} IS NOT NULL
             LIMIT $1`,
      params: [limit],
    },
  ])

  const updates: AdminQuery[] = []
  for (const row of rows) {
    const ico = String(row.ico)
    const found = isValidIco(ico) ? await lookupIco(ico) : ({ status: 'invalid' } as const)
    if (found.status === 'unavailable') break
    updates.push({
      text: `UPDATE invoices SET client_vat_payer = $2, client_vat_source = $3
             WHERE regexp_replace(client_ico, '\\s', '', 'g') = $1
               AND client_vat_payer IS NULL AND client_vat_source IS NULL`,
      params: [ico, found.status === 'ok' ? found.subject.vatPayer : null, found.status === 'ok' ? 'rejstrik' : 'nenalezeno'],
    })
  }
  if (updates.length) await adminDb.batch(updates)
  return updates.length
}

export type ClientVatState = {
  /** Výsledné zařazení; `null` = nevíme. */
  value: boolean | null
  source: ClientVatSource | null
  /** Kolik faktur má tentýž klient (včetně této). */
  sameClient: number
}

export async function loadClientVat(id: string): Promise<ClientVatState | null> {
  if (!(await isClientVatReady())) return null
  const [rows] = await adminDb.batch([
    {
      text: `WITH cil AS (
               SELECT i.*, ${clientKeySql('i', 'p')} AS klic, ${clientVatSql('i')} AS ucinne
               FROM invoices i LEFT JOIN projects p ON p.id = i.project_id
               WHERE i.id = $1
             )
             SELECT cil.client_vat_source, cil.client_vat_payer, cil.ucinne,
                    (SELECT count(*)::int FROM invoices i LEFT JOIN projects p ON p.id = i.project_id
                      WHERE ${clientKeySql('i', 'p')} = cil.klic) AS stejny_klient
             FROM cil`,
      params: [id],
    },
  ])
  const row = rows[0]
  if (!row) return null
  const value = row.ucinne === null ? null : Boolean(row.ucinne)
  const stored = row.client_vat_source as ClientVatSource | null
  return {
    value,
    source: row.client_vat_payer === null && value === false ? 'bez-ico' : stored,
    sameClient: Number(row.stejny_klient),
  }
}

/**
 * Ruční zařazení — zapíše se všem fakturám téhož klienta a od migrace 169
 * i kontaktům, ke kterým ty faktury patří (přes zakázku, u sloučeného
 * kontaktu cílový), a kontaktům se stejným IČO. Vrací počet faktur.
 */
export async function setClientVat(id: string, value: boolean): Promise<number> {
  const contacts = await isContactVatReady()
  const [rows] = await adminDb.batch([
    {
      text: `WITH cil AS (
               SELECT ${clientKeySql('i', 'p')} AS klic
               FROM invoices i LEFT JOIN projects p ON p.id = i.project_id
               WHERE i.id = $1
             ),
             dotcene AS (
               SELECT i.id FROM invoices i LEFT JOIN projects p ON p.id = i.project_id, cil
               WHERE ${clientKeySql('i', 'p')} = cil.klic
             ),
             faktury AS (
               UPDATE invoices SET client_vat_payer = $2, client_vat_source = 'rucne'
               WHERE id IN (SELECT id FROM dotcene)
               RETURNING id, project_id, NULLIF(regexp_replace(COALESCE(client_ico, ''), '\\s', '', 'g'), '') AS ico
             )${contacts ? CONTACTS_FROM_INVOICES : ''}
             SELECT id FROM faktury`,
      params: [id, value],
    },
  ])
  return rows.length
}

/** Kontakty dotčených faktur (CTE `faktury`), jen když se hodnota mění. */
const CONTACTS_FROM_INVOICES = `,
             kontakty AS (
               UPDATE contacts SET vat_payer = $2
               WHERE vat_payer IS DISTINCT FROM $2 AND id IN (
                 SELECT COALESCE(c.merged_into, c.id)
                 FROM faktury f JOIN projects p ON p.id = f.project_id JOIN contacts c ON c.id = p.contact_id
                 UNION
                 SELECT c.id FROM contacts c JOIN faktury f
                   ON f.ico = regexp_replace(COALESCE(c.ico, ''), '\\s', '', 'g')
                 WHERE c.merged_into IS NULL
               )
               RETURNING id
             )`
