'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'
import { SiteReportView } from '@/components/sites/site-report-view'
import {
  cancelReportSendAction,
  prepareSiteReportAction,
  refreshReportAction,
  saveReportIntroAction,
  sendAllReportsAction,
  sendReportAction,
} from '@/app/sites-actions'
import { periodName } from '@/lib/admin/sites/report-model'
import type { SiteReport } from '@/lib/admin/sites/reports'
import { cn } from '@/lib/utils'

/**
 * Měsíční zprávy webu (R-213, SW04): koncept za minulý měsíc, úvod od vás,
 * náhled přesně jak ho uvidí klient a Poslat. Nic neodejde samo; po Poslat
 * je 15 s na Zpět.
 */

const SEND_SECONDS = 15
const czDateTime = (iso: string) => {
  const d = new Date(iso)
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' }).format(d)
}

function undoToast(title: string, ids: string[], siteId: string | undefined, refresh: () => void) {
  toast.success(title, {
    description: `Odejde za ${SEND_SECONDS} s.`,
    duration: SEND_SECONDS * 1000,
    undo: async () => {
      const back = await cancelReportSendAction(ids, siteId)
      if (!back.ok) toast.error(back.error)
      else if (back.stopped === 0) toast.error('Už odešlo, vrátit to nejde.')
      else toast.success(back.stopped === 1 ? 'Zpráva neodejde' : `Zprávy neodejdou (${back.stopped})`)
      refresh()
    },
  })
}

function DraftEditor({ report, siteId, recipient }: { report: SiteReport; siteId: string; recipient: string | null }) {
  const router = useRouter()
  const [intro, setIntro] = useState(report.intro)
  const [pending, start] = useTransition()
  const dirty = intro !== report.intro

  const save = () =>
    start(async () => {
      const res = await saveReportIntroAction(report.id, siteId, intro)
      if (!res.ok) toast.error(res.error)
      else {
        toast.success('Úvod uložený')
        router.refresh()
      }
    })

  const reload = () =>
    start(async () => {
      const res = await refreshReportAction(report.id, siteId)
      if (!res.ok) toast.error(res.error)
      else {
        toast.success('Čísla načtená znovu')
        router.refresh()
      }
    })

  const send = () =>
    start(async () => {
      if (dirty) {
        const saved = await saveReportIntroAction(report.id, siteId, intro)
        if (!saved.ok) {
          toast.error(saved.error)
          return
        }
      }
      const res = await sendReportAction(report.id, siteId)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      undoToast(`Zpráva jde na ${res.to}`, [report.id], siteId, () => router.refresh())
      router.refresh()
    })

  const waiting = report.sendTo !== null
  return (
    <div className="flex flex-col gap-4">
      <div>
        <label htmlFor={`intro-${report.id}`} className="mb-1.5 block text-sm font-medium text-ink">
          Úvod pro klienta
        </label>
        <textarea
          id={`intro-${report.id}`}
          value={intro}
          onChange={(e) => setIntro(e.target.value)}
          maxLength={2000}
          rows={4}
          disabled={waiting}
          placeholder="Pár vět od vás: co se v měsíci povedlo, co doporučujete dál. Nepovinné."
          className={cn(inputClass, 'min-h-28 py-2.5')}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={send} disabled={pending || waiting || !recipient} className="min-h-11">
          {waiting ? 'Odesílá se…' : 'Poslat klientovi'}
        </Button>
        {dirty && !waiting && (
          <Button type="button" variant="outline" onClick={save} disabled={pending} className="min-h-11">
            Uložit úvod
          </Button>
        )}
        {!waiting && (
          <Button type="button" variant="ghost" onClick={reload} disabled={pending} className="min-h-11">
            Načíst čísla znovu
          </Button>
        )}
      </div>
      <p className="text-xs text-quiet">
        {recipient
          ? `Půjde na ${recipient}. Klient dostane e-mail s odkazem; má-li klientský prostor, najde zprávu i tam.`
          : 'U webu ani u klienta není e-mail. Doplňte ho v Přehledu › Upravit (E-mail pro zprávy).'}
      </p>
    </div>
  )
}

export function ReportsPanel({
  siteId,
  reports,
  recipient,
  canPrepare,
  lastPeriod,
}: {
  siteId: string
  reports: SiteReport[]
  recipient: string | null
  /** Web je ve správě a za minulý měsíc zprávu ještě nemá. */
  canPrepare: boolean
  lastPeriod: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()

  const prepare = () =>
    start(async () => {
      const res = await prepareSiteReportAction(siteId)
      if (!res.ok) toast.error(res.error)
      else {
        toast.success(`Koncept za ${periodName(lastPeriod)} je připravený`)
        router.refresh()
      }
    })

  return (
    <div className="flex flex-col gap-5">
      {canPrepare && (
        <Card>
          <CardHead
            title={`Zpráva za ${periodName(lastPeriod)}`}
            hint="Koncept vzniká sám 1. den v měsíci. Tenhle web ho zatím nemá, můžete ho připravit hned."
          />
          <Button type="button" variant="outline" onClick={prepare} disabled={pending} className="min-h-11 self-start">
            Připravit zprávu
          </Button>
        </Card>
      )}

      {reports.length === 0 && !canPrepare && (
        <Card>
          <p className="text-sm text-quiet">Zatím žádná zpráva. První koncept vznikne 1. den příštího měsíce.</p>
        </Card>
      )}

      {reports.map((r) => (
        <Card key={r.id}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-ink">{periodName(r.period)}</h2>
            {r.status === 'sent' ? (
              <Badge variant="confirmed">{r.sentAt ? `Odesláno ${czDateTime(r.sentAt)}` : 'Odesláno'}</Badge>
            ) : r.sendTo ? (
              <Badge variant="signal">Odesílá se</Badge>
            ) : (
              <Badge variant="neutral">Koncept</Badge>
            )}
          </div>
          {r.status === 'sent' && r.sentTo && <p className="mb-4 text-sm text-quiet">Šla na {r.sentTo}.</p>}
          {r.status === 'draft' && <DraftEditor report={r} siteId={siteId} recipient={recipient} />}
          {r.data ? (
            <details className="mt-5 rounded-box border border-navy-100" open={r.status === 'draft'}>
              <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-ink">
                {r.status === 'draft' ? 'Náhled, jak ho uvidí klient' : 'Co klient dostal'}
              </summary>
              <div className="border-t border-navy-100 bg-ground p-4 sm:p-6">
                <SiteReportView data={r.data} intro={r.intro} />
              </div>
            </details>
          ) : (
            <p className="text-sm text-danger">Čísla zprávy se nepodařilo přečíst.</p>
          )}
        </Card>
      ))}
    </div>
  )
}

/** Hromadně: všechny připravené koncepty za měsíc (výpis Správy). */
export function SendAllReportsButton({ period, count }: { period: string; count: number }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const send = () =>
    start(async () => {
      const res = await sendAllReportsAction(period)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      undoToast(res.ids.length === 1 ? 'Zpráva jde klientovi' : `Zprávy jdou klientům (${res.ids.length})`, res.ids, undefined, () => router.refresh())
      router.refresh()
    })
  return (
    <Button type="button" onClick={send} disabled={pending} className="min-h-11">
      Poslat všechny připravené ({count})
    </Button>
  )
}
