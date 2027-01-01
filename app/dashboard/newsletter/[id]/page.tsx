import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card, CardHead } from '@/components/admin/card'
import { BackLink, czDay } from '@/components/admin/newsletter/bits'
import { EVENT_LABEL, plainLink } from '@/lib/admin/newsletter/analytics'
import { sourceLabel, VIA_LABEL } from '@/lib/admin/newsletter/model'
import { RECORDED_CONSENT } from '@/lib/admin/newsletter/transfer-model'
import { loadSubscriber, type SubscriberDetail } from '@/lib/admin/newsletter/sends'
import { isNewsletterReady } from '@/lib/admin/newsletter/store'
import { formatPragueShortDateTime } from '@/lib/prague-time'

// Jeden odběratel (R-217): co s e-maily dělal a čím je doložený jeho souhlas.

export default async function SubscriberPage(props: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const id = z.uuid().safeParse((await props.params).id)
  const s = id.success && (await isNewsletterReady()) ? await loadSubscriber(id.data) : null
  if (!s) notFound()

  return (
    <PageShell>
      <BackLink href="/dashboard/newsletter">Všichni odběratelé</BackLink>
      <PageHeader title={s.email} subtitle={state(s)} subtitleFont="sans" className="break-all" />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHead title="Co s e-maily dělal" />
          {s.events.length === 0 ? (
            <p className="text-sm text-quiet">
              {s.unsubscribedAt ? 'Nic tu není. Po odhlášení tyhle záznamy do 30 dnů mažeme.' : 'Zatím žádný newsletter nedostal.'}
            </p>
          ) : (
            <ol className="flex flex-col divide-y divide-navy-100 text-sm">
              {s.events.map((e, i) => (
                <li key={i} className="flex items-start justify-between gap-4 py-2.5">
                  <span className="min-w-0">
                    <span className={e.type === 'click' ? 'font-semibold text-ink' : 'text-ink'}>{EVENT_LABEL[e.type] ?? e.type}</span>{' '}
                    {e.url && <span className="break-all text-ink">{plainLink(e.url)}</span>}
                    <Link href={`/dashboard/newsletter/rozesilky/${e.slug}`} className="block text-xs text-quiet hover:underline">{e.title}</Link>
                  </span>
                  <span className="shrink-0 font-num text-xs text-quiet">{formatPragueShortDateTime(e.at)}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card>
          <CardHead title="Souhlas a údaje" />
          <dl className="flex flex-col gap-3 text-sm">
            <Row label="Web">{s.website ?? 'neuvedl'}</Row>
            {s.consentVersion === RECORDED_CONSENT ? (
              <>
                <Row label="Odkud">{sourceLabel(s.source)}</Row>
                <Row label="Souhlas ze dne">{czDay(s.confirmedAt)}</Row>
                <Row label="Zapsaný souhlas"><span className="whitespace-pre-line">{s.consentText}</span></Row>
              </>
            ) : (
              <>
                <Row label="Kde se přihlásil">{sourceLabel(s.source)}</Row>
                <Row label="Přihlásil se">{formatPragueShortDateTime(s.requestedAt)}, potvrdil {formatPragueShortDateTime(s.confirmedAt)}</Row>
                <Row label={`Znění souhlasu (${s.consentVersion})`}>{s.consentText}</Row>
              </>
            )}
            {s.earlierConsents > 0 && <Row label="Dřívější souhlasy">{s.earlierConsents}</Row>}
            <Row label="Ecomail">{ecomail(s)}</Row>
            {s.contactId && (
              <Row label="Kontakt">
                <Link href={`/dashboard/kontakty/${s.contactId}`} className="font-medium text-navy-700 underline underline-offset-2 dark:text-navy-200">Otevřít kontakt</Link>
              </Row>
            )}
          </dl>
        </Card>
      </div>
    </PageShell>
  )
}

const state = (s: SubscriberDetail): string => {
  if (s.unsubscribedAt) return `${s.unsubscribedVia ? VIA_LABEL[s.unsubscribedVia] : 'odhlášen'} ${czDay(s.unsubscribedAt)}`.replace(/^./, (c) => c.toUpperCase())
  if (s.undeliverable) return 'Odebírá, ale e-mail na tuhle adresu nedochází.'
  return `Odebírá od ${czDay(s.confirmedAt)}`
}

const ecomail = (s: SubscriberDetail): string => {
  if (s.ecomail === 'error') return s.ecomailError ?? 'Ecomail ho nepřijal.'
  if (s.ecomail === 'pending') return s.ecomailAt ? 'Poslední změna čeká na předání.' : 'Zatím tam není.'
  return s.ecomailAt ? `Předáno ${formatPragueShortDateTime(s.ecomailAt)}` : 'Odhlášený i tam.'
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-quiet">{label}</dt>
      <dd className="mt-0.5 break-words text-ink">{children}</dd>
    </div>
  )
}
