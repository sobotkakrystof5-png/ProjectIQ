import { OfferChoice } from '@/components/offers/offer-choice'
import { OfferSeen } from '@/components/offers/offer-seen'
import { EditorialRule, Pixel, VizeonLogo, VizeonRoot, vizeonLink } from '@/components/vizeon/brand'
import { amountForPercent } from '@/lib/admin/invoice-kinds'
import type { ClientOffer } from '@/lib/admin/offers/proposal-model'
import type { VariantKey } from '@/lib/admin/offers/pricing'
import { cn } from '@/lib/utils'

/**
 * Stránka nabídky ve značce VIZEON (R-155, vzhled R-221 podle docs/vizeon/DESIGN.md).
 * Stejná pro klienta (`/nabidka/[token]`) i pro náhled Kryštofa (`preview`).
 * Ukazuje jen co klient dostane, cenu a větu o návratnosti; obrázek o firmě
 * z rozboru sem nepatří (plán, oddíl 5 „Co vidí klient"). Všechen text jen jako text.
 */

export type OfferIssuer = {
  brand: string
  person: string
  email: string
  phone: string
  web: string
  vatPayer: boolean
}

const date = (iso: string) =>
  new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Prague' }).format(
    new Date(iso),
  )

const H2 = 'font-vizeon text-[36px] font-medium leading-[1.05] tracking-[-0.01em] text-balance sm:text-[52px]'

