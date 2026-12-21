import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { adminDb, q } from '@/lib/admin/db'
import { chatStorageConfigured, deleteStoredFiles, downloadFile, putObject } from '@/lib/chat/storage'
import { loadIssuerProfile } from '@/lib/admin/invoice-issue'
import { pragueToday } from '@/lib/ws/time'
import { buildContractDoc } from './document'
import { canonicalContent, completeness, contractNumber, statusByDate } from './model'
import { ourPartyFrom } from './prefill-model'
import { sanitizeSignature } from './signature'
import { loadContract, type ContractResult } from './store'
import { markReplacedQuery } from './lifecycle'

/**
 * Podpis smlouvy (R-205, D-SM6, plán oddíl 5 „Podpis“).
 *
 * Jen na výslovné kliknutí s potvrzením. Server: zkontroluje úplnost, vezme
 * snímek Údajů dodavatele, spočítá otisk obsahu (SHA-256 kanonického JSON),
 * přidělí číslo, vyrobí PDF s SVG podpisem, datem, časem a otiskem, uloží ho
 * do soukromého úložiště a v jedné transakci zamrazí verzi, zapíše záznam
 * podpisu (jen přidat) a změní stav. Selže-li databáze, uložené PDF se smaže.
 */

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')

// ---------------------------------------------------------------- Podpis Kryštofa

export type SignatureInfo = { svg: string; sha256: string; createdAt: string } | null

export async function loadActiveSignature(): Promise<SignatureInfo> {
  const rows = await adminDb`SELECT svg, sha256, created_at FROM signature_assets WHERE active ORDER BY created_at DESC LIMIT 1`.catch(() => [])
  const r = rows[0]
  return r ? { svg: String(r.svg), sha256: String(r.sha256), createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at) } : null
}

/** Uloží nový podpis (vyčištěné SVG); předchozí přestane platit, ale zůstane kvůli podepsaným smlouvám. */
export async function saveSignature(svgInput: string): Promise<ContractResult<{ id: string; previousId: string | null }>> {
  const clean = sanitizeSignature(svgInput)
  if (!clean.ok) return clean
  const id = randomUUID()
  const prev = await adminDb<{ id: string }>`SELECT id::text AS id FROM signature_assets WHERE active LIMIT 1`
  await adminDb.batch([
    q`UPDATE signature_assets SET active = false WHERE active`,
    q`INSERT INTO signature_assets (id, svg, sha256, active) VALUES (${id}, ${clean.svg}, ${sha256(clean.svg)}, true)`,
  ])
  return { ok: true, id, previousId: prev[0]?.id ?? null }
}

/** Zpět u výměny podpisu: nový smaže, předchozí zase platí. */
export async function undoSignatureSave(id: string, previousId: string | null): Promise<ContractResult> {
  await adminDb.batch([
    q`DELETE FROM signature_assets WHERE id = ${id}
       AND NOT EXISTS (SELECT 1 FROM contract_signatures s WHERE s.signature_sha256 = (SELECT sha256 FROM signature_assets WHERE id = ${id}))`,
    q`UPDATE signature_assets SET active = true WHERE id = ${previousId}::uuid AND NOT EXISTS (SELECT 1 FROM signature_assets WHERE active)`,
  ])
  return { ok: true }
}

// ---------------------------------------------------------------- Podepsání

export type SignInput = {
  contractId: string
  versionId: string
  ip: string | null
  userAgent: string | null
  authUserId: string | null
  /** Pro testy: čas podpisu a výroba PDF bez Chromia. */
  now?: Date
  renderPdf?: (html: { doc: ReturnType<typeof buildContractDoc>; signatureSvg: string }) => Promise<Uint8Array>
  store?: { put: (path: string, bytes: Uint8Array) => Promise<void>; remove: (path: string) => Promise<void> }
}

export type SignOutcome = { number: string; contentSha256: string; pdfSha256: string; signedAt: string; pdfPath: string }

