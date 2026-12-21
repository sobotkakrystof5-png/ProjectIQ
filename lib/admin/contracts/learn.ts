import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { ensureRules, isContractsReady, saveRules, type ContractResult } from './store'

/**
 * Učení z ručních oprav (R-205, D-SM5): když Kryštof přepíše článek, který
 * napsala AI, vznikne návrh věty do Pravidel. Návrh čeká na stránce Pravidla;
 * přijetí přidá větu jako novou verzi Pravidel, zahození ji jen označí.
 */

export type RuleSuggestion = { id: string; text: string; fromContractId: string | null; fromTitle: string | null; createdAt: string }

export const SUGGESTIONS_OPEN_MAX = 20

export async function loadRuleSuggestions(): Promise<RuleSuggestion[]> {
  if (!(await isContractsReady())) return []
  const rows = await adminDb`
    SELECT s.id::text AS id, s.text, s.from_contract_id::text AS from_contract_id, c.title AS from_title, s.created_at
      FROM contract_rule_suggestions s LEFT JOIN contracts c ON c.id = s.from_contract_id
     WHERE s.status = 'suggested' ORDER BY s.created_at DESC LIMIT 50
  `
  return rows.map((r) => ({
    id: String(r.id),
    text: String(r.text),
    fromContractId: r.from_contract_id ? String(r.from_contract_id) : null,
    fromTitle: r.from_title ? String(r.from_title) : null,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }))
}

/** Přidá návrh, pokud stejný text už nečeká a otevřených není víc než strop. */
export async function addRuleSuggestion(text: string, fromContractId: string | null): Promise<boolean> {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 500)
  if (clean.length < 8) return false
  const rows = await adminDb<{ id: string }>`
    INSERT INTO contract_rule_suggestions (text, from_contract_id)
    SELECT ${clean}, ${fromContractId}::uuid
     WHERE NOT EXISTS (SELECT 1 FROM contract_rule_suggestions WHERE status = 'suggested' AND lower(text) = lower(${clean}))
       AND (SELECT count(*) FROM contract_rule_suggestions WHERE status = 'suggested') < ${SUGGESTIONS_OPEN_MAX}
    RETURNING id::text AS id
  `
  return rows.length > 0
}

/** Přidá větu do Pravidel pod nadpis „## Naučeno z oprav“. */
export function appendLearned(body: string, sentence: string): string {
  const heading = '## Naučeno z oprav'
  const line = `- ${sentence.trim()}`
  if (body.includes(heading)) {
    const idx = body.indexOf(heading) + heading.length
    const rest = body.slice(idx)
    const next = rest.search(/\n## /)
    const end = next === -1 ? body.length : idx + next
    return `${body.slice(0, end).trimEnd()}\n${line}\n${body.slice(end).replace(/^\n+/, '\n')}`.trimEnd()
  }
  return `${body.trimEnd()}\n\n${heading}\n\n${line}`
}

export async function decideRuleSuggestion(
  id: string,
  decision: 'accepted' | 'dropped',
): Promise<ContractResult<{ rulesVersionId: string | null }>> {
  const rows = await adminDb<{ text: string }>`
    UPDATE contract_rule_suggestions SET status = ${decision}, decided_at = now()
     WHERE id = ${id} AND status = 'suggested' RETURNING text
  `
  if (!rows[0]) return { ok: false, error: 'Návrh už je vyřízený.' }
  if (decision === 'dropped') return { ok: true, rulesVersionId: null }
  const rules = await ensureRules()
  const saved = await saveRules(appendLearned(rules.body, rows[0].text), 'Pravidlo z oprav', 'learned')
  if (!saved.ok) return { ok: true, rulesVersionId: null }
  return { ok: true, rulesVersionId: saved.id }
}

/** Zpět u rozhodnutí: návrh zase čeká (a přijatá verze Pravidel se smaže, je-li nejnovější a nepoužitá). */
export async function undoRuleSuggestion(id: string, rulesVersionId: string | null): Promise<ContractResult> {
  if (rulesVersionId) {
    await adminDb`
      DELETE FROM contract_rules r WHERE r.id = ${rulesVersionId}
         AND r.id = (SELECT id FROM contract_rules ORDER BY created_at DESC, id DESC LIMIT 1)
         AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.rules_version_id = r.id)
    `
  }
  const rows = await adminDb`UPDATE contract_rule_suggestions SET status = 'suggested', decided_at = NULL WHERE id = ${id} RETURNING id`
  return rows[0] ? { ok: true } : { ok: false, error: 'Návrh nenalezen.' }
}
