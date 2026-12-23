import { pgDriver } from '../pg/client'

// Jediný vstup prostoru Tým do databáze (R-214, migrace 195).
//
// Připojuje se rolí team_app z DATABASE_URL_TEAM, která nemá práva na žádnou
// tabulku: data dostává jen z funkcí team.*, a ty vracejí jen přidělené zakázky
// aktivního člověka. Nikdy ne přes DATABASE_URL (admin vidí všechno). Každý
// dotaz běží v transakci, která nejdřív nastaví app.member_id.

export type TeamRow = Record<string, unknown>
export type TeamQuery = { readonly text: string; readonly params: readonly unknown[] }

export function tq(strings: TemplateStringsArray, ...values: unknown[]): TeamQuery {
  let text = strings[0]
  for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`
  return { text, params: values }
}

export type TeamDriver = { transaction(queries: TeamQuery[]): Promise<TeamRow[][]> }

export class TeamConfigError extends Error {
  constructor() {
    super('Chybí DATABASE_URL_TEAM — prostor Tým se k DB připojuje jen rolí team_app (scripts/team-create-role.js).')
  }
}

function defaultDriver(): TeamDriver {
  const url = process.env.DATABASE_URL_TEAM
  if (!url) throw new TeamConfigError()
  return pgDriver(url)
}

let driver: TeamDriver | null = null
const getDriver = (): TeamDriver => (driver ??= defaultDriver())

/** Jen pro testy: podstrčí ovladač. `null` vrátí skutečnou databázi. */
export function setTeamDriverForTests(next: TeamDriver | null): void {
  driver = next
}

export const isTeamConfigured = (): boolean => Boolean(process.env.DATABASE_URL_TEAM)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type TeamDb = {
  <T extends TeamRow = TeamRow>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>
  batch(queries: TeamQuery[]): Promise<TeamRow[][]>
}

/**
 * Dotazy v kontextu člověka z týmu. `memberId` vždy z přihlášení (ověřené
 * členství), nikdy z formuláře ani URL. Databáze ho stejně ověří znovu:
 * vypnutý člověk nedostane nic, ani s platným id.
 */
export function teamDb(scope: { memberId: string }): TeamDb {
  const { memberId } = scope
  if (!UUID_RE.test(memberId)) throw new Error('teamDb: memberId není UUID')
  const setMember = tq`SELECT set_config('app.member_id', ${memberId}, true)`
  const batch = async (queries: TeamQuery[]): Promise<TeamRow[][]> =>
    (await getDriver().transaction([setMember, ...queries])).slice(1)
  const tag = async <T extends TeamRow = TeamRow>(strings: TemplateStringsArray, ...values: unknown[]) =>
    (await batch([tq(strings, ...values)]))[0] as T[]
  return Object.assign(tag, { batch })
}

/** Dotaz bez člověka: jen funkce member_lookup a redeem_invite. */
export async function teamSystem<T extends TeamRow = TeamRow>(
  strings: TemplateStringsArray,
  ...values: unknown[]
): Promise<T[]> {
  return (await getDriver().transaction([tq(strings, ...values)]))[0] as T[]
}