/** Proč podepsat nejde (věty pro uživatele). Prázdné = jde. */
export async function signBlockers(contractId: string): Promise<string[]> {
  const contract = await loadContract(contractId)
  if (!contract) return ['Smlouva nenalezena.']
  const out: string[] = []
  if (contract.status !== 'draft') out.push('Smlouva už je podepsaná.')
  const cur = contract.current
  if (!cur) out.push('Smlouva nemá text.')
  else {
    const check = completeness(cur.articles, cur.values, contract.fieldDefs)
    if (check.missingFields.length > 0) out.push(`Chybí kolonky: ${check.missingFields.join(', ')}.`)
    if (check.placeholders > 0) out.push(`V textu zůstalo [DOPLNIT] (${check.placeholders}×).`)
    if (cur.articles.length === 0) out.push('Smlouva nemá žádný článek.')
  }
  if (!contract.counterparty.name.trim()) out.push('Chybí jméno klienta.')
  if (!contract.counterparty.address.trim()) out.push('Chybí sídlo klienta.')
  const issuer = await loadIssuerProfile().catch(() => null)
  if (!issuer?.configured) out.push('Vyplňte Údaje dodavatele ve Fakturách (vaše strana smlouvy).')
  if (!(await loadActiveSignature())) out.push('Nahrajte svůj podpis v Profilu.')
  if (!chatStorageConfigured()) out.push('Úložiště souborů není nastavené, podepsané PDF by nebylo kam uložit.')
  return out
}

async function nextNumber(year: number): Promise<string> {
  const rows = await adminDb<{ seq: number | null }>`
    SELECT max(substring(number from 6)::int) AS seq FROM contracts WHERE number ~ ${`^S${year}[0-9]{3,}$`}
  `
  return contractNumber(year, Number(rows[0]?.seq ?? 0) + 1)
}

export async function signContract(input: SignInput): Promise<ContractResult<SignOutcome>> {
  const contract = await loadContract(input.contractId)
  if (!contract) return { ok: false, error: 'Smlouva nenalezena.' }
  if (contract.status !== 'draft') return { ok: false, error: 'Smlouva už je podepsaná.' }
  const version = contract.current
  if (!version || version.id !== input.versionId) return { ok: false, error: 'Smlouva se mezitím změnila. Načtěte ji znovu a zkontrolujte text.' }

  const store = input.store ?? {
    put: (path: string, bytes: Uint8Array) => putObject(path, 'application/pdf', bytes),
    remove: (path: string) => deleteStoredFiles([path]),
  }
  const blockers = (await signBlockers(contract.id)).filter((b) => !(input.store && b.startsWith('Úložiště')))
  if (blockers.length > 0) return { ok: false, error: blockers.join(' ') }

  const issuer = await loadIssuerProfile()
  const ourParty = ourPartyFrom({
    name: issuer.profile.name,
    tradeName: issuer.profile.tradeName ?? '',
    ico: issuer.profile.ico,
    dic: issuer.profile.dic,
    address: issuer.profile.address,
    registry: issuer.profile.registry ?? '',
    email: issuer.profile.email,
    vatPayer: issuer.profile.vatPayer,
  })
  const signature = (await loadActiveSignature())!
  const now = input.now ?? new Date()
  const signedAt = now.toISOString()
  const contentSha256 = sha256(canonicalContent({ articles: version.articles, values: version.values, counterparty: contract.counterparty, ourParty }))
  const year = Number(pragueToday(now).slice(0, 4))

  for (let attempt = 0; attempt < 2; attempt++) {
    const number = await nextNumber(year)
    const doc = buildContractDoc({
      kind: contract.kind,
      title: contract.title,
      number,
      counterparty: contract.counterparty,
      ourParty,
      articles: version.articles,
      values: version.values,
      defs: contract.fieldDefs,
      parent: contract.parent,
      signed: { at: signedAt, sha256: contentSha256 },
    })
    const pdf = input.renderPdf
      ? await input.renderPdf({ doc, signatureSvg: signature.svg })
      : await (await import('./pdf')).renderContractPdf(doc, { signatureSvg: signature.svg })
    const pdfSha256 = sha256(pdf)
    const pdfPath = `smlouvy/${contract.id}/${version.id}-${pdfSha256.slice(0, 12)}.pdf`
    await store.put(pdfPath, pdf)

    const status = statusByDate({ status: 'signed', validFrom: contract.validFrom, validTo: contract.validTo, autoRenew: contract.autoRenew }, pragueToday(now))
    try {
      await adminDb.batch([
        q`UPDATE contract_versions SET content_sha256 = ${contentSha256}, pdf_path = ${pdfPath}
           WHERE id = ${version.id} AND contract_id = ${contract.id} AND content_sha256 IS NULL`,
        q`INSERT INTO contract_files (contract_id, kind, storage_path, mime, size_bytes, sha256, original_name)
          VALUES (${contract.id}, 'signed_pdf', ${pdfPath}, 'application/pdf', ${pdf.byteLength}, ${pdfSha256}, ${`${number}.pdf`})`,
        q`INSERT INTO contract_signatures (contract_id, version_id, signed_at, content_sha256, pdf_sha256, signature_sha256, ip, user_agent, auth_user_id)
          VALUES (${contract.id}, ${version.id}, ${signedAt}, ${contentSha256}, ${pdfSha256}, ${signature.sha256},
                  ${input.ip}, ${input.userAgent?.slice(0, 400) ?? null}, ${input.authUserId})`,
        q`UPDATE contracts SET status = ${status === 'ended' ? 'signed' : status}, signed_at = ${signedAt}, signed_version_id = ${version.id},
                 number = ${number}, our_party = ${JSON.stringify(ourParty)}::jsonb, updated_at = now()
           WHERE id = ${contract.id} AND status = 'draft' AND current_version_id = ${version.id}`,
        // Pojistka: kdyby se mezitím změnila verze, celá transakce padne.
        q`SELECT 1 / (CASE WHEN EXISTS (SELECT 1 FROM contracts WHERE id = ${contract.id} AND signed_version_id = ${version.id}) THEN 1 ELSE 0 END)`,
        // Nová verze nahrané nebo starší smlouvy: ta stará je od teď nahrazená.
        markReplacedQuery(contract.id),
      ])
      // Dodatek: původní smlouva je „ve znění dodatku“, nic se v ní nemění.
      return { ok: true, number, contentSha256, pdfSha256, signedAt, pdfPath }
    } catch (err) {
      await store.remove(pdfPath).catch(() => {})
      const code = (err as { code?: string }).code
      if (code === '23505' && attempt === 0) continue // číslo mezitím obsadila jiná smlouva
      if (code === '22012') return { ok: false, error: 'Smlouva se mezitím změnila. Načtěte ji znovu.' }
      throw err
    }
  }
  return { ok: false, error: 'Číslo smlouvy se nepodařilo přidělit, zkuste to znovu.' }
}

