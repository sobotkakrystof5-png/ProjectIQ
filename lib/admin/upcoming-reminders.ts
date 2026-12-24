import 'server-only'
import { sql } from '@/lib/db'
import { sendBrandedEmail } from '@/lib/email'
import { createNotification } from '@/lib/notifications'
import { CHANNEL_LABELS, type ConsultationChannel } from '@/lib/types'
import { adminEmail } from '@/lib/lead-origins'

/**
 * Připomínky konzultací (klientovi i Kryštofovi) a akcí v Hovorech (Kryštofovi)
 * den předem a 2 hodiny předem (R-171, rozhodnutí R4 z auditu, E5).
 *
 * Dřív je posílal jen denní cron v 7:00 UTC s oknem 23–25 h a 1–3 h, takže
 * „den předem" dostal jen termín zítra kolem 8–10 h a „2 h předem" skoro nic.
 * Teď je volá každou minutu spouštěč `/api/cron/meeting-reminders` (pg_cron,
 * R-137) a denní `send-reminders` jen jako pojistku. Okna jsou užší, aby zpráva
 * přišla blízko cíle: den předem 20–24 h, 2 h předem 30 min – 2 h.
 *
 * Řádek se zamkne (`… _sent = true`) v tomtéž dotazu, který ho vybere, takže dva
 * souběžné běhy nepošlou nic dvakrát. **Když e-mail neodejde, příznak se vrátí**
 * a další běh to zkusí znovu (dřív se `false` z `sendBrandedEmail` počítalo
 * jako úspěch); pokusy přirozeně skončí s koncem okna. *
 * **Konzultace, která je schůzkou s hosty** (R-177, SC04), tudy nejde: klient
 * dostane připomínky z `meeting_reminders` (`lib/admin/meeting-reminders.ts`)
 * a Kryštof z kontaktu v Hovorech níž — nic nepřijde dvakrát.
 * **Konzultace člověka z týmu** (D-T14, migrace 206) taky ne: připomíná ji
 * Google z jeho účtu, ZakazIQ nic neposílá (TM08).
 */

const LEAD_ACTION_LABEL: Record<string, string> = {
  call:     'Telefonní hovor',
  meeting:  'Osobní setkání',
  email:    'Email',
  whatsapp: 'WhatsApp',
  online:   'Online schůzka',
  other:    'Jiné',
}

function formatPrague(date: Date): string {
  return new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'Europe/Prague',
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).format(date)
}

type SlotRow = {
  id: string
  client_email: string | null
  client_name: string
  scheduled_at: string
  channel: ConsultationChannel
  meeting_link: string | null
}

type LeadRow = {
  id: string
  company_name: string
  contact_name: string | null
  next_action: string | null
  next_action_type: string | null
  action_at: string
}

async function sendConsultationReminder(slot: SlotRow, type: 'day_before' | '2h_before'): Promise<boolean> {
  const to = adminEmail()
  const when = new Date(slot.scheduled_at)
  const formattedTime = formatPrague(when)
  const channelName = CHANNEL_LABELS[slot.channel]
  const link = slot.meeting_link && slot.meeting_link !== '#' ? slot.meeting_link : null
  const isDayBefore = type === 'day_before'

  // Úspěch = klient e-mail dostal (bez e-mailu klienta stačí Kryštof). Zpráva
  // Kryštofovi je doplněk: kdyby selhala jen ona, klientovi se nic neposílá znovu.
  let clientOk = true
  let adminOk = true

  // Email klientovi
  if (slot.client_email) {
    clientOk = await sendBrandedEmail({
      to: slot.client_email,
      subject: isDayBefore
        ? `Připomínka zítřejší konzultace – ZakazIQ`
        : `Konzultace začíná za 2 hodiny – ZakazIQ`,
      heading: isDayBefore ? 'Zítra máte konzultaci' : 'Za 2 hodiny začínáme',
      intro: isDayBefore
        ? 'Jen krátká připomínka — zítra se uvidíme. Níže najdete všechny potřebné informace.'
        : 'Vaše konzultace začíná za přibližně 2 hodiny. Vše máme připraveno.',
      fields: [
        { label: 'Datum a čas', value: formattedTime },
        { label: 'Způsob spojení', value: channelName },
      ],
      ...(link ? { ctas: [{ label: 'Připojit se ke konzultaci', href: link }] } : {}),
    })
  }

  // Email adminovi
  if (to) {
    adminOk = await sendBrandedEmail({
      to,
      subject: isDayBefore
        ? `Zítra máš hovor s ${slot.client_name} – ZakazIQ`
        : `Za 2 hodiny: hovor s ${slot.client_name} – ZakazIQ`,
      heading: isDayBefore ? `Zítra máš konzultaci` : `Za 2 hodiny začínáš`,
      intro: isDayBefore
        ? `Připomínám ti zítřejší konzultaci s klientem.`
        : `Za přibližně 2 hodiny začíná konzultace.`,
      fields: [
        { label: 'Klient', value: slot.client_name },
        { label: 'Datum a čas', value: formattedTime },
        { label: 'Způsob spojení', value: channelName },
      ],
      ...(link ? { ctas: [{ label: 'Připojit se', href: link }] } : {}),
    })
  }

  return slot.client_email ? clientOk : adminOk
}