export function OfferDocument({
  offer,
  issuer,
  token,
  preview = false,
}: {
  offer: ClientOffer
  issuer: OfferIssuer
  /** `null` = náhled bez odkazu (koncept). */
  token: string | null
  preview?: boolean
}) {
  const web = issuer.web.replace(/^https?:\/\//, '').replace(/\/$/, '')
  const deposits = Object.fromEntries(
    offer.variants.map((v) => [v.key, amountForPercent(v.price, offer.depositPercent)]),
  ) as Record<VariantKey, number>
  const facts = [
    offer.sentAt && { label: 'Připraveno', value: date(offer.sentAt) },
    offer.validUntil && { label: 'Platí do', value: date(offer.validUntil) },
    issuer.person && { label: 'Připravil', value: issuer.person },
  ].filter((f): f is { label: string; value: string } => Boolean(f))

  return (
    <VizeonRoot embedded={preview}>
      {!preview && token !== null && <OfferSeen token={token} />}
      {preview && (
        <p className="bg-ink px-4 py-3 text-center text-sm text-white" data-print="hide">
          Náhled: takhle nabídku uvidí klient. Tlačítka jsou tady vypnutá.
        </p>
      )}

      <div className="mx-auto max-w-[75rem] px-5 sm:px-8">
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-6 sm:py-8">
          <VizeonLogo height={34} />
          {issuer.phone && (
            <a href={`tel:${issuer.phone.replace(/\s/g, '')}`} className={cn(vizeonLink, 'inline-flex min-h-11 items-center text-[15px] font-semibold tabular-nums')}>
              {issuer.phone}
            </a>
          )}
        </header>

        <main>
          <section className="pb-20 pt-10 sm:pb-28 sm:pt-16">
            <h1 className="max-w-[20ch] font-vizeon text-[clamp(2.625rem,7vw,5rem)] font-medium leading-[1.02] tracking-[-0.02em] text-balance [overflow-wrap:anywhere]">
              Nabídka nového webu pro {offer.company}
            </h1>
            <div className="mt-10 grid items-start gap-10 sm:mt-14 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-14">
              <div className="flex max-w-[42rem] flex-col gap-6">
                <p className="whitespace-pre-line text-[18px] leading-[1.6] sm:text-[19px]">{offer.intro}</p>
                {offer.payback && (
                  <p className="text-[19px] font-semibold leading-[1.6] sm:text-[21px]">
                    <span className="vz-marker">{offer.payback}</span>
                  </p>
                )}
              </div>
              {facts.length > 0 && (
                <dl className="border-b border-vz-line text-[15px]">
                  {facts.map((f) => (
                    <div key={f.label} className="flex items-baseline justify-between gap-4 border-t border-vz-line py-3">
                      <dt>{f.label}</dt>
                      <dd className="text-right font-semibold tabular-nums">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
            {(offer.expired || offer.locked) && (
              <p role="status" className="mt-10 flex max-w-[42rem] gap-3.5 rounded-vz border border-vz-line bg-surface px-5 py-4 text-[17px] leading-[1.5]">
                <Pixel className="mt-[9px]" />
                {offer.locked
                  ? 'Na vašem webu už pracuji. Kdybyste cokoli potřebovali, napište mi.'
                  : `Platnost nabídky skončila${offer.validUntil ? ` ${date(offer.validUntil)}` : ''}. Napište mi a ceny vám rád potvrdím znovu.`}
              </p>
            )}
          </section>

          <section aria-labelledby="varianty" className="pb-24 sm:pb-32">
            <h2 id="varianty" className={H2}>
              {offer.locked || offer.chosen ? 'Vaše varianta' : offer.expired ? 'Varianty' : 'Vyberte si variantu'}
            </h2>
            <div className="mt-9 sm:mt-12">
              <OfferChoice token={token} offer={offer} deposits={deposits} vatPayer={issuer.vatPayer} preview={preview} />
            </div>
          </section>

          {offer.always.length > 0 && (
            <Editorial title="V ceně každé varianty">
              <ul>
                {offer.always.map((item) => (
                  <li key={item} className="flex gap-3.5 border-t border-vz-line py-4 text-[17px] leading-[1.55] last:border-b">
                    <Pixel className="mt-[9px]" />
                    {item}
                  </li>
                ))}
              </ul>
            </Editorial>
          )}

          {!offer.locked && !offer.expired && (
            <Editorial title="Co bude dál">
              <ol>
                <Step title="Vyberete variantu">Stačí jedno kliknutí tady v nabídce. Kdybyste si to rozmysleli, volbu změníte stejně.</Step>
                <Step title="Do 24 hodin se ozvu">
                  {offer.autoDeposit && offer.depositPercent > 0
                    ? `Pošlu vám zálohovou fakturu na ${offer.depositPercent} % ceny a domluvíme další postup.`
                    : 'Domluvíme další postup.'}
                </Step>
                <Step title="Web spustíme">
                  {offer.depositPercent > 0 && offer.depositPercent < 100
                    ? 'Zbytek ceny zaplatíte až po spuštění webu.'
                    : offer.depositPercent >= 100
                      ? 'Web je v tu chvíli celý zaplacený.'
                      : 'Celou cenu zaplatíte až po spuštění webu.'}
                </Step>
              </ol>
            </Editorial>
          )}

          <EditorialRule />
          <section aria-labelledby="kontakt" className="grid gap-10 py-16 sm:py-24 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-14">
            <div>
              <h2 id="kontakt" className={H2}>
                Máte otázku?
              </h2>
              <p className="mt-5 max-w-[34rem] text-[18px] leading-[1.6]">Napište mi nebo zavolejte, rád vám nabídku vysvětlím.</p>
            </div>
            <div className="flex items-start gap-4">
              {issuer.person === 'Kryštof Sobotka' && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src="/vizeon/krystof.png" alt="" width={72} height={72} className="h-[72px] w-[72px] shrink-0" />
              )}
              <div className="flex min-w-0 flex-col">
                {issuer.person && <p className="font-vizeon text-[24px] font-medium leading-tight">{issuer.person}</p>}
                {issuer.email && (
                  <a href={`mailto:${issuer.email}`} className={cn(vizeonLink, 'inline-flex min-h-11 items-center break-all text-[17px] font-semibold')}>
                    {issuer.email}
                  </a>
                )}
                {issuer.phone && (
                  <a
                    href={`tel:${issuer.phone.replace(/\s/g, '')}`}
                    className={cn(vizeonLink, 'inline-flex min-h-11 items-center self-start text-[17px] font-semibold tabular-nums')}
                  >
                    {issuer.phone}
                  </a>
                )}
              </div>
            </div>
          </section>
        </main>

        <footer className="pb-10 pt-4 sm:pb-14">
          <VizeonLogo height={300} className="h-auto w-full" />
          <p className="mt-10 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[14px]">
            {web && (
              <>
                <a href={`https://${web}`} className={cn(vizeonLink, 'inline-flex min-h-11 items-center')}>
                  {web}
                </a>
                <Pixel className="h-1.5 w-1.5" />
              </>
            )}
            <span>Vystaveno v systému ZakazIQ</span>
          </p>
        </footer>
      </div>
    </VizeonRoot>
  )
}

/** Nadpis vlevo, řádky vpravo: stejný rytmus jako na vizeon.cz. */
function Editorial({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-8 pb-24 sm:pb-32 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14">
      <h2 className={H2}>{title}</h2>
      {children}
    </section>
  )
}

function Step({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3.5 border-t border-vz-line py-5 last:border-b">
      <Pixel className="mt-[10px]" />
      <div>
        <h3 className="text-[18px] font-semibold leading-[1.5]">{title}</h3>
        <p className="mt-1 text-[17px] leading-[1.55]">{children}</p>
      </div>
    </li>
  )
}
