import { after, NextRequest, NextResponse } from 'next/server'
import { verifyBearerApiKey, verifyCronSecret } from '@/lib/api-auth'
import { processDueReminders } from '@/lib/admin/meeting-reminders'
import { adoptLegacyConsultations, purgeConsultationSnapshots, sendOverdueInvites } from '@/lib/admin/meetings'
import { remindForgottenTimers } from '@/lib/admin/work-time'
import { remindTeamTimers } from '@/lib/admin/team/work'
import { flushDueSummaries } from '@/lib/admin/client-summary/store'
import { processUpcomingReminders } from '@/lib/admin/upcoming-reminders'
import { processDueDeferredJobs } from '@/lib/admin/deferred-jobs'
import { warnUnconfirmedAttendance } from '@/lib/admin/attendance'
import { sendDuePrepEmails } from '@/lib/admin/meetings/prep-send'
import { sendBriefingEmail } from '@/lib/email'
import { syncRepoNews } from '@/lib/novinky/sync'
import { syncMetaAccounts } from '@/lib/admin/ads/meta-sync'
import { processMailing } from '@/lib/admin/mailing/send'
import { syncNewsletter } from '@/lib/admin/newsletter/sync'
import { warnUnansweredClients } from '@/lib/team/unanswered'
import { appBaseUrl } from '@/lib/utils'

// Připomínky schůzek e-mailem a SMS (R-137). Volá ho **každou minutu úloha
// pg_cron `zakaziq-meeting-reminders` v Supabase** (projekt zakaziq, pg_net),
// protože Vercel Hobby pustí vlastní cron jen jednou denně (R-006). Vlastní
// klíč `MEETING_REMINDERS_SECRET` (v Supabase Vault jako
// `zakaziq_meeting_reminders_secret`): kdyby unikl, umí jen poslat připomínky,
// kterým už nadešel čas — nic, co hlídá `CRON_SECRET` (úklid dat, výmazy,
// faktury). `CRON_SECRET` projde taky, ať jde endpoint zavolat i z denního
// cronu Vercelu.

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function authorized(req: NextRequest): boolean {
  return verifyBearerApiKey(req, 'MEETING_REMINDERS_SECRET') || verifyCronSecret(req)
}