// client_leads ("Hovory") je funkce jen ve VIZEON sekci — viz AGENTS.md.
async function sendLeadReminder(lead: LeadRow, type: 'day_before' | '2h_before'): Promise<boolean> {
  const to = adminEmail()
  if (!to) return true // Není komu poslat; opakovat nemá smysl.

  const when = new Date(lead.action_at)
  const formattedTime = formatPrague(when)
  const actionLabel = lead.next_action_type ? (LEAD_ACTION_LABEL[lead.next_action_type] ?? lead.next_action_type) : 'Akce'
  const contactLabel = [lead.contact_name, lead.company_name].filter(Boolean).join(' / ')
  const isDayBefore = type === 'day_before'

  return sendBrandedEmail({
    to,
    subject: isDayBefore
      ? `Připomínka: zítřejší akce s klientem – ${lead.company_name}`
      : `Za 2 hodiny: ${actionLabel} s ${lead.company_name}`,
    heading: isDayBefore
      ? `Zítra máš akci s klientem`
      : `Za 2 hodiny začínáš`,
    intro: isDayBefore
      ? `Připomínám ti naplánovanou akci na zítra. Níže jsou detaily.`
      : `Zbývají přibližně 2 hodiny do naplánované akce.`,
    fields: [
      { label: 'Klient', value: contactLabel },
      { label: 'Typ akce', value: actionLabel },
      { label: 'Čas', value: formattedTime },
      ...(lead.next_action ? [{ label: 'Poznámka', value: lead.next_action }] : []),
    ],
  })
}


export type UpcomingResult = { day_before: number; two_hours: number; lead_day_before: number; lead_two_hours: number; errors: number }

/** Je v databázi tabulka hostů schůzek (migrace 162)? */
async function hasMeetingGuests(): Promise<boolean> {
  const rows = (await sql`SELECT to_regclass('public.meeting_guests') IS NOT NULL AS ok`) as { ok: boolean }[]
  return rows[0]?.ok === true
}

