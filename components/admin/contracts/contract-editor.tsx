'use client'

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { DatabaseZap } from 'lucide-react'
import {
  prefillFromDataAction,
  saveContractMetaAction,
  saveContractVersionAction,
  undoContractVersionAction,
} from '@/app/contract-actions'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'
import { ContractPreview } from '@/components/admin/contracts/contract-preview'
import { FieldsEditor } from '@/components/admin/contracts/fields-editor'
import { ArticlesEditor } from '@/components/admin/contracts/articles-editor'
import { VersionsPanel } from '@/components/admin/contracts/versions-panel'
import { SignCard } from '@/components/admin/contracts/sign-card'
import { AiPanel, type AiChatMessage } from '@/components/admin/contracts/ai-panel'
import { cn } from '@/lib/ws/utils'
import { buildContractDoc } from '@/lib/admin/contracts/document'
import { completeness, type ContractArticle, type ContractParty, type FieldValues } from '@/lib/admin/contracts/model'
import type { ContractDetail, ContractMeta } from '@/lib/admin/contracts/store'

/**
 * Editor smlouvy (R-205, D-SM4). Vlevo strana, kolonky, články a platnost,
 * vpravo živý náhled stránky, úplnost a verze. Úpravy se drží v okně,
 * „Uložit změny“ udělá novou verzi (a uloží údaje mimo text), Zpět ji vrátí.
 * Podepsaná smlouva se jen čte — změna jde dodatkem.
 */

type Draft = {
  title: string
  counterparty: ContractParty
  validFrom: string
  validTo: string
  autoRenew: boolean
  noticeDays: string
  clientVisible: boolean
  clientReminders: boolean
  values: FieldValues
  articles: ContractArticle[]
}

function initialDraft(c: ContractDetail): Draft {
  return {
    title: c.title,
    counterparty: c.counterparty,
    validFrom: c.validFrom ?? '',
    validTo: c.validTo ?? '',
    autoRenew: c.autoRenew,
    noticeDays: c.noticeDays === null ? '' : String(c.noticeDays),
    clientVisible: c.clientVisible,
    clientReminders: c.clientReminders,
    values: c.current?.values ?? {},
    articles: c.current?.articles ?? [],
  }
}

const metaOf = (d: Draft, c: ContractDetail): ContractMeta => ({
  title: d.title,
  counterparty: d.counterparty,
  contactId: c.contactId,
  projectId: c.projectId,
  validFrom: d.validFrom || null,
  validTo: d.validTo || null,
  autoRenew: d.autoRenew,
  noticeDays: d.noticeDays.trim() === '' ? null : Number(d.noticeDays),
  clientVisible: d.clientVisible,
  clientReminders: d.clientReminders,
})

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const PARTY_FIELDS: { key: keyof ContractParty; label: string; wide?: boolean; inputMode?: 'email' | 'numeric' }[] = [
  { key: 'name', label: 'Jméno nebo firma', wide: true },
  { key: 'address', label: 'Sídlo nebo bydliště', wide: true },
  { key: 'ico', label: 'IČO', inputMode: 'numeric' },
  { key: 'dic', label: 'DIČ' },
  { key: 'representative', label: 'Kdo za klienta jedná' },
  { key: 'email', label: 'E-mail', inputMode: 'email' },
]

export type EditorSignData = {
  blockers: string[]
  signed: { number: string | null; signedAt: string | null; sha256: string | null } | null
}

export type EditorAiData = { configured: boolean; chat: AiChatMessage[] }

