import {
  EMPTY_PARTY,
  KIND_LABELS,
  PLACEHOLDER,
  formatCzDate,
  type ContractFieldDef,
  type ContractKind,
  type ContractParty,
  type FieldSource,
  type FieldValues,
} from './model'
import { ROLE_LABELS } from './templates'

/**
 * Předvyplnění smlouvy z dat (R-205, plán oddíl 5) — čistá část bez DB.
 * Server jen načte zdroje (`prefill.ts`) a tahle funkce z nich složí strany
 * a kolonky. Bez AI: co z dat neplyne, zůstane prázdné (v textu `[DOPLNIT]`).
 */

export type PrefillContact = {
  displayName: string
  company: string | null
  email: string | null
  ico: string | null
  dic: string | null
  address: string | null
}

export type PrefillProject = {
  clientName: string
  clientEmail: string | null
  description: string | null
  serviceType: string | null
  notes: string | null
  price: number | null
  deadline: string | null
  url: string | null
  phases: { name: string; dueDate: string | null }[]
}

export type PrefillOffer = {
  company: string
  kind: 'web' | 'eshop'
  variantName: string | null
  price: number | null
  includes: string[]
  management: boolean | null
  managementMonthly: number
  depositPercent: number
}

export type PrefillIssuer = {
  name: string
  tradeName: string
  ico: string
  dic: string
  address: string
  registry: string
  email: string
  vatPayer: boolean
}

export type PrefillData = {
  contact: PrefillContact | null
  project: PrefillProject | null
  offer: PrefillOffer | null
  issuer: PrefillIssuer | null
}

export type Prefill = {
  title: string
  counterparty: ContractParty
  ourParty: ContractParty
  values: FieldValues
  /** Odkud co je, pro větu nad formulářem. */
  sources: string[]
}

const clean = (v: string | null | undefined) => (v ?? '').trim()

export function counterpartyFrom(data: Pick<PrefillData, 'contact' | 'project' | 'offer'>): ContractParty {
  const c = data.contact
  if (c) {
    const company = clean(c.company)
    return {
      name: company || clean(c.displayName),
      ico: clean(c.ico),
      dic: clean(c.dic),
      address: clean(c.address),
      representative: company ? clean(c.displayName) : '',
      email: clean(c.email),
    }
  }
  if (data.project) return { ...EMPTY_PARTY, name: clean(data.project.clientName), email: clean(data.project.clientEmail) }
  if (data.offer) return { ...EMPTY_PARTY, name: clean(data.offer.company) }
  return { ...EMPTY_PARTY }
}

export function ourPartyFrom(issuer: PrefillIssuer | null): ContractParty {
  if (!issuer) return { ...EMPTY_PARTY }
  const trade = clean(issuer.tradeName)
  const name = clean(issuer.name)
  return {
    name: trade && !name.toLowerCase().includes(trade.toLowerCase()) ? `${name} (${trade})` : name,
    ico: clean(issuer.ico),
    dic: clean(issuer.dic),
    address: clean(issuer.address),
    representative: '',
    email: clean(issuer.email),
    registry: clean(issuer.registry),
  }
}

const money = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) || n <= 0 ? '' : String(Math.round(n * 100) / 100))

function phasesText(phases: PrefillProject['phases']): string {
  if (phases.length === 0) return ''
  return ['Etapy:', ...phases.map((p, i) => `${i + 1}. ${p.name}${p.dueDate ? ` (do ${formatCzDate(p.dueDate)})` : ''}`)].join('\n')
}

function latestDue(phases: PrefillProject['phases']): string | null {
  const dates = phases.map((p) => p.dueDate).filter((d): d is string => Boolean(d)).sort()
  return dates.length > 0 ? dates[dates.length - 1] : null
}