export async function processUpcomingReminders(): Promise<UpcomingResult> {
  const guests = await hasMeetingGuests()
  const [dayBeforeSlots, twoHourSlots, leadDayBefore, leadTwoHour] = (await Promise.all([
    guests
      ? sql`
        UPDATE consultation_slots cs
        SET reminder_day_before_sent = true
        FROM projects p
        WHERE cs.project_id = p.id
          AND cs.reminder_day_before_sent = false
          AND cs.scheduled_at BETWEEN now() + interval '20 hours' AND now() + interval '24 hours'
          AND (to_jsonb(cs) ->> 'team_member_id') IS NULL
          AND NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = cs.calendar_event_id)
        RETURNING cs.id, cs.client_email, p.client_name, cs.scheduled_at, cs.channel, cs.meeting_link
      `
      : sql`
      UPDATE consultation_slots cs
      SET reminder_day_before_sent = true
      FROM projects p
      WHERE cs.project_id = p.id
        AND cs.reminder_day_before_sent = false
        AND cs.scheduled_at BETWEEN now() + interval '20 hours' AND now() + interval '24 hours'
          AND (to_jsonb(cs) ->> 'team_member_id') IS NULL
      RETURNING cs.id, cs.client_email, p.client_name, cs.scheduled_at, cs.channel, cs.meeting_link
    `,
    guests
      ? sql`
        UPDATE consultation_slots cs
        SET reminder_2h_before_sent = true
        FROM projects p
        WHERE cs.project_id = p.id
          AND cs.reminder_2h_before_sent = false
          AND cs.scheduled_at BETWEEN now() + interval '30 minutes' AND now() + interval '2 hours'
          AND (to_jsonb(cs) ->> 'team_member_id') IS NULL
          AND NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = cs.calendar_event_id)
        RETURNING cs.id, cs.client_email, p.client_name, cs.scheduled_at, cs.channel, cs.meeting_link
      `
      : sql`
      UPDATE consultation_slots cs
      SET reminder_2h_before_sent = true
      FROM projects p
      WHERE cs.project_id = p.id
        AND cs.reminder_2h_before_sent = false
        AND cs.scheduled_at BETWEEN now() + interval '30 minutes' AND now() + interval '2 hours'
          AND (to_jsonb(cs) ->> 'team_member_id') IS NULL
      RETURNING cs.id, cs.client_email, p.client_name, cs.scheduled_at, cs.channel, cs.meeting_link
    `,
    sql`
      UPDATE client_leads
      SET reminder_day_before_sent = true
      WHERE reminder_day_before_sent = false
        AND next_action_date IS NOT NULL
        AND next_action_time IS NOT NULL
        AND (next_action_date + next_action_time) AT TIME ZONE 'Europe/Prague'
            BETWEEN now() + interval '20 hours' AND now() + interval '24 hours'
      RETURNING id, company_name, contact_name, next_action, next_action_type,
                (next_action_date + next_action_time) AT TIME ZONE 'Europe/Prague' AS action_at
    `,
    sql`
      UPDATE client_leads
      SET reminder_2h_before_sent = true
      WHERE reminder_2h_before_sent = false
        AND next_action_date IS NOT NULL
        AND next_action_time IS NOT NULL
        AND (next_action_date + next_action_time) AT TIME ZONE 'Europe/Prague'
            BETWEEN now() + interval '30 minutes' AND now() + interval '2 hours'
      RETURNING id, company_name, contact_name, next_action, next_action_type,
                (next_action_date + next_action_time) AT TIME ZONE 'Europe/Prague' AS action_at
    `,
  ])) as [SlotRow[], SlotRow[], LeadRow[], LeadRow[]]

  const result: UpcomingResult = { day_before: 0, two_hours: 0, lead_day_before: 0, lead_two_hours: 0, errors: 0 }

  for (const slot of dayBeforeSlots) {
    if (await sendConsultationReminder(slot, 'day_before')) {
      result.day_before++
      await createNotification({
        type: 'reminder_upcoming',
        title: 'Připomínka: zítřejší konzultace',
        body: `${formatPrague(new Date(slot.scheduled_at))} · ${CHANNEL_LABELS[slot.channel]}`,
      })
    } else {
      result.errors++
      await sql`UPDATE consultation_slots SET reminder_day_before_sent = false WHERE id = ${slot.id}`
    }
  }
  for (const slot of twoHourSlots) {
    if (await sendConsultationReminder(slot, '2h_before')) {
      result.two_hours++
      await createNotification({
        type: 'reminder_upcoming',
        title: 'Za 2 hodiny začíná konzultace',
        body: `${formatPrague(new Date(slot.scheduled_at))} · ${CHANNEL_LABELS[slot.channel]}`,
      })
    } else {
      result.errors++
      await sql`UPDATE consultation_slots SET reminder_2h_before_sent = false WHERE id = ${slot.id}`
    }
  }
  for (const [rows, type] of [[leadDayBefore, 'day_before'], [leadTwoHour, '2h_before']] as const) {
    for (const lead of rows) {
      if (await sendLeadReminder(lead, type)) {
        if (type === 'day_before') result.lead_day_before++
        else result.lead_two_hours++
        await createNotification({
          type: 'reminder_upcoming',
          title: type === 'day_before' ? 'Připomínka: zítřejší akce s klientem' : 'Za 2 hodiny: akce s klientem',
          body: `${lead.contact_name ?? lead.company_name} · ${LEAD_ACTION_LABEL[lead.next_action_type ?? ''] ?? lead.next_action_type ?? 'Akce'} · ${formatPrague(new Date(lead.action_at))}`,
          link: '/dashboard/calls',
        })
      } else {
        result.errors++
        if (type === 'day_before') await sql`UPDATE client_leads SET reminder_day_before_sent = false WHERE id = ${lead.id}`
        else await sql`UPDATE client_leads SET reminder_2h_before_sent = false WHERE id = ${lead.id}`
      }
    }
  }
  return result
}
