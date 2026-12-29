import { Suspense } from 'react'
import { ContractsCard } from '@/components/admin/contracts/contracts-card'
import { SitesCard } from '@/components/admin/sites/sites-card'
import { requireAdminPage } from '@/lib/auth'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Plus } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Badge } from '@/components/ui/badge'
import { ContactActions } from '@/components/admin/contact-actions'
import { SendEmailButton } from '@/components/admin/send-email-button'
import { MeetingButton } from '@/components/admin/meetings/meeting-button'
import { ColdHistoryLink } from '@/components/admin/cold/history-link'
import { MeetingGroups } from '@/components/admin/meetings/meeting-list'
import { listMeetings } from '@/lib/admin/meetings'
import { loadMailReadiness } from '@/lib/admin/mail-readiness'
import { ContactForm } from '@/components/admin/contacts/contact-form'
import { ContactVatControl } from '@/components/admin/contacts/contact-vat'
import { loadContactVat } from '@/lib/admin/contact-vat'
import { MergeButton, UnmergeButton } from '@/components/admin/contacts/merge-actions'
import { MemoryCard } from '@/components/admin/memory/memory-card'
import { GdprCard } from '@/components/admin/contacts/gdpr-card'
import { ResearchSection } from '@/components/admin/offers/research-section'
import { ProposalSection } from '@/components/admin/offers/proposal-section'
import { loadContactDetail, type ContactOccurrence } from '@/lib/admin/contacts'
import { loadContactAddresses } from '@/lib/admin/contact-network'
import { ContactAddresses } from '@/components/admin/contacts/contact-addresses'
import { ContactAdCard } from '@/components/admin/ads/contact-ad'
import { loadContactAd } from '@/lib/admin/ads/contact-ad'
import { ContactNewsletterCard } from '@/components/admin/newsletter/contact-newsletter'
import { loadContactNewsletter } from '@/lib/admin/newsletter/sends'
import { TransferButton } from '@/components/admin/newsletter/transfer'
import { loadNewsletterMarks } from '@/lib/admin/newsletter/contacts'
import { EmailConsent } from '@/components/admin/mailing/consent'
import { loadConsentState } from '@/lib/admin/mailing/consents'
import { formatDate } from '@/lib/utils'
import { nameKey } from '@/lib/contacts/normalize'

// Karta kontaktu (AD09): co o člověku víme, kde se objevuje a kdo je asi on
// taky. Sloučení je tady — nikdy se nedělá samo a vždycky se dá vzít zpět.
//
// Souhrn čísel (příjem, zisk, nezaplacené faktury) sem přijde až s pohledy
// z AD13; dokud nejsou, karta nic nepočítá a jen poctivě odkazuje.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const KIND_LABEL: Record<ContactOccurrence['kind'], string> = {
  zakazka: 'Zakázky',
  hovor: 'Hovory',
  konzultace: 'Konzultace',
  poptavka: 'Poptávky z webu',
  asistent: 'Od AI asistenta',
}

const KIND_ORDER: ContactOccurrence['kind'][] = ['zakazka', 'hovor', 'konzultace', 'poptavka', 'asistent']