/** Hodnota jedné kolonky ze zdroje; prázdný řetězec = ze zdroje nic. */
export function valueFromSource(source: FieldSource, kind: ContractKind, data: PrefillData, party: ContractParty, our: ContractParty): string {
  const { project, offer, issuer } = data
  switch (source) {
    case 'our.name':
      return our.name
    case 'our.ico':
      return our.ico
    case 'our.dic':
      return our.dic
    case 'our.address':
      return our.address
    case 'our.registry':
      return our.registry ?? ''
    case 'our.email':
      return our.email
    case 'our.vat':
      if (!issuer) return ''
      return issuer.vatPayer ? 'K ceně se připočte DPH v zákonné výši.' : `${ROLE_LABELS[kind].us} není plátcem DPH.`
    case 'party.name':
      return party.name
    case 'party.ico':
      return party.ico
    case 'party.dic':
      return party.dic
    case 'party.address':
      return party.address
    case 'party.representative':
      return party.representative
    case 'party.email':
      return party.email
    case 'project.subject':
      if (offer) return offer.kind === 'eshop' ? 'e-shop' : 'web'
      return clean(project?.description) || clean(project?.serviceType)
    case 'project.scope':
      return clean(project?.notes)
    case 'project.deadline':
      return project ? (project.deadline ?? latestDue(project.phases) ?? '') : ''
    case 'project.phases':
      return project ? phasesText(project.phases) : ''
    case 'project.price':
      return money(project?.price)
    case 'project.url':
      return clean(project?.url)
    case 'offer.price':
      return money(offer?.price) || money(project?.price)
    case 'offer.scope':
      if (offer && offer.includes.length > 0) {
        const head = offer.variantName ? `Varianta ${offer.variantName}:` : 'Dílo obsahuje:'
        return [head, ...offer.includes.map((i) => `• ${i}`)].join('\n')
      }
      return clean(project?.notes)
    case 'offer.deposit':
      return offer ? String(offer.depositPercent) : ''
    case 'offer.management':
      return offer && (offer.management || kind === 'sprava') ? money(offer.managementMonthly) : ''
    case 'manual':
    case 'rules':
      return ''
  }
}

/**
 * Kolonky, které jdou vyplnit z dat. Zvláštní případ: záloha u smlouvy o dílo
 * z nabídky — procento je v nabídce, kdy se platí ne, takže zbytek je `[DOPLNIT]`.
 */
export function buildPrefill(kind: ContractKind, defs: readonly ContractFieldDef[], data: PrefillData, templateTitle: string): Prefill {
  const counterparty = counterpartyFrom(data)
  const ourParty = ourPartyFrom(data.issuer)
  const values: FieldValues = {}
  for (const def of defs) {
    const v = valueFromSource(def.source, kind, data, counterparty, ourParty).trim()
    if (v) values[def.key] = v
  }
  if (kind === 'dilo' && data.offer && defs.some((d) => d.key === 'zaloha') && !values.zaloha) {
    values.zaloha = `${data.offer.depositPercent} % z ceny díla na základě zálohové faktury, splatná ${PLACEHOLDER}`
  }
  const sources: string[] = []
  if (data.offer) sources.push('přijaté nabídky')
  if (data.project) sources.push('zakázky')
  if (data.contact) sources.push('kontaktu')
  if (data.issuer) sources.push('Údajů dodavatele')
  const title = counterparty.name ? `${templateTitle || KIND_LABELS[kind]} – ${counterparty.name}` : templateTitle || KIND_LABELS[kind]
  return { title: title.slice(0, 300), counterparty, ourParty, values, sources }
}

export function prefillNote(sources: string[]): string {
  if (sources.length === 0) return 'Nic jsem nepředvyplnil, kolonky doplňte ručně nebo pomocí AI.'
  const list = sources.length === 1 ? sources[0] : `${sources.slice(0, -1).join(', ')} a ${sources[sources.length - 1]}`
  return `Předvyplněno z ${list}. Co chybí, je označené ${PLACEHOLDER}.`
}
