import { NextRequest, NextResponse } from 'next/server'
import { sendOpsSummaryEmail } from '@/lib/email'
import { sendDailyOpsSummary } from '@/lib/admin/ops-summary'
import { recordCronRun } from '@/lib/admin/cron-runs'
import { createNotification } from '@/lib/notifications'
import { processUpcomingReminders } from '@/lib/admin/upcoming-reminders'
import {
  generateRecurringCashFlowTransactionsInternal,
  generateRecurringCostTransactionsInternal,
} from '@/lib/recurring-transactions'
import { expireOldSuggestions } from '@/lib/admin/suggestions'
import { proposeMemoryDrafts } from '@/lib/admin/memory/drafts'
import { remindPendingSurveys } from '@/lib/admin/surveys'
import { sendOverdueInvites } from '@/lib/admin/meetings'
import { finishUnfinishedConsultations } from '@/lib/admin/consultations'
import { processDueReminders, warnIfTriggerStopped } from '@/lib/admin/meeting-reminders'
import { prepareRecurringDrafts } from '@/lib/admin/invoice-drafts'
import { prepareMonthlyReports } from '@/lib/admin/sites/reports'
import { flushPhaseEmails } from '@/lib/admin/phase-email'
import { processDueDeferredJobs } from '@/lib/admin/deferred-jobs'
import { purgeDoneDeferred } from '@/lib/admin/deferred'
import { runDailyVoiceLearning } from '@/lib/admin/voice/learner'
import { verifyCronSecret } from '@/lib/api-auth'
import { maintainOfferProposals, runMonthlyOfferReview } from '@/lib/admin/offers/proposals'
import { maintainOfferDemos } from '@/lib/admin/offers/demo'
import { runDailyContracts } from '@/lib/admin/contracts/daily'
import { runDailyTaskReminders } from '@/lib/admin/team/tasks'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Připomínky konzultací a akcí v Hovorech běžně posílá každou minutu
  // spouštěč `/api/cron/meeting-reminders` (R-171, E5). Tady jen pojistka.
  const upcoming = await processUpcomingReminders().catch((err) => {
    console.error('[cron] Pojistka připomínek konzultací a hovorů selhala:', (err as Error).message)
    return { day_before: 0, two_hours: 0, lead_day_before: 0, lead_two_hours: 0, errors: 1 }
  })

  // Opakované transakce — fixní náklady i cash-flow šablony. Oba generátory
  // jsou idempotentní (`ON CONFLICT DO NOTHING`), takže se smí pustit znovu.
  // Cash-flow se sem přidalo v AD08: dřív ho zakládal **render** stránky
  // Finance, takže vznikaly při prohlížení a vůbec ne, když se tam nikdo
  // nepodíval. Chyba jednoho generátoru nesmí zastavit připomínky.
  // Nevyřízené návrhy asistenta po sedmi dnech propadají (AD14): kontext,
  // ze kterého vznikly, už neplatí a kliknutím by vznikl termín na dávno
  // minulé datum. Vlastní cron se kvůli jednomu UPDATE nezakládá (R-006).
  // Jedna připomínka dotazníku po sedmi dnech (AD16). Vlastní cron taky ne —
  // je to jeden dotaz a den je přesně ta přesnost, kterou připomínka chce.
  const [, , , , surveys] = await Promise.all([
    generateRecurringCostTransactionsInternal().catch(() => {}),
    generateRecurringCashFlowTransactionsInternal().catch(() => {}),
    expireOldSuggestions().catch(() => 0),
    // Návrhy paměti ze zpráv o práci (AD15). Nepotvrzené, nejvýš pět zakázek
    // za běh; bez klíče k modelu nebo bez migrace 111 se neudělá nic.
    proposeMemoryDrafts().catch(() => ({ checked: 0, created: 0 })),
    remindPendingSurveys().catch(() => ({ sent: 0, failed: 0 })),
    // E-maily ke schůzkám (R-112), které po 15 s odkladu neodešly, protože
    // funkce spadla. Jen pojistka — běžně odcházejí hned přes `after()`.
    sendOverdueInvites().catch((err) => {
      console.error('[cron] Pojistka e-mailů ke schůzkám selhala:', (err as Error).message)
      return 0
    }),
    // Konzultace z volna (KP14), kterým po rezervaci nedoběhl Meet nebo
    // potvrzení klientovi. Jen pojistka — běžně doběhnou hned přes `after()`.
    finishUnfinishedConsultations().catch((err) => {
      console.error('[cron] Pojistka konzultací selhala:', (err as Error).message)
      return 0
    }),
    // E-maily o hotových etapách (KP16, R-128), které se nevešly do 24 h
    // nebo jim nedoběhl `after()`. Nejvýš jeden e-mail za 24 h na zakázku.
    // Odložené zprávy kvůli „Zpět" (Z6) běžně doručí `after()` nebo minutový
    // spouštěč. Tady pojistka, když spouštěč stojí, a úklid po 30 dnech.
    processDueDeferredJobs({ limit: 20, budgetMs: 20_000 })
      .then(() => purgeDoneDeferred())
      .catch((err) => {
        console.error('[cron] Pojistka odložených zpráv selhala:', (err as Error).message)
        return 0
      }),
    flushPhaseEmails().catch((err) => {
      console.error('[cron] E-maily o etapách selhaly:', (err as Error).message)
      return 0
    }),
    // Připomínky schůzek (R-137) běžně posílá každou minutu externí cron.
    // Tady pojistka: pošle, co čeká, a když spouštěč stojí, upozorní do zvonku.
    processDueReminders()
      .then(() => warnIfTriggerStopped())
      .catch((err) => {
        console.error('[cron] Pojistka připomínek schůzek selhala:', (err as Error).message)
        return false
      }),
    // Pravidelné faktury (R-117): jednou za měsíc koncept ke schválení.
    // Nic neodchází — koncept čeká ve Fakturách, odesílá se až kliknutím.
    prepareRecurringDrafts()
      .then(async (created) => {
        if (created > 0) {
          await createNotification({
            type: 'invoice_draft',
            title: created === 1 ? 'Pravidelná faktura ke schválení' : `Pravidelné faktury ke schválení: ${created}`,
            body: 'Koncept čeká ve Fakturách, odešle se až po vašem schválení.',
            link: '/dashboard/faktury',
          })
        }
        return created
      })
      .catch((err) => {
        console.error('[cron] Pravidelné faktury selhaly:', (err as Error).message)
        return 0
      }),
    // ZakazIQ Voice (R-150, VO08): učení z oprav denně, v pondělí i rozbor AI.
    // Jen navrhuje; bez migrace 138 nic. Chyba nesmí zastavit zbytek cronu.
    runDailyVoiceLearning().catch((err) => {
      console.error('[cron] Učení ZakazIQ Voice selhalo:', err instanceof Error ? err.name : 'unknown')
      return null
    }),
    // Nabídky (R-155): 14 dní bez odpovědi = „neodpověděl", jednou za měsíc vyhodnocení
    // s návrhy úprav cenových pravidel. Nic se nemění samo, návrhy čekají na kliknutí.
    // Ukázka webu, na kterou Growth OS neodpověděl do dvou hodin, je nedoběhlá (R-160).
    maintainOfferProposals()
      .then(() => maintainOfferDemos())
      .then(() => runMonthlyOfferReview())
      .catch((err) => {
        console.error('[cron] Nabídky selhaly:', err instanceof Error ? err.message.slice(0, 120) : 'unknown')
        return null
      }),
    // Správa webů (R-213): koncepty měsíčních zpráv za minulý měsíc, jednou na web.
    // Nic neodchází — koncept čeká v detailu webu, odešle se až kliknutím (D-SW9).
    prepareMonthlyReports()
      .then(async (created) => {
        if (created > 0) {
          await createNotification({
            type: 'site_report',
            title: created === 1 ? 'Zpráva o webu čeká na odeslání' : `Zprávy o webech čekají na odeslání: ${created}`,
            body: 'Koncepty za minulý měsíc jsou ve Správě. Zkontrolujte je a pošlete klientům.',
            link: '/dashboard/sprava',
          })
        }
        return created
      })
      .catch((err) => {
        console.error('[cron] Zprávy o webech selhaly:', err instanceof Error ? err.message.slice(0, 120) : 'unknown')
        return 0
      }),
    // Smlouvy (R-205): stav podle data a připomínky povinností. Chyba nezastaví zbytek.
    runDailyContracts().catch((err) => {
      console.error('[cron] Smlouvy selhaly:', err instanceof Error ? err.name : 'unknown')
      return null
    }),
    // Úkoly týmu (R-214, TM04): den před termínem a po termínu, každé jednou k termínu.
    runDailyTaskReminders().catch((err) => {
      console.error('[cron] Úkoly týmu selhaly:', err instanceof Error ? err.name : 'unknown')
      return null
    }),
    // Denní souhrn provozu Kryštofovi (SP04): nepovedené platby, nezpracované
    // události, nedoručené e-maily, crony, CSP. Chyba souhrnu nezastaví připomínky.
    sendDailyOpsSummary(sendOpsSummaryEmail).catch((err) => {
      console.error('[cron] Souhrn provozu selhal:', err instanceof Error ? err.name : 'unknown')
      return null
    }),
  ])

  const results = { ...upcoming, surveys: surveys.sent, errors: upcoming.errors + surveys.failed }

  await recordCronRun('send-reminders', true)
  return NextResponse.json({ ok: true, ...results })
}
