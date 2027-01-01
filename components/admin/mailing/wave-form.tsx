'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { deleteWaveAction, previewWaveAction, saveWaveAction, scheduleWaveAction, testWaveAction, unscheduleWaveAction, type WavePreview } from '@/app/mailing-actions'
import { Card, CardHead } from '@/components/admin/card'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { SEGMENTS, SEGMENT_KEYS } from '@/lib/admin/mailing/model'
import type { SegmentCount } from '@/lib/admin/mailing/store'

const FAILED = { ok: false as const, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
const LABEL = 'text-sm font-medium text-ink'

export type WaveDraft = { name: string; subject: string; body: string; segments: string[]; parentId: string | null; dailyLimit: number }

/** Rozepsaná vlna (R-216): text, komu, náhled na skutečném člověku a odeslání. */
export function WaveForm({ id, draft, parentName, counts }: { id: string | null; draft: WaveDraft; parentName: string | null; counts: Record<string, SegmentCount> }) {
  const router = useRouter()
  const [form, setForm] = useState(draft)
  const [at, setAt] = useState('')
  const [preview, setPreview] = useState<WavePreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const set = <K extends keyof WaveDraft>(key: K, value: WaveDraft[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setPreview(null)
  }
  const run = (job: () => Promise<void>) => {
    setError(null)
    start(job)
  }

  const save = () =>
    run(async () => {
      const res = await saveWaveAction(id, form).catch(() => FAILED)
      if (!res.ok) return setError(res.error)
      toast.success('Vlna je uložená')
      if (id) router.refresh()
      else router.replace(`/dashboard/mailing/${res.id}`)
    })
  const show = () =>
    run(async () => {
      const res = await previewWaveAction(form).catch(() => FAILED)
      if (!res.ok) return setError(res.error)
      setPreview(res.preview)
    })
  const test = () =>
    run(async () => {
      const res = await testWaveAction(form).catch(() => FAILED)
      if (!res.ok) return setError(res.error)
      toast.success('Zkušební e-mail odešel', { description: res.to })
    })
  const schedule = () =>
    run(async () => {
      const saved = await saveWaveAction(id, form).catch(() => FAILED)
      if (!saved.ok) return setError(saved.error)
      const res = await scheduleWaveAction(saved.id, at || null).catch(() => FAILED)
      if (!res.ok) {
        setError(res.error)
        if (!id) router.replace(`/dashboard/mailing/${saved.id}`)
        return
      }
      router.push(`/dashboard/mailing/${saved.id}`)
      router.refresh()
      toast.success(at ? 'Vlna je naplánovaná' : 'Vlna začne odcházet za chvíli', {
        duration: 20_000,
        undo: () =>
          start(async () => {
            const back = await unscheduleWaveAction(saved.id).catch(() => FAILED)
            if (!back.ok) toast.error('Vlna už odchází. Můžete ji pozastavit.')
            router.refresh()
          }),
      })
    })
  const remove = () =>
    run(async () => {
      if (!id) return
      const res = await deleteWaveAction(id).catch(() => FAILED)
      if (!res.ok) return setError(res.error)
      toast.success('Rozepsaná vlna je smazaná')
      router.push('/dashboard/mailing')
    })

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="wave-name" className={LABEL}>Název vlny (vidíte jen vy)</label>
          <Input id="wave-name" value={form.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="wave-subject" className={LABEL}>Předmět</label>
          <Input id="wave-subject" value={form.subject} maxLength={150} onChange={(e) => set('subject', e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="wave-body" className={LABEL}>Text e-mailu</label>
          <textarea
            id="wave-body"
            rows={14}
            maxLength={10000}
            value={form.body}
            onChange={(e) => set('body', e.target.value)}
            aria-describedby="wave-body-hint"
            className="w-full rounded-chip border border-input bg-surface px-3 py-2 text-[15px] leading-relaxed text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p id="wave-body-hint" className="text-sm text-quiet">
            {'{firma}'} doplní název firmy, {'{ukazka}'} odkaz na ukázku webu. E-mail pak dostanou jen lidé, u kterých ten údaj máme. Odkaz s popiskem: [Vybrat termín](https://vizeon.cz). Podpis napište do textu, odhlášení se přidá samo.
          </p>
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={save} disabled={pending}>Uložit</Button>
          <Button variant="ghost" onClick={test} disabled={pending}>Poslat zkušebně sobě</Button>
          {id && <Button variant="ghost" onClick={remove} disabled={pending}>Smazat</Button>}
        </div>
      </Card>

      <div className="flex flex-col gap-5">
        <Card>
          <CardHead title="Komu" className="mb-3" />
          {form.parentId ? (
            <p className="text-sm text-ink">
              Lidem z vlny {parentName}, kteří neklikli, neodpověděli a nemají schůzku. Vyberou se až při odeslání.
            </p>
          ) : (
            <ul className="flex flex-col">
              {SEGMENT_KEYS.map((key) => (
                <li key={key}>
                  <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
                    <Checkbox
                      checked={form.segments.includes(key)}
                      onCheckedChange={(on) => set('segments', on === true ? [...form.segments, key] : form.segments.filter((s) => s !== key))}
                    />
                    <span className="flex-1">{SEGMENTS[key]}</span>
                    <span className="text-right text-quiet">
                      <span className="font-num text-ink">{counts[key]?.ok ?? 0}</span>
                      {(counts[key]?.missing ?? 0) > 0 && <span className="block text-xs">bez souhlasu {counts[key].missing}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-sm text-quiet">Číslo je počet lidí, kterým e-mail přijde. Bez zapsaného souhlasu, po odhlášení nebo odmítnutí nepřijde nic.</p>
          <Link href="/dashboard/mailing?pohled=lide&stav=bez-souhlasu" className="inline-flex min-h-11 items-center text-sm font-semibold text-navy-700 underline-offset-4 hover:underline">
            Komu chybí souhlas
          </Link>
        </Card>

        <Card className="flex flex-col gap-4">
          <CardHead title="Odeslání" className="mb-0" />
          <Button variant="outline" onClick={show} disabled={pending}>Ukázat náhled a počet lidí</Button>
          {preview && (
            <div className="flex flex-col gap-2 text-sm" role="status">
              <p className="text-ink">
                {form.parentId ? 'Teď by dostalo' : 'Dostane'} <strong className="font-num">{preview.count}</strong> lidí.
                {preview.to && <span className="break-all text-quiet"> Ukázka pro {preview.to}:</span>}
              </p>
              <p className="font-semibold text-ink">{preview.subject}</p>
              <p className="max-h-80 overflow-y-auto rounded-chip bg-navy-50 p-3 break-words whitespace-pre-wrap text-ink">{preview.text}</p>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="wave-limit" className={LABEL}>Nejvíc e-mailů za den</label>
            <Input id="wave-limit" type="number" min={1} max={200} value={form.dailyLimit} onChange={(e) => set('dailyLimit', Number(e.target.value))} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="wave-at" className={LABEL}>Kdy začít (prázdné = hned)</label>
            <Input id="wave-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </div>
          <Button onClick={schedule} disabled={pending || !preview}>{at ? 'Naplánovat vlnu' : 'Odeslat vlnu'}</Button>
          <p className="text-sm text-quiet">{preview ? 'Odchází v pracovní dny od 8 do 18 hodin.' : 'Nejdřív si ukažte náhled a počet lidí.'}</p>
        </Card>
      </div>
    </div>
  )
}
