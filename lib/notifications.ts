import { sql } from '@/lib/db'

export type NotificationType =
  | 'consultation_booked'
  | 'feedback_submitted'
  | 'survey_submitted'
  /** Poptávka z webu (AD02) — jeden typ pro všechny zdroje. */
  | 'web_lead'
  /**
   * Historické typy před sloučením inboxů (AD02, R-088). Nové oznámení se
   * s nimi už nezakládá, ale staré řádky v databázi je nesou, takže musí
   * zůstat v unii i v TYPE_META v components/NotificationList.tsx.
   */
  | 'vizeon_booking'
  | 'alteno_booking'
  | 'project_status_changed'
  | 'reminder_upcoming'
  | 'agent_lead_received'
  | 'invoice_received'
  | 'client_request_received'
  | 'activity_draft'
  /** Firma od AI asistenta z Growth OS čeká na zavolání (R-112). */
  | 'outreach_lead'
  /** Koncept faktury čeká na schválení (R-117). */
  | 'invoice_draft'
  /** Pozvánka do klientského prostoru neodešla e-mailem (KP11, R-121). */
  | 'portal_invite_failed'
  /** Pozvánka do týmu neodešla e-mailem (R-214, TM01). */
  | 'team_invite_failed'
  /** Klient dal v dotazníku 0–6 — ozvat se mu, dokud se dá něco zachránit (R-119). */
  | 'survey_detractor'
  /** Klient v prostoru označil úkol etapy jako hotový (KP12, R-121). */
  | 'client_task_done'
  /** Klient přesunul nebo zrušil konzultaci (KP14, R-126). */
  | 'consultation_changed'
  /** Ke konzultaci se nevytvořil odkaz na Google Meet (KP14, R-126). */
  | 'consultation_meet_failed'
  /** Nová zpráva od klienta v chatu u zakázky (KP15, R-122). */
  | 'client_message'
  /** Klientovi u zakázky s člověkem z týmu nikdo neodpověděl 24 h (R-214, TM03). */
  | 'team_unanswered'
  /** Člověk z týmu odevzdal úkol ke kontrole (R-214, TM04). */
  | 'team_task_submitted'
  /** Úkol týmu je po termínu (R-214, TM04). */
  | 'team_task_overdue'
  /** Člověk z týmu poslal hotovou položku Procesu ke schválení (R-214, TM05). */
  | 'team_work_review'
  /** Klient v Procesu navrhl položku, nebo vrátil hotovou práci k úpravě (KP19, R-162). */
  | 'work_item'
  /** Stopky u položky Procesu běží déle než 4 h (KP20, R-162). */
  | 'work_timer'
  /** Odložená zpráva (Z6) neodešla ani po třech pokusech. */
  | 'deferred_failed'
  /** Klient nahrál podklady k zakázce (KP24, R-162). */
  | 'client_upload'
  /** Připomínka schůzky klientovi neodešla, nebo neběží spouštěč (R-137). */
  | 'meeting_reminder_failed'
  /** ZakazIQ Voice: denní strop nákladů je vyčerpaný, diktáty jdou bez čištění (VO07, R-150). */
  | 'voice_cost_cap'
  /** Pozvánka na schůzku se klientovi vrátila nebo nedorazila (R-146). */
  | 'meeting_invite_undelivered'
  /** Faktura se klientovi vrátila nebo nedorazila (R-146, migrace 170). */
  | 'invoice_undelivered'
  // Připomínka splatnosti faktury (R-194): odešla / nepodařila se.
  | 'invoice_reminder_sent'
  | 'invoice_reminder_failed'
  /** Ukázka webu poslaná znovu z AI asistenta se vrátila nebo nedorazila (migrace 178). */
  | 'demo_undelivered'
  /** Rozbor firmy pro navrhovač nabídek doběhl v Claude Code (R-149). */
  | 'offer_research_done'
  /** Rozbor firmy se vzdal nebo nedoběhl (R-158). */
  | 'offer_research_failed'
  /** Rozbor firmy se sám nespustil: není podle čeho hledat, nebo je vyčerpaný denní strop (R-158). */
  | 'offer_research_skipped'
  /** Klient poprvé otevřel stránku nabídky (N2, R-155). */
  | 'offer_opened'
  /** Klient na stránce nabídky vybral variantu (N2, R-155). */
  | 'offer_chosen'
  /** Z přijaté nabídky vznikla zakázka a koncept zálohy (R-188). */
  | 'offer_accepted_project'
  /** Měsíční vyhodnocení nabídek a návrhy úprav cenových pravidel (N3, R-155). */
  | 'offer_review'
  /** Ukázka webu k nabídce je hotová, nebo se nepostavila (R-160). */
  | 'offer_demo'
  /** Klient chce jiný termín schůzky, nebo 3 h před začátkem nepotvrdil účast (Z7, R-174). */
  | 'meeting_attendance'
  /** Lead z formuláře Mety (Reklamy, RK06). */
  | 'ads_lead'
  /** Potvrzený odběratel newsletteru z vizeon.cz (R-215). */
  | 'newsletter_subscriber'
  /** E-mailová vlna odešla, nebo se sama pozastavila (R-216). */
  | 'mailing'
  | 'contract_obligation_due'
  // Správa webů (R-211): výpadek, obnovení, konec SSL nebo domény.
  | 'site_down'
  | 'site_up'
  | 'site_expiry'
  | 'site_report'

export async function createNotification(params: {
  type: NotificationType
  title: string
  body?: string
  link?: string
}): Promise<void> {
  try {
    await sql`
      INSERT INTO notifications (type, title, body, link)
      VALUES (${params.type}, ${params.title}, ${params.body ?? null}, ${params.link ?? null})
    `
  } catch (err) {
    console.error('[notifications] Chyba při vytváření oznámení:', err)
  }
}
