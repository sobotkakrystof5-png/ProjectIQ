import Link from 'next/link'
import { Suspense } from 'react'
import { ContractsCard } from '@/components/admin/contracts/contracts-card'
import { SitesCard } from '@/components/admin/sites/sites-card'
import { ProjectTeamCard } from '@/components/admin/team/project-team-card'
import { TeamWorkCard } from '@/components/admin/team/team-work-card'
import { notFound } from 'next/navigation'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { batchTolerant, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { ProjectForm } from '@/components/ProjectForm'
import { ShareButton } from '@/components/ShareButton'
import { PortalLinkRotate } from '@/components/admin/portal-link-rotate'
import { QRCodeDisplay } from '@/components/QRCodeDisplay'
import { StatusBadge } from '@/components/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card, CardHead, CARD_CLASS } from '@/components/admin/card'
import { ClientMessagesEditor } from '@/components/ClientMessagesEditor'
import { FeedbackFeed } from '@/components/FeedbackFeed'
import { ConsultationCalendar } from '@/components/ConsultationCalendar'
import { ProjectNotesPanel } from '@/components/ProjectNotesPanel'
import { DeleteButton } from '@/components/DeleteButton'
import { CloseProjectButton, ReopenProjectButton } from '@/components/admin/close-project'
import { ProjectJourney } from '@/components/admin/project-journey'
import { MemoryCard } from '@/components/admin/memory/memory-card'
import { HandoverCard } from '@/components/admin/handover-card'
import { InvoiceArchive } from '@/components/InvoiceArchive'
import { ProjectCosts } from '@/components/admin/costs/project-costs'
import { ClientRequestCard, type ClientRequestCardData } from '@/components/ClientRequestCard'
import { ContactActions } from '@/components/admin/contact-actions'
import { ProjectActivityPanel } from '@/components/ProjectActivityPanel'
import { AgentKeyPanel } from '@/components/AgentKeyPanel'
import { AdminProjectChat } from '@/components/admin/chat/project-chat'
import { WorkItems } from '@/components/process/work-items'
import { AddWorkItemForm } from '@/components/admin/process/add-work-item'
import { ProjectSummaries } from '@/components/admin/client-summary/project-summaries'
import { loadAdminProjectProcess } from '@/lib/admin/process'
import { isAgreement } from '@/lib/process/model'
import { setWorkItemStatus } from '@/app/process-actions'
import { EntryList, ItemTime } from '@/components/admin/process/item-time'
import { AddTimeEntryForm, RunningTimerBar } from '@/components/admin/process/add-time-entry'
import { loadProjectTime } from '@/lib/admin/work-time'
import { effectiveRate, formatHours, formatRate, sumMinutes } from '@/lib/process/time'
import { PortalAccessCard } from '@/components/admin/portal-access-card'
import { WebKeyPanel } from '@/components/admin/web-key-panel'
import { MediaPanel } from '@/components/admin/media/media-panel'
import { loadAdminMedia } from '@/lib/admin/project-media'
import { DocumentsPanel } from '@/components/admin/documents/documents-panel'
import { loadProjectPins } from '@/lib/admin/project-documents'
import { adminMediaUrl } from '@/lib/project-media/model'
import { pinPreviews } from '@/lib/project-documents/model'
import { WebLeadsChart } from '@/components/client-web/web-leads-chart'
import { loadProjectWebLeads } from '@/lib/client-web/keys'
import { buildWebEnvBlock, buildWebSnippet, buildWebTestCommand } from '@/lib/client-web/setup'
import { ProjectPhasesCard } from '@/components/admin/phases/project-phases-card'
import { getProjectInvoices } from '@/lib/admin/invoice-queries'
import { BillingBar } from '@/components/admin/invoices/billing-bar'
import { Button } from '@/components/ui/button'
import { isKindsReady, loadProjectBilling } from '@/lib/admin/project-billing'
import { billingOverview, kindAvailability, type InvoiceKind } from '@/lib/admin/invoice-kinds'
import { getPragueTodayISO } from '@/lib/prague-time'
import { getProjectCosts } from '@/lib/admin/cost-queries'
import { getActiveAgentKey, isAgentKeyConfigured, maskAgentKey } from '@/lib/agent-keys'
import { buildAgentEnvBlock, buildClaudeMdBlock } from '@/lib/agent-setup'
import { loadProjectActivity } from '@/lib/project-activity-queries'
import { buildTerminalCommand } from '@/lib/claude-code-handoff'
import { buildClaudeCodePrompt, requestRiskSignals, type ClientRequestRow } from '@/lib/client-requests'
import { describeSignals } from '@/lib/ai/untrusted'
import { LEAD_ORIGINS, projectPath, toLeadOrigin } from '@/lib/lead-origins'
import { buildJourney, journeySqlText, type JourneyFacts } from '@/lib/admin/journey'
import type { HandoverState } from '@/lib/admin/handover'
import { loadProjectOverview } from '@/lib/admin/project-overview'
import { contactIdFrom, contactOfProjectQuery } from '@/lib/admin/memory/facts'
import { formatDate, getPublicUrl, cn } from '@/lib/utils'
import type {
  Project, ProjectStatus, ClientMessage, ProgressUpdate, ClientFeedback, ConsultationSlot, ProjectNote,
} from '@/lib/types'

// Detail zakázky jako centrum (KP02): jedno místo se záložkami. Záložka je
// v adrese (?zalozka=), takže jde sdílet a vrátit se tlačítkem Zpět; načítají
// se jen data aktivní záložky. Logika ukládání je beze změny (ProjectForm,
// app/actions.ts).
//
// Po sloučení byznysů (AD02, R-088) má každá zakázka všechny záložky —
// i poptávky z alteno.cz mají Fakturaci, dokončení a poznámky ze schůzek.
// `lead_origin` je už jen štítek „odkud přišla".

export const DETAIL_TABS = ['prehled', 'aktivita', 'pozadavky', 'zpravy', 'proces', 'fakturace'] as const
export type DetailTab = (typeof DETAIL_TABS)[number]

const TAB_LABELS: Record<DetailTab, string> = {
  prehled: 'Přehled',
  aktivita: 'Aktivita',
  pozadavky: 'Požadavky',
  zpravy: 'Zprávy',
  proces: 'Proces',
  fakturace: 'Fakturace',
}

export function parseTab(value: string | undefined): DetailTab {
  return DETAIL_TABS.find((t) => t === value) ?? 'prehled'
}


async function appBaseUrl(): Promise<string> {
  return (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function ProjectDetailView({
  projectId,
  tabParam,
}: {
  projectId: string
  tabParam: string | undefined
}) {
  // Adresa, která není UUID (třeba zrušená /dashboard/sablony), spadne sem jako
  // id zakázky. Bez téhle kontroly by dotaz skončil chybou typu a stránka 500.
  if (!UUID.test(projectId)) notFound()
  const tab = parseTab(tabParam)

  // Jedna dávka na celou obrazovku (AD06): zakázka, odznak u Požadavků
  // i data zobrazené záložky. Dřív to bylo 12 dotazů v pěti vlnách za sebou.
  // Záložky Aktivita a Fakturace čtou přes sdílené funkce (faktury a náklady
  // mají svoje mapování v `invoice-actions`/`costs-actions`), takže jim zbývá
  // druhá vlna — přepisuje je AD12/AD13.
  const [projectRows, requestCount, processCount, journeyRows, contactRows, ...tabRows] = await batchTolerant([
    q`SELECT * FROM projects WHERE id = ${projectId} LIMIT 1`,
    q`SELECT count(*)::int AS count FROM client_requests WHERE project_id = ${projectId} AND status = 'new'`,
    // Proces (KP19): co čeká na přijetí. Bez migrace 150 prázdno.
    q`SELECT count(*)::int AS count FROM portal.work_items WHERE project_id = ${projectId} AND status = 'pending' AND proposed_by = 'client'`,
    // Průvodka nečte nic nového, jen se ptá, co už v databázi je (AD11).
    { text: journeySqlText(), params: [projectId] },
    // Kontakt zakázky pro Paměť na Přehledu — ať druhá dávka nemusí čekat na další kolo (G2).
    contactOfProjectQuery(projectId),
    ...tabQueries(tab, projectId),
  ])
  if (!projectRows.length) notFound()
  const project = projectRows[0] as unknown as Project & { lead_origin?: string; offer_proposal_id?: string | null }
  const origin = LEAD_ORIGINS[toLeadOrigin(project.lead_origin)]

  const base = projectPath(projectId)
  const tabs = DETAIL_TABS

  const openRequests = Number((requestCount[0] as { count?: number } | undefined)?.count ?? 0)
  const processWaiting = Number((processCount[0] as { count?: number } | undefined)?.count ?? 0)

  const raw = journeyRows[0] as
    | { schuzka: boolean; faktura: boolean; faktura_zaplacena: boolean; hodnoceni: boolean }
    | undefined
  const facts: JourneyFacts = {
    schuzka: raw?.schuzka ?? false,
    faktura: raw?.faktura ?? false,
    fakturaZaplacena: raw?.faktura_zaplacena ?? false,
    hodnoceni: raw?.hodnoceni ?? false,
  }
  const journey = buildJourney(project, facts)

  return (
    <PageShell width={tab === 'fakturace' ? 'wide' : 'narrow'}>
      <div>
        <Link
          href="/dashboard/zakazky"
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-quiet transition-colors hover:text-ink"
        >
          <ArrowLeft size={14} strokeWidth={1.5} aria-hidden="true" />
          Zpět na zakázky
        </Link>
        <PageHeader
          className="mt-4"
          title={project.client_name}
          subtitle={project.description ?? undefined}
          subtitleFont="sans"
          action={
            <>
              <StatusBadge status={project.status as ProjectStatus} />
              <Badge variant="neutral" title={origin.domain ? `Poptávka z ${origin.domain}` : 'Zadáno ručně'}>
                {origin.label}
              </Badge>
              {project.offer_proposal_id && (
                // Zakázka vznikla z přijaté nabídky (R-188): proklik na to, co klient viděl.
                <Link
                  href={`/dashboard/nabidky/${project.offer_proposal_id}/nahled`}
                  className="inline-flex min-h-11 shrink-0 items-center rounded-chip px-1"
                  title="Otevřít nabídku, ze které zakázka vznikla"
                >
                  <Badge variant="neutral">Z nabídky</Badge>
                </Link>
              )}
              {project.project_url && (
                <a
                  href={project.project_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-chip px-3 text-sm text-navy-700 transition-colors hover:bg-navy-50 hover:text-navy-800"
                >
                  <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                  Živá verze
                </a>
              )}
            </>
          }
        />
        <ContactActions
          className="mt-3"
          phone={project.client_phone}
          email={project.client_email}
          context={{ projectName: project.client_name, portalUrl: getPublicUrl(project.public_token) }}
          emptyHint="Zakázka nemá telefon ani e-mail. Doplňte je v Editaci zakázky a zavoláte odsud jedním klikem."
        />
      </div>

      <Card>
        <ProjectJourney projectId={project.id} steps={journey} status={project.status as ProjectStatus} />
      </Card>

      <nav aria-label="Části zakázky" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex min-w-max gap-1 border-b border-navy-100">
          {tabs.map((t) => (
            <li key={t}>
              <Link
                href={t === 'prehled' ? base : `${base}?zalozka=${t}`}
                aria-current={tab === t ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex min-h-[44px] items-center gap-1.5 border-b-2 px-4 text-sm font-medium transition-colors',
                  tab === t
                    ? 'border-navy-700 text-navy-700'
                    : 'border-transparent text-quiet hover:text-ink',
                )}
              >
                {TAB_LABELS[t]}
                {((t === 'pozadavky' && openRequests > 0) || (t === 'proces' && processWaiting > 0)) && (
                  <span className="rounded-full bg-signal px-1.5 text-[11px] font-semibold leading-5 text-signal-ink">
                    {t === 'proces' ? processWaiting : openRequests}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="space-y-4">
        {tab === 'prehled' && <OverviewTab project={project} contactId={contactIdFrom(contactRows)} />}
        {tab === 'aktivita' && <ActivityTab project={project} />}
        {tab === 'pozadavky' && <RequestsTab project={project} rows={tabRows[0] ?? []} />}
        {tab === 'zpravy' && <MessagesTab project={project} rows={tabRows} />}
        {tab === 'proces' && <ProcessTab project={project} />}
        {tab === 'fakturace' && <BillingTab project={project} />}
      </div>
    </PageShell>
  )
}

/**
 * Dotazy zobrazené záložky — jedou v téže dávce jako hlavička. Záložky, které
 * si data berou přes sdílené funkce (Aktivita, Fakturace), tu nic nemají.
 */
function tabQueries(tab: DetailTab, projectId: string): AdminQuery[] {
  if (tab === 'pozadavky') {
    return [
      q`
        SELECT r.*, p.client_name, p.description, p.focus, p.project_url, p.lead_origin
        FROM client_requests r JOIN projects p ON p.id = r.project_id
        WHERE r.project_id = ${projectId}
        ORDER BY (r.status = 'new') DESC, r.created_at DESC LIMIT 50
      `,
    ]
  }
  if (tab === 'zpravy') {
    return [
      q`SELECT id, project_id, content, created_at FROM client_messages
         WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 100`,
      q`SELECT id, project_id, progress_from, progress_to, description, created_at FROM progress_updates
         WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 100`,
      q`SELECT id, project_id, nps, content, created_at FROM client_feedback
         WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 100`,
      q`SELECT id, project_id, scheduled_at, channel, channel_other_text, client_wish, meeting_link, client_email, created_at
         FROM consultation_slots WHERE project_id = ${projectId} ORDER BY scheduled_at DESC LIMIT 100`,
      q`SELECT id, project_id, author, content, progress_snapshot, created_at FROM project_notes
         WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 200`,
      // Vlákno z klientského prostoru. Žádný řádek = zakázka tam propojená
      // není a panel se neukáže; propojená bez zpráv vrátí řádek s prázdným
      // `id`. Schéma `portal` nemusí existovat — proto `batchTolerant`.
      q`SELECT m.id, m.author, m.author_name, m.body, m.created_at
         FROM portal.projects p LEFT JOIN portal.messages m ON m.project_id = p.id
         WHERE p.id = ${projectId} ORDER BY m.created_at ASC LIMIT 200`,
    ]
  }
  return []
}

/**
 * Věta o dotazníku pod uzavřenou zakázkou (AD16). Bez migrace 112 jsou
 * razítka `undefined` — pak se řekne jen to, co platí i bez ní.
 */
function surveyState(project: Project): string {
  if (project.project_type === 'personal') return 'Vlastní projekt — dotazník se neposlílá.'
  if (!project.client_email) return 'Zakázka nemá e-mail, dotazník neměl kam odejít.'
  if (project.survey_requested_at) {
    const základ = `Dotazník odešel ${formatDate(project.survey_requested_at)}.`
    return project.survey_reminded_at
      ? `${základ} Připomínka ${formatDate(project.survey_reminded_at)} — další už neodejde.`
      : `${základ} Když klient neodpoví, za týden odejde jedna připomínka.`
  }
  return 'Dotazník klientovi za chvíli odejde.'
}

async function OverviewTab({ project, contactId }: { project: Project; contactId: string | null }) {
  const publicUrl = getPublicUrl(project.public_token)
  // Jedna dávka na celou záložku (Z4, G2): prostor (KP11), etapy (KP12),
  // poptávky z webu (KP17), obrázky (KP23), dokumenty (KP24), paměť (AD15)
  // a předávací dokument (AD16).
  const { portalAccess, phases, services, webLeads, media, documents, mediaPins, handover, memory } =
    await loadProjectOverview(project, contactId)

  return (
    <>
      {phases && services && (
        <Card id="etapy">
          <ProjectPhasesCard
            projectId={project.id}
            phases={phases}
            services={services}
            inPortal={Boolean(portalAccess?.client)}
          />
        </Card>
      )}

      <Card id="editace-zakazky">
        <CardHead title="Editace zakázky" />
        <ProjectForm project={project} hasPhases={Boolean(phases && phases.length > 0)} />
      </Card>

      {/* Paměť zakázky (AD15): čísla z historie klienta a věty, které si k ní někdo zapsal. */}
      <MemoryCard scope="project" refId={project.id} className={CARD_CLASS} data={memory} />

      {/* Předávací dokument (AD16). */}
      <HandoverBlock project={project} state={handover} />

      <Card>
        <CardHead
          title="Sdílet s klientem"
          hint="Pošlete klientovi odkaz. Bez registrace uvidí aktuální stav zakázky."
        />
        <div className="flex flex-col items-start gap-6 sm:flex-row">
          <QRCodeDisplay url={publicUrl} />
          {/*
            `w-full` kvůli telefonu: `items-start` dává v sloupcovém směru
            šířku podle obsahu, takže věta o odkazu roztáhla stránku o 110 px
            přes okno. Ve `sm:` řádku šířku dál určuje `flex-1`.
          */}
          <div className="w-full min-w-0 flex-1">
            <div className="mb-3 flex items-center gap-2 rounded-chip border border-navy-100 bg-navy-50 px-3 py-2">
              <span className="flex-1 truncate font-mono text-xs text-navy-600">{publicUrl}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareButton token={project.public_token} />
              <PortalLinkRotate projectId={project.id} />
            </div>
            <p className="mt-2 text-xs text-quiet">
              Odkaz platí, dokud ho nevyměníte. Když se dostane k někomu cizímu, vygenerujte nový.
            </p>
          </div>
        </div>
      </Card>

      {portalAccess && (
        <PortalAccessCard
          projectId={project.id}
          access={portalAccess}
          defaults={{ company: project.company?.trim() || project.client_name, email: project.client_email ?? '' }}
        />
      )}

      {media && (
        <Card id="obrazky">
          <CardHead title="Obrázky" hint="Živá verze webu a galerie návrhů. Klient je vidí ve svém prostoru." />
          <MediaPanel projectId={project.id} state={media} pins={mediaPins} />
        </Card>
      )}

      {documents && (
        <Card id="dokumenty">
          <CardHead title="Dokumenty a podklady" hint="Smlouvy a dokumenty pro klienta. Podklady sem nahrává klient ze svého prostoru." />
          <DocumentsPanel projectId={project.id} state={documents} />
        </Card>
      )}

      {webLeads && <WebLeadsBlock projectId={project.id} data={webLeads} />}

      <Suspense fallback={null}>
        <ContractsCard projectId={project.id} />
      </Suspense>

      <Suspense fallback={null}>
        <SitesCard projectId={project.id} />
      </Suspense>

      {/* Kdo z týmu zakázku dělá (R-214, D-T8). */}
      <Suspense fallback={null}>
        <ProjectTeamCard projectId={project.id} projectName={project.company?.trim() || project.client_name} />
      </Suspense>

      <Card>
        <CardHead title={project.closed_at ? 'Uzavřená zakázka' : 'Uzavřít zakázku'} />
        {project.closed_at ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-quiet">
                Uzavřeno <span className="font-num">{formatDate(project.closed_at)}</span>. Zakázka se počítá do přehledu
                výkonnosti na Profilu.
              </p>
              <ReopenProjectButton projectId={project.id} status={project.status as ProjectStatus} />
            </div>
            {/* Co se stalo s dotazníkem (AD16) — ať je poznat, jestli už odešel. */}
            <p className="text-xs text-quiet">{surveyState(project)}</p>
          </div>
        ) : (
          <>
            <p className="mb-4 text-xs text-quiet">
              Hotová zakázka se započítá do přehledu výkonnosti a klientovi za chvíli odejde poděkování
              s dotazníkem. Uzavření i e-mail jde vzít zpět.
            </p>
            <CloseProjectButton
              projectId={project.id}
              projectName={project.client_name}
              hasEstimatedCosts={project.estimated_costs != null && Number(project.estimated_costs) > 0}
            />
          </>
        )}
      </Card>

      <Card>
        <CardHead title="Nebezpečná zóna" hint="Smazání je nevratné. Zakázku s fakturou nebo platbou smazat nejde, tu uzavřete." />
        <DeleteButton projectId={project.id} />
      </Card>
    </>
  )
}

/** Poptávky z webu klienta (KP17, R-129): čísla po měsících a klíč webu. */
async function WebLeadsBlock({ projectId, data }: { projectId: string; data: NonNullable<Awaited<ReturnType<typeof loadProjectWebLeads>>> }) {
  const baseUrl = await appBaseUrl()
  const connected = Boolean(data.key) || data.stats.total > 0
  return (
    <Card id="poptavky-z-webu">
      <CardHead
        title="Poptávky z webu"
        hint="Kolik lidí napsalo nebo objednalo přes web klienta. Totéž vidí klient ve svém prostoru."
      />
      {connected && (
        <div className="mb-5">
          <WebLeadsChart stats={data.stats} emptyText="Z webu zatím nepřišla žádná poptávka." />
        </div>
      )}
      <WebKeyPanel
        projectId={projectId}
        active={data.key}
        lastTestAt={data.lastTestAt}
        lastEventAt={data.lastEventAt}
        envBlock={buildWebEnvBlock(baseUrl)}
        snippet={buildWebSnippet()}
        testCommand={buildWebTestCommand(baseUrl)}
        configured={isAgentKeyConfigured()}
      />
    </Card>
  )
}

/** Karta předávacího dokumentu. Bez migrace 112 se jen nedají uložit změny. */
function HandoverBlock({ project, state }: { project: Project; state: HandoverState | null }) {
  if (!state) return null
  return (
    <Card>
      <HandoverCard
        projectId={project.id}
        initial={state.doc}
        issuedAt={state.issuedAt}
        available={state.available}
        saved={state.saved}
      />
    </Card>
  )
}

async function ActivityTab({ project }: { project: Project }) {
  const [items, key] = await Promise.all([loadProjectActivity(project.id), getActiveAgentKey(project.id)])
  const baseUrl = await appBaseUrl()
  return (
    <>
      <Card>
        <CardHead
          title="Aktivita"
          hint="Zprávy o tom, co se na zakázce udělalo. Klient vidí jen ty, které schválíte."
        />
        <ProjectActivityPanel projectId={project.id} items={items} />
      </Card>

      <Card>
        <CardHead
          title="Napojení Claude Code"
          hint="Po dokončené práci pošle Claude Code hlášení jako koncept. Postup je v docs/klientsky-prostor/NAPOJENI-CLAUDE-CODE.md."
        />
        <AgentKeyPanel
          projectId={project.id}
          active={key ? { prefixMask: maskAgentKey(key.prefix), createdAt: key.createdAt, lastUsedAt: key.lastUsedAt } : null}
          envBlock={buildAgentEnvBlock({ projectId: project.id, baseUrl })}
          claudeMdBlock={buildClaudeMdBlock()}
          configured={isAgentKeyConfigured()}
        />
      </Card>
    </>
  )
}

/**
 * Proces (KP19, R-162): co klient chtěl, co se dělá a co je domluvené.
 * Jen u zakázky propojené s klientským prostorem.
 */
async function ProcessTab({ project }: { project: Project }) {
  const [process, time, pinRows, mediaState] = await Promise.all([
    loadAdminProjectProcess(project.id),
    loadProjectTime(project.id),
    // Komentáře klienta do obrázků (KP24): výřez se špendlíkem u položky.
    loadProjectPins(project.id),
    loadAdminMedia(project.id),
  ])
  const pins = pinPreviews(pinRows, mediaState?.items ?? [], (mediaId) => adminMediaUrl(project.id, mediaId))
  for (const p of Object.values(pins)) p.href = p.src
  if (!process.linked) {
    return (
      <>
        <Card>
          <CardHead title="Proces" hint="Proces běží v klientském prostoru." />
          <p className="text-sm text-quiet">
            Zakázka zatím není propojená s klientským prostorem. Propojíte ji v Přehledu (Pozvat do prostoru) a pak sem půjde přidávat, co se má udělat.
          </p>
        </Card>
        <TeamWorkCard projectId={project.id} />
      </>
    )
  }
  const agreements = process.items.filter(isAgreement).length
  // Záznam práce (KP20): délky jen tady v adminu, klient vidí u položky větu a den.
  const finished = time.entries.filter((e) => !(e.source === 'timer' && e.endedAt === null))
  const minutes = sumMinutes(finished)
  const rate = effectiveRate(time.price, minutes)
  const workable = process.items.filter((i) => i.status === 'accepted' || i.status === 'in_progress' || i.status === 'review')
  const extras = time.available
    ? Object.fromEntries(
        process.items.map((i) => [
          i.id,
          <ItemTime
            key={i.id}
            itemId={i.id}
            canStart={i.status === 'accepted' || i.status === 'in_progress' || i.status === 'review'}
            entries={time.entries.filter((e) => e.workItemId === i.id)}
            running={time.running}
          />,
        ]),
      )
    : undefined
  return (
    <>
      {time.running && <RunningTimerBar timer={time.running} />}
      <Card>
        <CardHead
          title="Přidat do Procesu"
          hint="Třeba z hovoru. Klient položku uvidí a potvrdí „Ano, chci“. Ze zpráv klienta přidáte víc najednou ve Zprávách."
        />
        <AddWorkItemForm projectId={project.id} />
      </Card>
      <ProjectSummaries projectId={project.id} />
      <TeamWorkCard projectId={project.id} />
      <Card>
        <CardHead
          title="Proces"
          hint="Hotovo potvrzuje klient tlačítkem Sedí. Dohoda je položka potvrzená oběma stranami. Stopky spustíte tlačítkem Začít u položky."
        />
        {agreements > 0 && (
          <a
            href={`/api/projects/${project.id}/dohody`}
            target="_blank"
            rel="noopener"
            className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-navy-700 hover:underline"
          >
            PDF „Co jsme si domluvili“ ({agreements})
          </a>
        )}
        <WorkItems
          viewer="admin"
          items={process.items}
          chatHref="/dashboard/zpravy"
          onSetStatus={setWorkItemStatus}
          itemExtras={extras}
          pins={pins}
          empty="Zatím tu nic není. Klient přidá položku u své zprávy tlačítkem „Chci tohle udělat“, vy ji založíte výš nebo ve Zprávách."
        />
      </Card>
      {time.available && (
        <Card>
          <CardHead
            title="Čas na zakázce"
            hint="Jen pro vás. Klient délky nevidí, u položky jen vaši větu a den."
          />
          <dl className="mb-5 grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-quiet">Odpracováno</dt>
              <dd className="mt-1 font-num text-xl font-semibold text-ink">{formatHours(minutes)}</dd>
            </div>
            <div>
              <dt className="text-xs text-quiet">Záznamů</dt>
              <dd className="mt-1 font-num text-xl font-semibold text-ink">{finished.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-quiet">Vychází na hodinu</dt>
              <dd className="mt-1 font-num text-xl font-semibold text-ink">{rate === null ? '—' : formatRate(rate)}</dd>
              {rate === null && <p className="mt-0.5 text-xs text-quiet">{time.price ? 'Po prvních 15 minutách práce.' : 'Zakázka nemá cenu.'}</p>}
            </div>
          </dl>
          {finished.some((e) => e.workItemId === null) && (
            <details className="mb-5">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-navy-700">
                Práce bez položky ({finished.filter((e) => e.workItemId === null).length})
              </summary>
              <EntryList entries={finished.filter((e) => e.workItemId === null)} />
            </details>
          )}
          <h3 className="mb-2 text-sm font-semibold text-ink">Zapsat práci ručně</h3>
          <AddTimeEntryForm projectId={project.id} items={workable.map((i) => ({ id: i.id, body: i.body }))} />
        </Card>
      )}
    </>
  )
}

type JoinedRequest = ClientRequestRow & { client_name: string; description: string | null; focus: string | null; project_url: string | null; lead_origin: string | null }

function RequestsTab({ project, rows: raw }: { project: Project; rows: AdminRow[] }) {
  const rows = raw as unknown as JoinedRequest[]

  const cards: ClientRequestCardData[] = rows.map((r) => {
    const prompt = buildClaudeCodePrompt(r, {
      clientName: r.client_name,
      description: r.description,
      focus: r.focus,
      projectUrl: r.project_url,
    })
    return {
      id: r.id,
      clientName: r.client_name,
      projectHref: projectPath(project.id),
      originLabel: LEAD_ORIGINS[toLeadOrigin(r.lead_origin)].label,
      source: r.source,
      status: r.status,
      aiStatus: r.ai_status,
      kind: r.ai_kind,
      summary: r.ai_summary,
      unclear: r.ai_unclear,
      rawText: r.raw_text,
      createdAt: new Date(r.created_at).toISOString(),
      prompt,
      terminalCommand: buildTerminalCommand(prompt),
      risk: describeSignals(requestRiskSignals(r)) || null,
      phone: project.client_phone,
      email: project.client_email,
      portalUrl: getPublicUrl(project.public_token),
    }
  })

  if (cards.length === 0) {
    return (
      <Card>
        <CardHead title="Požadavky klienta" />
        <p className="text-sm text-quiet">
          Klient zatím nic nenapsal. Požadavky přijdou z jeho odkazu na přehled zakázky.
        </p>
      </Card>
    )
  }
  return (
    <div className="space-y-3">
      {cards.map((c) => (
        <ClientRequestCard key={c.id} request={c} />
      ))}
    </div>
  )
}

function MessagesTab({ project, rows }: { project: Project; rows: AdminRow[][] }) {
  const [msgRows = [], progressRows = [], feedbackRows = [], slotRows = [], noteRows = [], portalRows = []] = rows
  const messages = msgRows as unknown as ClientMessage[]
  const progressUpdates = progressRows as unknown as ProgressUpdate[]
  const feedbacks = feedbackRows as unknown as ClientFeedback[]
  const slots = slotRows as unknown as ConsultationSlot[]
  const notes = noteRows as unknown as ProjectNote[]
  const portalThread = portalMessages(portalRows)

  return (
    <>
      {portalThread && (
        <Card>
          <CardHead
            title="Zprávy v klientském prostoru"
            hint="Chat s klientem u zakázky (KP15). Klient dostane e-mail, když chat nemá otevřený."
          />
          <AdminProjectChat projectId={project.id} />
        </Card>
      )}

      <Card>
        <CardHead
          title="Vzkazy pro klienta"
          hint="Klient je uvidí na svém přehledu. Interní poznámky v editaci zakázky klient nevidí."
        />
        <ClientMessagesEditor
          projectId={project.id}
          publicToken={project.public_token}
          messages={messages}
        />
      </Card>

      {progressUpdates.length > 0 && (
        <Card>
          <CardHead
            title="Historie postupu"
            hint="Vidí i klient na svém přehledu."
          />
          <ul className="space-y-3">
            {progressUpdates.map((u, i) => (
              <li key={u.id} className="relative flex gap-3">
                <div className="flex flex-col items-center">
                  <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-navy-600" />
                  {i < progressUpdates.length - 1 && <div className="mt-1 w-px flex-1 bg-navy-100" />}
                </div>
                <div className="flex-1 pb-3">
                  <div className="mb-1 flex items-center gap-2">
                    <span className="rounded-full border border-navy-100 bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-700">
                      {u.progress_from}% → {u.progress_to}%
                    </span>
                    <span className="text-xs text-quiet">{formatDate(u.created_at)}</span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{u.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHead
          title="Zpětná vazba klienta"
          hint="NPS hodnocení a poznámky odeslané klientem přes klientský portál."
        />
        <FeedbackFeed feedbacks={feedbacks} clientName={project.client_name} />
      </Card>

      <Card>
        <CardHead
          title="Konzultace"
          hint="Termíny rezervované klientem. Kliknutím zobrazíte detail a odkaz na hovor."
        />
        <ConsultationCalendar slots={slots} clientName={project.client_name} />
      </Card>

      <Card className="max-w-none">
        <CardHead
          title="Poznámky ze schůzek a hovorů"
          hint="Jen pro vás, klient je nikdy neuvidí. Stav zakázky se sem jen zrcadlí, měníte ho v Editaci zakázky na záložce Přehled."
        />
        <ProjectNotesPanel projectId={project.id} initialNotes={notes} currentProgress={project.progress} />
      </Card>
    </>
  )
}

interface PortalThreadMessage {
  id: string
  author: 'client' | 'admin' | 'team'
  /** Jméno v době odeslání; u člověka z týmu (R-214, TM03) se ukáže místo „Klient". */
  authorName?: string | null
  body: string
  createdAt: string
}

/**
 * Vlákno zpráv z klientského prostoru. Prázdný výsledek = zakázka tam
 * propojená není a panel se neukáže; propojená bez zpráv dá jeden řádek
 * s prázdným `id` (LEFT JOIN), tedy prázdné vlákno.
 */
function portalMessages(rows: AdminRow[]): PortalThreadMessage[] | null {
  if (!rows.length) return null
  return (rows as unknown as { id: string | null; author: 'client' | 'admin' | 'team'; author_name: string | null; body: string; created_at: string }[])
    .filter((m) => m.id !== null)
    .map((m) => ({
      id: m.id as string,
      author: m.author,
      authorName: m.author_name,
      body: m.body,
      createdAt: new Date(m.created_at).toISOString(),
    }))
}

/** Tlačítka v kartě Platby za zakázku — jen druhy, které teď dávají smysl. */
const KIND_BUTTONS: Record<InvoiceKind, string> = {
  deposit: 'Vystavit zálohovou',
  partial: 'Vystavit částečnou',
  final: 'Vystavit finální',
  single: 'Vystavit za celé dílo',
}

/**
 * Platby za zakázku (R-143): kolik je zaplaceno, kolik čeká na platbu
 * a kolik zbývá vyfakturovat, a odkud vystavit další fakturu.
 */
async function BillingPlanCard({ project }: { project: Project }) {
  if (!(Number(project.price) > 0)) return null
  const [billing, kindsReady] = await Promise.all([loadProjectBilling(project.id), isKindsReady()])
  if (!billing) return null
  const overview = billingOverview(billing)
  const availability = kindAvailability(billing)
  // Pořadí podle toho, co obvykle přijde na řadu: nejdřív záloha, pak části a doplatek.
  const order: InvoiceKind[] = ['deposit', 'partial', 'final', 'single']
  const kinds = kindsReady ? order.filter((k) => availability[k] === null) : []
  return (
    <Card>
      <CardHead
        title="Platby za zakázku"
        hint={
          overview.free > 0
            ? 'Faktury se počítají z ceny zakázky. Vystavit jde jen to, co ještě nikdo nevyfakturoval.'
            : 'Celá cena zakázky je vyfakturovaná.'
        }
      />
      <BillingBar overview={overview} />
      {kinds.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {kinds.map((k) => (
            <Button key={k} asChild variant="outline">
              <Link href={`/dashboard/faktury/nova?zakazka=${project.id}&druh=${k}`}>{KIND_BUTTONS[k]}</Link>
            </Button>
          ))}
        </div>
      )}
    </Card>
  )
}

async function BillingTab({ project }: { project: Project }) {
  const [invoices, costs] = await Promise.all([getProjectInvoices(project.id), getProjectCosts(project.id)])
  return (
    <>
      <BillingPlanCard project={project} />
      <Card>
        <InvoiceArchive
          data={invoices}
          todayIso={getPragueTodayISO()}
          defaults={{
            project_id: project.id,
            client_name: project.client_name,
            amount: project.price !== null ? String(project.price) : '',
          }}
          title="Faktury zakázky"
          description="Doklady k téhle zakázce. PDF stačí přetáhnout kamkoliv na tuhle kartu, AI z něj vyplní pole. Zaplacená faktura založí příjem v přiznané linii."
          paidLabel="Zaplacené"
        />
      </Card>

      <Card>
        <CardHead
          title="Náklady zakázky"
          hint="Skutečné náklady se promítají do cash flow ve Financích. Odhad v editaci zakázky je jen orientační."
        />
        <ProjectCosts costs={costs} projectId={project.id} />
      </Card>
    </>
  )
}