/** Uložené PDF podepsané verze (export, e-mail, klientský prostor). */
export async function signedPdfBytes(contractId: string, versionId: string): Promise<Uint8Array | null> {
  const rows = await adminDb<{ storage_path: string }>`
    SELECT f.storage_path FROM contract_versions v
      JOIN contract_files f ON f.contract_id = v.contract_id AND f.storage_path = v.pdf_path AND f.kind = 'signed_pdf'
     WHERE v.id = ${versionId} AND v.contract_id = ${contractId} LIMIT 1
  `
  if (!rows[0] || !chatStorageConfigured()) return null
  return downloadFile(rows[0].storage_path)
}

/** Ověření: sedí otisk uloženého PDF se záznamem podpisu? (karta podpisu v detailu) */
export async function verifySignedPdf(contractId: string): Promise<{ ok: boolean; expected: string | null; actual: string | null }> {
  const rows = await adminDb<{ version_id: string; pdf_sha256: string | null }>`
    SELECT version_id::text AS version_id, pdf_sha256 FROM contract_signatures WHERE contract_id = ${contractId} ORDER BY signed_at DESC LIMIT 1
  `
  if (!rows[0]) return { ok: false, expected: null, actual: null }
  const bytes = await signedPdfBytes(contractId, rows[0].version_id)
  const actual = bytes ? sha256(bytes) : null
  return { ok: actual !== null && actual === rows[0].pdf_sha256, expected: rows[0].pdf_sha256, actual }
}

/** Záznam posledního podpisu pro kartu v detailu. */
export async function loadSignatureRecord(contractId: string): Promise<{ signedAt: string; sha256: string } | null> {
  const rows = await adminDb<{ signed_at: Date | string; content_sha256: string }>`
    SELECT signed_at, content_sha256 FROM contract_signatures WHERE contract_id = ${contractId} ORDER BY signed_at DESC LIMIT 1
  `.catch(() => [])
  const r = rows[0]
  if (!r) return null
  return { signedAt: r.signed_at instanceof Date ? r.signed_at.toISOString() : String(r.signed_at), sha256: String(r.content_sha256) }
}