export function ContractEditor({ contract, ai, sign }: { contract: ContractDetail; ai?: EditorAiData; sign?: EditorSignData }) {
  const router = useRouter()
  const editable = contract.status === 'draft'
  const [saved, setSaved] = useState<Draft>(() => initialDraft(contract))
  const [draft, setDraft] = useState<Draft>(() => initialDraft(contract))
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [pending, start] = useTransition()

  // Server poslal novou verzi (AI, obnovení, druhé okno): převezmi ji, když nic nerozepisuji.
  const serverKey = `${contract.current?.id}-${contract.updatedAt}`
  const [seenKey, setSeenKey] = useState(serverKey)
  if (serverKey !== seenKey) {
    setSeenKey(serverKey)
    const next = initialDraft(contract)
    if (sameJson(draft, saved)) setDraft(next)
    setSaved(next)
  }

  const textDirty = !sameJson({ v: draft.values, a: draft.articles }, { v: saved.values, a: saved.articles })
  const metaDirty = !sameJson(metaOf(draft, contract), metaOf(saved, contract))
  const dirty = textDirty || metaDirty

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const doc = useMemo(
    () =>
      buildContractDoc({
        kind: contract.kind,
        title: draft.title,
        number: contract.number,
        counterparty: draft.counterparty,
        ourParty: contract.ourParty,
        articles: draft.articles,
        values: draft.values,
        defs: contract.fieldDefs,
        parent: contract.parent,
        signed: contract.signedAt && contract.current?.contentSha256 ? { at: contract.signedAt, sha256: contract.current.contentSha256 } : null,
      }),
    [contract, draft],
  )
  const check = useMemo(() => completeness(draft.articles, draft.values, contract.fieldDefs), [draft.articles, draft.values, contract.fieldDefs])
  const partyMissing = [!draft.counterparty.name.trim() && 'jméno klienta', !draft.counterparty.address.trim() && 'sídlo klienta'].filter(Boolean) as string[]

  const save = useCallback(() => {
    start(async () => {
      let versionRes: { versionId: string; previousVersionId: string | null } | null = null
      let metaBefore: ContractMeta | null = null
      if (metaDirty) {
        const res = await saveContractMetaAction(contract.id, metaOf(draft, contract))
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        metaBefore = res.before
      }
      if (textDirty && editable) {
        const res = await saveContractVersionAction(contract.id, {
          baseVersionId: contract.current?.id ?? null,
          articles: draft.articles,
          values: draft.values,
          summary: 'Úprava',
        })
        if (!res.ok) {
          toast.error(res.error)
          if (metaBefore) await saveContractMetaAction(contract.id, metaBefore)
          return
        }
        versionRes = res
      }
      setSaved(draft)
      router.refresh()
      toast.success(versionRes ? 'Uložená nová verze' : 'Uloženo', {
        undo: () =>
          start(async () => {
            if (versionRes) {
              const undo = await undoContractVersionAction(contract.id, versionRes.versionId, versionRes.previousVersionId)
              if (!undo.ok) toast.error(undo.error)
            }
            if (metaBefore) await saveContractMetaAction(contract.id, metaBefore)
            router.refresh()
          }),
      })
    })
  }, [contract, draft, editable, metaDirty, router, textDirty])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (dirty && !pending) save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dirty, pending, save])

  const fillFromData = () =>
    start(async () => {
      const res = await prefillFromDataAction(contract.id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      let added = 0
      const values = { ...draft.values }
      for (const [k, v] of Object.entries(res.values)) {
        if (!(values[k] ?? '').trim() && v.trim()) {
          values[k] = v
          added++
        }
      }
      const counterparty = { ...draft.counterparty }
      for (const f of PARTY_FIELDS) {
        const v = res.counterparty[f.key]
        if (typeof v === 'string' && v.trim() && !String(counterparty[f.key] ?? '').trim()) {
          ;(counterparty as Record<string, string>)[f.key] = v
          added++
        }
      }
      setDraft({ ...draft, values, counterparty })
      toast.message(added > 0 ? `Doplněno ${added} údajů z dat. Zkontrolujte a uložte.` : 'Z dat už nebylo co doplnit.')
    })

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }))

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        {editable && ai && (
          <AiPanel contractId={contract.id} versionId={contract.current?.id ?? null} dirty={dirty} configured={ai.configured} initialChat={ai.chat} />
        )}

        <Card className="min-w-0">
          <CardHead
            title="Smluvní strana"
            hint={editable ? 'Údaje klienta, jak budou ve smlouvě. Vaše strana se vezme z Údajů dodavatele při podpisu.' : undefined}
            action={
              editable && contract.kind !== 'ostatni' ? (
                <Button variant="ghost" onClick={fillFromData} disabled={pending}>
                  <DatabaseZap size={16} strokeWidth={1.5} aria-hidden />
                  Doplnit z dat
                </Button>
              ) : undefined
            }
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
              <span className="text-sm font-medium text-ink">Název smlouvy</span>
              <input value={draft.title} disabled={!editable} maxLength={300} onChange={(e) => set('title', e.target.value)} className={inputClass} />
            </label>
            {PARTY_FIELDS.map((f) => {
              const value = String(draft.counterparty[f.key] ?? '')
              const gap = editable && (f.key === 'name' || f.key === 'address') && !value.trim()
              return (
                <label key={f.key} className={cn('flex min-w-0 flex-col gap-1.5', f.wide && 'sm:col-span-2')}>
                  <span className="text-sm font-medium text-ink">{f.label}</span>
                  <input
                    value={value}
                    disabled={!editable}
                    inputMode={f.inputMode}
                    maxLength={f.key === 'address' ? 400 : 300}
                    onChange={(e) => set('counterparty', { ...draft.counterparty, [f.key]: e.target.value })}
                    className={cn(inputClass, gap && 'border-dashed border-signal-line bg-signal-bg/60')}
                  />
                </label>
              )
            })}
          </div>
        </Card>

        <Card className="min-w-0">
          <CardHead title="Kolonky" hint={editable ? 'Hodnoty, které se dosadí do článků. Prázdná povinná kolonka je ve smlouvě jako [DOPLNIT].' : undefined} />
          <FieldsEditor
            defs={contract.fieldDefs}
            values={draft.values}
            disabled={!editable}
            onChange={(key, value) => set('values', { ...draft.values, [key]: value })}
          />
        </Card>

        <Card className="min-w-0">
          <CardHead title="Články" hint={editable ? 'Rozbalte článek a přepište ho. Pořadí měňte šipkami.' : undefined} />
          <ArticlesEditor
            articles={draft.articles}
            onChange={(a) => set('articles', a)}
            defs={contract.fieldDefs}
            values={draft.values}
            disabled={!editable}
            onFocusArticle={setFocusKey}
          />
        </Card>

        <Card className="min-w-0">
          <CardHead title="Platnost a připomínky" hint="Z těchhle údajů se počítá stav smlouvy a připomínky konce a výpovědi." />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">Platí od</span>
              <input type="date" value={draft.validFrom} onChange={(e) => set('validFrom', e.target.value)} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">Platí do</span>
              <input type="date" value={draft.validTo} onChange={(e) => set('validTo', e.target.value)} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">Výpovědní lhůta (dní)</span>
              <input
                inputMode="numeric"
                value={draft.noticeDays}
                onChange={(e) => set('noticeDays', e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                className={inputClass}
                placeholder="Nevyplněno"
              />
            </label>
            <div className="flex flex-col justify-end gap-2">
              <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
                <input type="checkbox" checked={draft.autoRenew} onChange={(e) => set('autoRenew', e.target.checked)} className="h-4 w-4 accent-navy-700" />
                Po konci se sama prodlužuje
              </label>
            </div>
            <label className="flex min-h-11 items-center gap-3 text-sm text-ink sm:col-span-2">
              <input type="checkbox" checked={draft.clientVisible} onChange={(e) => set('clientVisible', e.target.checked)} className="h-4 w-4 accent-navy-700" />
              Po podpisu ukázat klientovi v jeho prostoru (PDF a jeho termíny)
            </label>
            <label className="flex min-h-11 items-center gap-3 text-sm text-ink sm:col-span-2">
              <input type="checkbox" checked={draft.clientReminders} onChange={(e) => set('clientReminders', e.target.checked)} className="h-4 w-4 accent-navy-700" />
              Připomínat klientovi jeho termíny e-mailem den předem
            </label>
          </div>
        </Card>
      </div>

      <div className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-4">
        {editable && (
          <Card className={cn('min-w-0', check.ready && partyMissing.length === 0 ? '' : 'border-dashed border-signal-line bg-signal-bg')}>
            {check.ready && partyMissing.length === 0 ? (
              <p className="text-sm text-ink">
                <strong className="font-semibold">Smlouva je úplná.</strong> Zkontrolujte text a můžete ji podepsat.
              </p>
            ) : (
              <div className="text-sm text-signal-ink">
                <p className="font-semibold">Než půjde podepsat, doplňte:</p>
                <ul className="mt-1 list-disc pl-5">
                  {partyMissing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                  {check.missingFields.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                  {check.placeholders > 0 && (
                    <li>
                      [DOPLNIT] v textu: {check.placeholders}× (články {check.articlesWithGaps.join(', ')})
                    </li>
                  )}
                </ul>
              </div>
            )}
          </Card>
        )}
        {sign && (
          <SignCard
            contractId={contract.id}
            status={contract.status}
            versionId={contract.current?.id ?? null}
            dirty={dirty}
            blockers={sign.blockers}
            clientEmail={contract.sentTo ?? contract.counterparty.email}
            signed={sign.signed}
            sentTo={contract.sentTo}
            sentAt={contract.sentAt}
          />
        )}
        <ContractPreview doc={doc} draft={contract.status === 'draft'} highlightKey={focusKey} className="max-h-[80vh] overflow-y-auto" />
        <Card className="min-w-0">
          <CardHead title="Verze" hint="Každé uložení je nová verze. Starší jde porovnat a obnovit." />
          <VersionsPanel
            contractId={contract.id}
            versions={contract.versions}
            currentId={contract.current?.id ?? null}
            currentArticles={draft.articles}
            currentValues={draft.values}
            defs={contract.fieldDefs}
            editable={editable}
            dirty={dirty}
          />
        </Card>
      </div>

      {dirty && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-box border border-navy-100 bg-surface px-4 py-3 shadow-lg shadow-navy-950/10 xl:col-span-2">
          <p className="text-sm text-ink">Máte neuložené změny.</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setDraft(saved)} disabled={pending}>
              Zahodit
            </Button>
            <Button onClick={save} disabled={pending}>
              {pending ? 'Ukládám…' : 'Uložit změny'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