async function run(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  try {
    // Nejvýš 10 zpráv na běh, zabírané po jedné a jen do 40 s (každé odeslání
    // může čekat až 10 s, běh smí trvat 60 s). Zbytek pošle další běh za minutu.
    // Souběžně odložené zprávy kvůli „Zpět" (Z6), kterým nedoběhl `after()`:
    // dotazník, zpráva o zakázce, etapa, pozvánka do prostoru, upozornění.
    // Vlastní rozpočet 30 s, ať se vejdou vedle připomínek do 60 s.
    const [reminders, deferred] = await Promise.all([
      processDueReminders({ limit: 10 }),
      processDueDeferredJobs({ limit: 10, budgetMs: 30_000 }).catch((err) => {
        console.error('[cron] meeting-reminders: odložené zprávy selhaly', (err as Error).message)
        return null
      }),
    ])
    // Pozvánky, které po 15 s odkladu neodešly (spadlá funkce): každou minutu
    // místo jednou denně.
    const invites = await sendOverdueInvites().catch((err) => {
      console.error('[cron] meeting-reminders: pojistka pozvánek selhala', (err as Error).message)
      return 0
    })
    // Zapomenuté stopky v Procesu (KP20): po 4 h se zvonek jednou zeptá.
    const timers = await remindForgottenTimers().catch((err) => {
      console.error('[cron] meeting-reminders: hlídání stopek selhalo', (err as Error).message)
      return 0
    })
    // Totéž pro stopky lidí z týmu (R-214, TM05): zvonek v /tym.
    await remindTeamTimers().catch((err) => {
      console.error('[cron] meeting-reminders: hlídání stopek týmu selhalo', (err as Error).message)
      return 0
    })
    // Shrnutí schůzky pro klienta (KP21), které mělo odejít, ale `after()` nedoběhlo.
    const summaries = await flushDueSummaries().catch((err) => {
      console.error('[cron] meeting-reminders: odeslání shrnutí selhalo', (err as Error).message)
      return 0
    })
    // Konzultace rezervované před SC04 se jednou převezmou jako schůzky
    // (host, připomínky z meeting_reminders) — dřív, než je vezme starý systém níž.
    const adopted = await adoptLegacyConsultations().catch((err) => {
      console.error('[cron] meeting-reminders: převzetí konzultací selhalo', (err as Error).message)
      return 0
    })
    // Snímek zrušené konzultace pro „Zpět" smí ležet nejvýš hodinu (DECISIONS #079).
    await purgeConsultationSnapshots().catch((err) => {
      console.error('[cron] meeting-reminders: úklid snímků konzultací selhal', (err as Error).message)
    })
    // Připomínky konzultací a akcí v Hovorech den a 2 h předem (R-171, E5).
    const upcoming = await processUpcomingReminders().catch((err) => {
      console.error('[cron] meeting-reminders: připomínky konzultací selhaly', (err as Error).message)
      return null
    })
    // Klient 3 h před schůzkou nepotvrdil účast (Z7): jeden zvonek „zavolejte mu".
    const unconfirmed = await warnUnconfirmedAttendance().catch((err) => {
      console.error('[cron] meeting-reminders: hlídání účasti selhalo', (err as Error).message)
      return 0
    })
    // Podklady ke schůzce adminovi hodinu předem (R-191, RP02).
    const prep = await sendDuePrepEmails(sendBriefingEmail).catch((err) => {
      console.error('[cron] meeting-reminders: podklady ke schůzce selhaly', (err as Error).message)
      return null
    })
    // Klientovi u zakázky s člověkem z týmu nikdo neodpověděl 24 h (R-214, TM03):
    // Kryštofovi jeden zvonek ke každé zprávě klienta bez odpovědi.
    const unanswered = await warnUnansweredClients().catch((err) => {
      console.error('[cron] meeting-reminders: hlídání odpovědí týmu selhalo', (err as Error).message)
      return 0
    })
    // Novinky ke změnám z Claude Code (novinky/*.md, R-195): po nasazení se
    // do minuty zapíšou a zveřejní. Na běžící instanci jen jednou.
    const news = await syncRepoNews()
      .then((r) => r.inserted.length)
      .catch((err) => {
        console.error('[cron] meeting-reminders: novinky z repozitáře selhaly', (err as Error).message)
        return null
      })
    // E-mailové vlny (R-216): naplánovaná vlna a pár e-mailů za běh, až po odpovědi.
    after(() =>
      processMailing().catch((err) => console.error('[cron] meeting-reminders: e-mailové vlny selhaly', (err as Error).message)),
    )
    // Reklamy z Mety (R-206, RK05): nejvýš jednou za hodinu (zábor v cron_runs),
    // až po odpovědi, ať připomínky nečekají na Metu. Rozpočet 35 s se vejde
    // do limitu funkce i po pomalém běhu výš; nedokončený účet vezme další hodina.
    after(() =>
      syncMetaAccounts({ budgetMs: 35_000 })
        .then((r) => {
          if (r.ran) console.info('[cron] meeting-reminders: reklamy', { accounts: r.accounts, failed: r.failed, costs: r.costs })
        })
        .catch((err) => console.error('[cron] meeting-reminders: synchronizace reklam selhala', (err as Error).message)),
    )
    // Newsletter a Ecomail (R-217): nejvýš jednou za hodinu, po oznámení z Ecomailu dřív.
    after(() =>
      syncNewsletter({ budgetMs: 35_000 })
        .then((r) => {
          if (r.ran && r.ok) console.info('[cron] meeting-reminders: newsletter', { sends: r.sends, ...r.pushed })
        })
        .catch((err) => console.error('[cron] meeting-reminders: synchronizace newsletteru selhala', (err as Error).name)),
    )
    // Stránky běží v jiné funkci než crony a bez provozu usínají: první kliknutí
    // pak čekalo 1,7 s místo 0,2 s. Tenhle běh ji drží vzhůru (R-224).
    after(() => fetch(`${appBaseUrl()}/login`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) }).then((r) => r.body?.cancel(), () => undefined))
    return NextResponse.json({ success: true, ...reminders, invites, timers, summaries, deferred, adopted, upcoming, unconfirmed, prep, unanswered, news })
  } catch (e) {
    console.error('cron.meeting-reminders: odeslání selhalo', { error: e instanceof Error ? e.message : 'unknown' })
    return NextResponse.json({ success: false, error: 'Reminders failed' }, { status: 500 })
  }
}

export const GET = run
export const POST = run