const REASON_LABEL = {
  jmeno: 'stejné jméno',
  firma: 'stejná firma',
  ico: 'stejné IČO',
} as const

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {hint && <p className="text-sm text-quiet">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

export default async function KontaktPage(props: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await props.params
  if (!UUID.test(id)) notFound()

  const now = Date.now()
  const [detail, readiness, meetings, vat, addresses, adInfo, newsletter] = await Promise.all([
    loadContactDetail(id),
    loadMailReadiness(),
    // Schůzky kontaktu (R-177, SC03): hlavní kontakt i host, dva roky zpět a rok dopředu.
    listMeetings({
      from: new Date(now - 730 * 86_400_000).toISOString(),
      to: new Date(now + 365 * 86_400_000).toISOString(),
      contactId: id,
    }),
    // Plátce DPH (migrace 169, R-182); bez migrace `null` a sekce se neukáže.
    loadContactVat(id),
    // Síť kontaktů (R-199): všechny e-maily a telefony; bez migrace 185 prázdné.
    loadContactAddresses(id),
    // Z které reklamy přišel (R-206, RK06); bez migrace 188 `null` a karta se neukáže.
    loadContactAd(id),
    loadContactNewsletter(id),
  ])
  if (detail === null) notFound()
  const upcomingMeetings = meetings.filter((m) => new Date(m.endsAt).getTime() > now)
  const pastMeetings = meetings.filter((m) => new Date(m.endsAt).getTime() <= now).reverse().slice(0, 20)

  const { contact, merged, occurrences, candidates } = detail

  // „Objevuje se také jako…" — jiné zápisy téhož člověka, jak je nesou řádky
  // v zakázkách a hovorech. Text v nich zůstává jako snímek dokladu.
  const seen = new Set([nameKey(contact.display_name)])
  const alsoKnownAs: string[] = []
  for (const row of occurrences) {
    const written = row.written?.trim()
    if (written === undefined || written === '') continue
    const key = nameKey(written)
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    alsoKnownAs.push(written)
  }

  // Souhlas s obchodními e-maily (R-220) platí pro hlavní e-mail kontaktu; bez migrace 214 `null`.
  const mainEmail = contact.email?.trim().toLowerCase() || null
  const [consent, marks] =
    mainEmail && contact.merged_into === null ? await Promise.all([loadConsentState(mainEmail), loadNewsletterMarks([mainEmail])]) : [null, null]

  const byKind = KIND_ORDER.map((kind) => ({ kind, rows: occurrences.filter((o) => o.kind === kind) })).filter(
    (group) => group.rows.length > 0,
  )

  return (
    <PageShell width="default">
      <Link
        href="/dashboard/kontakty"
        className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-quiet transition-colors hover:text-ink"
      >
        <ArrowLeft size={15} strokeWidth={1.75} aria-hidden />
        Kontakty
      </Link>

      <PageHeader
        title={contact.display_name}
        subtitle={contact.company ?? (contact.last_seen_at !== null ? `Naposledy ${formatDate(contact.last_seen_at)}` : undefined)}
        subtitleFont="sans"
      />

      {/*
        Zavolat a napsat rovnou z karty (AD10). Karta kontaktu je jediná
        obrazovka, která je o člověku celá — a jako jediná to do AD10 neuměla.
      */}
      <div className="flex flex-wrap items-center gap-3">
        <ContactActions
          phone={contact.phone}
          email={contact.email}
          context={{ projectName: contact.company ?? contact.display_name }}
          emptyHint="Kontakt nemá telefon ani e-mail. Doplňte je v Údajích a zavoláte jedním klikem."
        />
        {/* Portfolio, Nabídka nebo Schůzka s Google Meet (R-132). Sloučený kontakt nepíšeme: e-mail patří tomu, do kterého je sloučený. */}
        {contact.merged_into === null && (
          <SendEmailButton
            appearance="primary"
            readiness={readiness}
            target={{ kind: 'contact', id: contact.id, company: contact.company ?? contact.display_name, email: contact.email }}
          />
        )}
        {/* Schůzka s Google Meet jedním formulářem pro celý admin (R-177). */}
        {contact.merged_into === null && (
          <MeetingButton
            context={{ kind: 'kontakt', contactId: contact.id }}
            initial={{
              guests: [
                { contactId: contact.id, name: contact.display_name, email: contact.email ?? '', phone: contact.phone ?? '' },
              ],
            }}
          />
        )}
        {/* Firma z cold callingu: všechny hovory a výsledky (R-179, CC03). */}
        <ColdHistoryLink contactId={contact.id} />
        {/*
          Nová zakázka odsud, ne z prázdného formuláře (AD15): s `?kontakt=`
          se předvyplní jméno, kontakt, druh práce i poslední cena.
        */}
        <Link
          href={`/dashboard/new?kontakt=${contact.id}`}
          className="inline-flex min-h-11 items-center gap-2 rounded-chip border border-navy-200 px-4 text-sm font-medium text-ink transition-colors hover:bg-navy-50"
        >
          <Plus size={15} strokeWidth={1.75} aria-hidden />
          Nová zakázka
        </Link>
      </div>

      {contact.merged_into !== null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-navy-100 bg-navy-50 px-4 py-3">
          <p className="text-sm text-ink">
            Tenhle kontakt je sloučený do{' '}
            <Link href={`/dashboard/kontakty/${contact.merged_into}`} className="font-semibold underline">
              {contact.merged_into_name ?? 'jiného kontaktu'}
            </Link>
            . Nic se nesmazalo, jde to vzít zpět.
          </p>
          <UnmergeButton sourceId={contact.id} />
        </div>
      )}

      {alsoKnownAs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-quiet">Objevuje se také jako</span>
          {alsoKnownAs.slice(0, 8).map((written) => (
            <Badge key={written} variant="outline">
              {written}
            </Badge>
          ))}
        </div>
      )}

      {/*
        `grid-cols-1` tu není navíc: bez něj má jediný sloupec šířku `auto`,
        takže ho nejširší vnitřek (datum u položky, pole formuláře) roztáhne
        přes okno — na 390 px stránka přetékala o 71 px. `minmax(0,…)` to
        podlahou na nule zaručí v obou rozvrženích.
      */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-8">
          {/* Nabídka a rozbor firmy (R-147, R-155). Sloučený kontakt je nemá: patří kořeni. */}
          {contact.merged_into === null && (
            <ProposalSection
              contactId={contact.id}
              company={contact.company ?? contact.display_name}
              email={contact.email}
              readiness={readiness}
            />
          )}
          {contact.merged_into === null && <ResearchSection contactId={contact.id} />}

          <Section title="Schůzky" hint="Schůzky s Google Meet, kde je tenhle člověk hostem. Klik otevře detail.">
            <div className="rounded-box border border-navy-100 bg-surface px-3 py-2">
              <MeetingGroups
                groups={[
                  { label: 'Nadcházející', meetings: upcomingMeetings },
                  { label: 'Proběhlé', meetings: pastMeetings },
                ]}
                empty={<p className="px-1 py-3 text-sm text-quiet">Zatím žádná. Domluvíte ji tlačítkem Domluvit schůzku nahoře.</p>}
              />
            </div>
          </Section>

          {/* Paměť kontaktu (AD15): co o něm víme z historie a co si k němu někdo zapsal. */}
          <MemoryCard scope="contact" refId={contact.id} />

          <Suspense fallback={null}>
            <ContractsCard contactId={contact.id} />
          </Suspense>

          <Suspense fallback={null}>
            <SitesCard contactId={contact.id} />
          </Suspense>

          <Section
            title="Kde se objevuje"
            hint="Zakázky, hovory a dokončená práce, které patří k tomuhle člověku."
          >
            {byKind.length === 0 ? (
              <p className="rounded-box border border-dashed border-navy-200 px-4 py-6 text-sm text-quiet">
                Zatím nikde. Kontakt se naváže, až z něj vznikne hovor nebo zakázka.
              </p>
            ) : (
              <div className="flex flex-col gap-5">
                {byKind.map((group) => (
                  <div key={group.kind} className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-quiet">
                      {KIND_LABEL[group.kind]}
                    </h3>
                    <ul className="overflow-hidden rounded-box border border-navy-100 bg-surface">
                      {group.rows.map((row) => (
                        <li key={`${row.kind}-${row.id}`} className="border-t border-navy-100 first:border-t-0">
                          {row.href !== null ? (
                            <Link
                              href={row.href}
                              className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-navy-50/60"
                            >
                              <span className="min-w-0 truncate text-sm text-ink">{row.title}</span>
                              {row.at !== null && <span className="shrink-0 font-num text-xs text-quiet">{formatDate(row.at)}</span>}
                            </Link>
                          ) : (
                            <div className="flex items-center justify-between gap-3 px-4 py-3">
                              <span className="min-w-0 truncate text-sm text-ink">{row.title}</span>
                              {row.at !== null && <span className="shrink-0 font-num text-xs text-quiet">{formatDate(row.at)}</span>}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {merged.length > 0 && (
            <Section title="Sloučené kontakty" hint="Zápisy téhož člověka, které už vedou sem.">
              <ul className="overflow-hidden rounded-box border border-navy-100 bg-surface">
                {merged.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-navy-100 px-4 py-3 first:border-t-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-ink">{row.display_name}</p>
                      <p className="truncate font-num text-xs text-quiet">{row.phone ?? row.email ?? '—'}</p>
                    </div>
                    <UnmergeButton sourceId={row.id} />
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <div className="flex flex-col gap-8">
          <Section title="Údaje">
            <ContactForm
              id={contact.id}
              initial={{
                display_name: contact.display_name,
                company: contact.company,
                email: contact.email,
                phone: contact.phone,
                ico: contact.ico,
                dic: contact.dic,
                address: contact.address,
                note: contact.note,
              }}
            />
          </Section>

          {addresses.some((a) => !a.primary || a.heldBy !== null) && (
            <Section
              title="Všechny e-maily a telefony"
              hint="Každá adresa, kterou jste u kontaktu použili. Našeptávač i hledání (⌘K) ho podle nich najdou."
            >
              <ContactAddresses contactId={contact.id} contactName={contact.display_name} addresses={addresses} />
            </Section>
          )}

          {vat && (
            <Section title="DPH" hint="Propíše se do faktur klienta a do přehledů plátců a neplátců.">
              <ContactVatControl contactId={contact.id} value={vat.value} source={vat.source} invoices={vat.invoices} />
            </Section>
          )}

          {contact.merged_into === null && candidates.length > 0 && (
            <Section
              title="Možné duplicity"
              hint="Někdo se stejným jménem, firmou nebo IČEM. Sloučení se dá vzít zpět."
            >
              <ul className="flex flex-col gap-2">
                {candidates.map((candidate) => (
                  <li
                    key={candidate.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-box border border-navy-100 bg-surface px-4 py-3"
                  >
                    <div className="min-w-0">
                      <Link href={`/dashboard/kontakty/${candidate.id}`} className="truncate text-sm font-medium text-ink hover:underline">
                        {candidate.display_name}
                      </Link>
                      <p className="truncate font-num text-xs text-quiet">
                        {candidate.phone ?? candidate.email ?? '—'} · {REASON_LABEL[candidate.reason]}
                      </p>
                    </div>
                    <MergeButton
                      sourceId={candidate.id}
                      targetId={contact.id}
                      sourceName={candidate.display_name}
                      targetName={contact.display_name}
                    />
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {adInfo && <ContactAdCard contactId={contact.id} name={contact.display_name} data={adInfo} />}

          {mainEmail && consent && (
            <Section title="E-maily s nabídkou" hint="Bez zapsaného souhlasu mu žádná vlna z E-mailů nepřijde.">
              <EmailConsent key={mainEmail} email={mainEmail} name={contact.company ?? contact.display_name} initial={consent} detail />
            </Section>
          )}

          {newsletter ? (
            <ContactNewsletterCard data={newsletter} />
          ) : (
            mainEmail &&
            marks && (
              <Section title="Newsletter" hint="Kontakt zůstane tady a přibude i v Newsletteru. E-maily mu začnou chodit, až bude mít zapsaný souhlas.">
                <div>
                  <TransferButton from="kontakty" id={contact.id} email={mainEmail} mark={marks[mainEmail] ?? null} />
                </div>
              </Section>
            )
          )}

          {/* GDPR (plán Z3): sloučený kontakt patří kořeni, výmaz i export jdou přes něj. */}
          {contact.merged_into === null && <GdprCard contactId={contact.id} name={contact.display_name} />}
        </div>
      </div>
    </PageShell>
  )
}
