import { NextRequest, NextResponse } from 'next/server'
import { verifyCronSecret } from '@/lib/api-auth'
import { withCronRun } from '@/lib/admin/cron-runs'
import { purgeClientRetention } from '@/lib/client-retention'
import { purgeMemoryRetention } from '@/lib/admin/memory/store'
import { purgeOutreachRetention } from '@/lib/admin/outreach-reports'
import { purgeOutreachEmails } from '@/lib/admin/outreach-calls'
import { purgeDeletedAttachments } from '@/lib/admin/chat'
import { purgeVoiceText } from '@/lib/admin/voice/retention'
import { purgeMeetingNotes } from '@/lib/admin/meeting-notes-retention'
import { chatStorageConfigured, deleteStoredFiles } from '@/lib/chat/storage'
import { maintainOfferResearch } from '@/lib/admin/offers/research'
import { purgeOfferProposals } from '@/lib/admin/offers/proposals'
import { purgeSummaries } from '@/lib/admin/client-summary/store'
import { purgeColdRetention, purgeContactRetention } from '@/lib/admin/contact-gdpr'
import { purgeContractDrafts } from '@/lib/admin/contracts/gdpr'
import { purgeOldSiteChecks } from '@/lib/admin/sites/monitor'
import { purgeLandingInquiries } from '@/lib/admin/inquiry-retention'
import { purgeMailingRetention } from '@/lib/admin/mailing/store'
import { purgeTransferred } from '@/lib/admin/newsletter/contacts'
import { purgeNewsletterRetention } from '@/lib/admin/newsletter/store'
import { purgeDepartedTeamMembers } from '@/lib/admin/team/retention'
import { purgeCostDocuments } from '@/lib/admin/cost-docs/documents'

// Denní úklid dat klientů po dokončených zakázkách (D-K10, R-076, vercel.json).
//
// Od AD15 sem patří i paměť projektu a návrhy asistenta: je to tatáž otázka
// „co už si nemáme pamatovat". Vlastní cron se kvůli tomu nezakládá — Vercel
// Hobby dovolí jeden běh denně (R-006).

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const result = await withCronRun('client-retention', () => purgeClientRetention())
    // Člověk z týmu tři roky po vypnutí bez jména, e-mailu, telefonu a fotky (R-214, migrace 205).
    // Před úklidem příloh, aby fotka odešla z úložiště v témže běhu.
    const teamDeparted = await purgeDepartedTeamMembers().catch((err: unknown) => {
      console.error('[cron] anonymizace bývalých členů týmu selhala:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    // Chybějící migrace 111 vrátí null; úklid klientských dat tím netrpí.
    const memory = await purgeMemoryRetention().catch(() => null)
    // Přepisy hovorů AI asistenta po 90 dnech, hovory po roce (R-118, migrace 116).
    const outreach = await purgeOutreachRetention().catch(() => null)
    // E-maily od robota po 12 měsících (R-120, migrace 119).
    const outreachEmails = await purgeOutreachEmails().catch(() => null)
    // Soubory příloh chatu, jejichž zprávy zmizely (KP15, migrace 124).
    const attachments = await purgeDeletedAttachments(deleteStoredFiles, chatStorageConfigured()).catch((err: unknown) => {
      console.error('[cron] mazání příloh selhalo:', err instanceof Error ? err.message : 'unknown')
      return null
    })
    // Text diktátů ZakazIQ Voice po nastavené lhůtě (VO08); výchozí bez lhůty = nic.
    const voice = await purgeVoiceText().catch((err: unknown) => {
      console.error('[cron] úklid textu ZakazIQ Voice selhal:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    // Uložené přepisy schůzek 3 roky po konání, skryté po roce (R-144, R-145; funkce zrušená, data zůstala).
    const meetingNotes = await purgeMeetingNotes().catch(() => null)
    // Rozbory firem: převzít doběhlé, ukončit zaseknuté, bez zakázky smazat po 12 měsících (R-147, migrace 136).
    const offerResearch = await maintainOfferResearch().catch(() => null)
    // Nabídky bez zakázky po 12 měsících (D-N5, migrace 142).
    const offerProposals = await purgeOfferProposals().catch(() => null)
    // Shrnutí schůzek pro klienta po 3 letech (KP21, migrace 152).
    const clientSummaries = await purgeSummaries().catch(() => null)
    // Firmy od Growth OS a jejich kontakty bez zakázky po 12 měsících, předávací dokument po 3 letech (Z3, migrace 156).
    const contacts = await purgeContactRetention().catch(() => null)
    // Cold calling: nezájem, vzdané a špatné číslo po 12 měsících, z Nevolat jen telefon; čísla do souhrnu (R-179, migrace 167).
    const cold = await purgeColdRetention().catch((err: unknown) => {
      console.error('[cron] retence cold callingu selhala:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    // Koncepty smluv, na které 3 roky nikdo nesáhl; podepsané smlouvy zůstávají (SM07, migrace 190).
    const contractDrafts = await purgeContractDrafts().catch((err: unknown) => {
      console.error('[cron] úklid konceptů smluv selhal:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    // Kontroly webů ve správě starší 13 měsíců (D-SW12, R-211).
    const siteChecks = await purgeOldSiteChecks().catch((err: unknown) => {
      console.error('[cron] úklid kontrol webů selhal:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    // Dotazy z kontaktního formuláře landing page 3 roky od poslední komunikace (R-065, zásady ochrany údajů).
    const landingInquiries = await purgeLandingInquiries().catch((err: unknown) => {
      console.error('[cron] úklid dotazů z webu selhal:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    // E-mailové vlny (R-216): zprávy starší 3 let.
    const mailing = await purgeMailingRetention().catch((err: unknown) => {
      console.error('[cron] úklid e-mailových vln selhal:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    // Odhlášení z newsletteru 3 roky po odhlášení i s dokladem souhlasu (R-215); otevření a kliknutí
    // po 2 letech, u odhlášených po 30 dnech (R-217, migrace 209).
    const newsletter = await purgeTransferred().then(purgeNewsletterRetention).catch((err: unknown) => {
      console.error('[cron] úklid newsletteru selhal:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    // Doklady k nákladům po 10 letech a zahozené po 30 dnech, i se souborem (R-202, NA02, migrace 179).
    const costDocuments = await purgeCostDocuments().catch((err: unknown) => {
      console.error('[cron] úklid dokladů k nákladům selhal:', err instanceof Error ? err.name : 'unknown')
      return null
    })
    return NextResponse.json({ success: true, ...result, memory, outreach, outreachEmails, attachments, voice, meetingNotes, offerResearch, offerProposals, clientSummaries, contacts, cold, contractDrafts, siteChecks, landingInquiries, teamDeparted, newsletter, mailing, costDocuments })
  } catch (e) {
    console.error('cron.client-retention: úklid selhal', { error: e instanceof Error ? e.message : 'unknown' })
    return NextResponse.json({ success: false, error: 'Retention failed' }, { status: 500 })
  }
}
