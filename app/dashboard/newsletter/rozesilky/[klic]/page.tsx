import { notFound } from 'next/navigation'
import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardHead } from '@/components/admin/card'
import { BackLink, PersonLink, Stat } from '@/components/admin/newsletter/bits'
import { EVENT_LABEL, formatRate, rate, usualLabel } from '@/lib/admin/newsletter/analytics'
import { loadSend, type SendPerson } from '@/lib/admin/newsletter/sends'
import { isNewsletterReady } from '@/lib/admin/newsletter/store'
import { formatPragueShortDateTime } from '@/lib/prague-time'

// Jedna rozesílka (R-217): čísla proti ostatním, na co lidé klikali a kdo to byl.

export default async function SendPage(props: { params: Promise<{ klic: string }> }) {
  await requireAdminPage()
  const { klic } = await props.params
  const detail = (await isNewsletterReady()) ? await loadSend(klic) : null
  if (!detail) notFound()
  const { send, others, links, people } = detail
  const heading = send.subject ?? send.title

  return (
    <PageShell>
      <BackLink href="/dashboard/newsletter/rozesilky">Všechny rozesílky</BackLink>
      <PageHeader
        title={heading}
        subtitle={send.sentAt ? `Odesláno ${formatPragueShortDateTime(send.sentAt)}, ${send.recipients.toLocaleString('cs-CZ')} příjemců` : `Automatický e-mail, spustil se ${send.recipients}×`}
        subtitleFont="sans"
        action={
          send.archiveUrl ? (
            <a href={send.archiveUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'outline' })}>Zobrazit e-mail</a>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Kliklo" value={formatRate(rate(send.clicked, send.delivered))} hint={usualLabel(others, 'click') ?? `${send.clicked} lidí`} />
        <Stat label="Otevřelo" value={formatRate(rate(send.opened, send.delivered))} hint={usualLabel(others, 'open') ?? `${send.opened} lidí`} />
        <Stat label="Odhlásilo se" value={send.unsubscribed} hint={usualLabel(others, 'unsub')} />
        <Stat label="Nedošlo" value={send.bounced} hint={send.spam > 0 ? `jako spam označilo ${send.spam}` : `doručeno ${send.delivered}`} />
      </div>
      {send.machineOpens > 0 && (
        <p className="text-sm text-quiet">
          {send.machineOpens} otevření udělal sám poštovní program, ne člověk. O zájmu řeknou víc kliknutí.
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardHead title="Na co klikali" />
          {links.length === 0 ? (
            <p className="text-sm text-quiet">Na žádný odkaz zatím nikdo neklikl.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-navy-100 text-sm">
              {links.map((l) => (
                <li key={l.url} className="flex items-start justify-between gap-4 py-2.5">
                  <span className="min-w-0 break-all text-ink">{l.url}</span>
                  <span className="shrink-0 text-right font-num text-ink">
                    {l.people} {l.people === 1 ? 'člověk' : l.people < 5 ? 'lidé' : 'lidí'}
                    <span className="block text-xs text-quiet">{l.clicks}× celkem</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHead title="Kdo co udělal" hint="Nejdřív ti, kdo klikli. Odhlášené po 30 dnech ze seznamu mažeme." />
          {people.length === 0 ? (
            <p className="text-sm text-quiet">Zatím bez odezvy.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-navy-100">
              {people.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-4 py-2.5">
                  <PersonLink id={p.id} email={p.email} website={p.website} />
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant={TONE[p.type]}>{EVENT_LABEL[p.type]}{p.count > 1 ? ` ${p.count}×` : ''}</Badge>
                    <span className="font-num text-xs text-quiet">{formatPragueShortDateTime(p.at)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </PageShell>
  )
}

const TONE: Record<SendPerson['type'], 'confirmed' | 'neutral' | 'danger' | 'outline'> = {
  click: 'confirmed',
  open: 'neutral',
  unsub: 'outline',
  spam: 'danger',
  hard_bounce: 'danger',
}
