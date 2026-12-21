import { isIP } from 'node:net'
import { NextRequest, NextResponse, after } from 'next/server'
import { sql } from '@/lib/db'
import { adminDb } from '@/lib/admin/db'
import type { TableParams } from '@/lib/admin-table'
import { verifyApiKey, getClientIp } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { readJsonLimited } from '@/lib/security/request-body'
import { bookingSchemaFor, type BookingPayload } from '@/types/booking'
import { webLeadSchemaFor, type WebLeadPayload } from '@/types/web-lead'
import { pragueWallClockToISO, formatPragueDateTime, addIsoDays } from '@/lib/prague-time'
import { groupStartsByDay, hourStartsFromFreeSlots, type FreeSlotRow, type HourStart } from '@/lib/booking-hours'
import { convertToMeeting, guestsAvailable } from '@/lib/admin/meetings'
import { googleConfigured } from '@/lib/admin/google/oauth'
import { sendBrandedEmail } from '@/lib/email'
import { createNotification } from '@/lib/notifications'
import { researchAfterWebLead, webLeadResearchNote } from '@/lib/admin/offers/auto-research'
import { linkWebLeadContact } from '@/lib/admin/web-lead-handoff'
import { recordWebLeadAttribution } from '@/lib/admin/ads/lead-intake'
import {
  LEAD_ORIGINS, LEAD_ORIGIN_KEYS, LEADS_INBOX_PATH, bookingRateLimitKey, bookingSlotsRateLimitKey, leadRateLimitKey,
  adminEmail, projectPath, toLeadOrigin, type LeadOrigin, type LeadOriginConfig,
} from '@/lib/lead-origins'
import type { WebLead } from '@/components/LeadCard'

// Příjem poptávek z webů klientů (AD02, R-088). Dvě cesty, oba pro všechny
// zdroje stejné:
//   1. objednávka s termínem   → bookingPostHandler(origin)
//   2. kontaktní formulář      → webLeadPostHandler(origin)
// Co se u zdroje liší, je jen v LEAD_ORIGINS. Přidat další web = nový soubor
// routy s jedním řádkem, žádná nová logika.
//
// Poptávka padne do jednoho inboxu (/dashboard/poptavky) jako nepotvrzená
// zakázka — `lead_pending` v databázi (migrace 102). `lead_pending` je
// generovaný sloupec, do INSERTu nikdy nepatří.

const RATE_LIMIT_WINDOW_MINUTES = 1
const RATE_LIMIT_MAX_REQUESTS = 10

// Poptávka z webu je jméno, kontakt a krátký text. Bez stropu by `req.json()`
// přečetl, co klíč pošle (Workspace má totéž v lib/ws/intake/http.ts).
const MAX_BODY_BYTES = 64 * 1024

const VISITOR_IP_HEADER = 'x-visitor-ip'

/**
 * IP pro rate limit. Volá-li server webu (rezervace s ověřeným volnem,
 * kontaktní formulář), spojení má výstupní IP Vercelu a limit by se dělil mezi
 * všechny návštěvníky. S **platným** klíčem se proto počítá IP návštěvníka
 * z `x-visitor-ip` (jen skutečná IPv4/IPv6); bez klíče se hlavička nebere
 * vůbec, ať si ji útočník nemůže střídat. Bez hlavičky IP spojení jako dřív.
 */
function rateLimitIp(req: NextRequest, keyOk: boolean): string {
  if (keyOk) {
    const visitor = req.headers.get(VISITOR_IP_HEADER)?.trim()
    if (visitor && visitor.length <= 45 && isIP(visitor) !== 0) return visitor
  }
  return getClientIp(req)
}

function allowedOrigins(origin: LeadOrigin): string[] {
  const domain = LEAD_ORIGINS[origin].domain
  // localhost patří do vývoje. V produkci by stránka z localhostu směla čtením
  // odpovědi ověřovat uhádnutý klíč — zbytečná plocha, nic to tam nepotřebuje.
  const dev = process.env.NODE_ENV === 'production' ? [] : ['http://localhost:3000']
  return [...(domain ? [`https://${domain}`] : []), ...dev]
}

function corsHeaders(origin: LeadOrigin, requestOrigin: string | null): HeadersInit {
  // `Vary: Origin` vždy, i když se origin nepovolí: bez něj může sdílená cache
  // vrátit Allow-Origin jednoho webu druhému (stejně to má lib/security/embed.ts).
  const base: Record<string, string> = { Vary: 'Origin' }
  if (!requestOrigin || !allowedOrigins(origin).includes(requestOrigin)) return base
  return {
    ...base,
    'Access-Control-Allow-Origin': requestOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-api-key',
  }
}

function errorResponse(
  origin: LeadOrigin,
  requestOrigin: string | null,
  status: number,
  error: string,
  code: string,
): NextResponse {
  return NextResponse.json({ success: false, error, code }, { status, headers: corsHeaders(origin, requestOrigin) })
}

export function bookingOptionsHandler(origin: LeadOrigin) {
  return async function OPTIONS(req: NextRequest): Promise<NextResponse> {
    return new NextResponse(null, { status: 204, headers: corsHeaders(origin, req.headers.get('origin')) })
  }
}

/** Odkaz na Meet u rezervace s ověřeným volnem (Prvotka, VIZEON); `null` = nevytvořil se. */
type BookingMeet = { meetUrl: string | null }

/**
 * Co se po uložené rezervaci děje mimo odpověď webu: kontakt, e-mail adminu,
 * oznámení a rozbor firmy. Klientovi se odsud nic neposílá. `meet` mají jen
 * rezervace s ověřeným volnem; bez něj je výstup stejný jako dřív (bookingPostHandler).
 */
async function afterBookingSaved(
  cfg: LeadOriginConfig,
  data: BookingPayload,
  projectId: string,
  scheduledAtISO: string,
  meet?: BookingMeet,
): Promise<void> {
  const to = adminEmail()
  // Každá poptávka má kontakt (telefon a e-mail) v Kontaktech; nikdy nevyhazuje.
  await linkWebLeadContact(projectId, { name: data.clientName, email: data.clientEmail, phone: data.clientPhone ?? null })
  // Přišla z reklamy (značky z odkazu, RK06)? Až s kontaktem; nikdy nevyhazuje.
  await recordWebLeadAttribution(projectId, data)
  if (to) {
    await sendBrandedEmail({
      to,
      subject: `Nová poptávka z ${cfg.domain} – ZakazIQ`,
      heading: 'Nová poptávka z webu',
      intro: `Přes ${cfg.domain} dorazila nová poptávka a byla automaticky zařazena do přehledu poptávek.`,
      fields: [
        { label: 'Klient', value: data.clientName },
        { label: 'Email', value: data.clientEmail },
        ...(data.clientPhone ? [{ label: 'Telefon', value: data.clientPhone }] : []),
        { label: 'Typ služby', value: data.projectType },
        { label: 'Navržený termín', value: formatPragueDateTime(scheduledAtISO) },
        ...(meet
          ? [{ label: 'Google Meet', value: meet.meetUrl ?? 'Odkaz se nevytvořil, pošlete ho klientovi sami.' }]
          : []),
        ...(data.message ? [{ label: 'Zpráva', value: data.message }] : []),
      ],
    })
  }

  const note = webLeadResearchNote(null, data.clientEmail)
  await createNotification({
    type: 'web_lead',
    title: `Nová poptávka z ${cfg.domain} — ${data.clientName}`,
    body: `${note ? note + ' ' : ''}${data.projectType} · ${formatPragueDateTime(scheduledAtISO)}${data.message ? ' — ' + data.message : ''}`,
    link: LEADS_INBOX_PATH,
  })
  if (meet && !meet.meetUrl) {
    await createNotification({
      type: 'consultation_meet_failed',
      title: `Odkaz na Meet se nevytvořil — ${data.clientName}`,
      body: `Hovor z ${cfg.domain} ${formatPragueDateTime(scheduledAtISO)} platí. Pošlete klientovi odkaz sami.`,
      link: projectPath(projectId),
    })
  }
  // Rozbor firmy pro nabídku se spustí sám (R-158); nikdy nevyhazuje.
  await researchAfterWebLead({ projectId, name: data.clientName, email: data.clientEmail, phone: data.clientPhone ?? null })
}

export function bookingPostHandler(origin: LeadOrigin) {
  const cfg = LEAD_ORIGINS[origin]
  const keyEnv = LEAD_ORIGIN_KEYS[origin].booking
  if (!cfg.source || !keyEnv) {
    throw new Error(`Zdroj ${origin} nemá nastavený booking endpoint (lib/lead-origins.ts)`)
  }
  const schema = bookingSchemaFor(cfg.source)
  const endpoint = bookingRateLimitKey(origin)

  return async function POST(req: NextRequest): Promise<NextResponse> {
    const requestOrigin = req.headers.get('origin')
    const ip = getClientIp(req)

    if (await isApiRateLimited(endpoint, ip, RATE_LIMIT_WINDOW_MINUTES, RATE_LIMIT_MAX_REQUESTS)) {
      return errorResponse(origin, requestOrigin, 429, 'Příliš mnoho požadavků. Zkuste to prosím později.', 'RATE_LIMITED')
    }
    await recordApiRequest(endpoint, ip)

    if (!verifyApiKey(req, keyEnv)) {
      return errorResponse(origin, requestOrigin, 401, 'Neplatný API klíč', 'UNAUTHORIZED')
    }

    const read = await readJsonLimited(req, MAX_BODY_BYTES)
    if (!read.ok) {
      return read.reason === 'too-large'
        ? errorResponse(origin, requestOrigin, 413, 'Tělo požadavku je příliš velké', 'TOO_LARGE')
        : errorResponse(origin, requestOrigin, 400, 'Neplatné JSON tělo požadavku', 'INVALID_BODY')
    }
    const body: unknown = read.value

    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return errorResponse(origin, requestOrigin, 400, parsed.error.issues[0]?.message ?? 'Neplatná data', 'VALIDATION_ERROR')
    }
    const data = parsed.data

    const [year, month, day] = data.date.split('-').map(Number)
    const [hour, minute] = data.time.split(':').map(Number)
    const scheduledAtISO = pragueWallClockToISO(year, month, day, hour, minute)
    const endsAtISO = new Date(new Date(scheduledAtISO).getTime() + 60 * 60 * 1000).toISOString()

    try {
      // Jeden příkaz: zakázka i termín vzniknou spolu, nebo vůbec. Dřív to byly
      // dva INSERTy a při obsazeném termínu (23P01) zůstala v Poptávkách
      // zakázka bez termínu, po dalším pokusu i dvakrát (audit 2026-11-24, #7).
      const rows = await sql`
        WITH new_project AS (
          INSERT INTO projects (client_name, client_email, client_phone, service_type, description, status, source, lead_origin)
          VALUES (${data.clientName}, ${data.clientEmail}, ${data.clientPhone ?? null}, ${data.projectType}, ${data.message ?? null}, 'new', ${cfg.source}, ${origin})
          RETURNING id
        )
        INSERT INTO calendar_events (title, description, starts_at, ends_at, event_type, project_id, lead_origin)
        SELECT ${`Poptávka: ${data.clientName} (${data.projectType})`}, ${data.message ?? null}, ${scheduledAtISO}, ${endsAtISO}, 'manual', new_project.id, ${origin}
        FROM new_project
        RETURNING id::text AS id, project_id::text AS project_id
      `
      const { id: eventId, project_id: projectId } = rows[0] as { id: string; project_id: string }

      // Web klienta na nic z toho nečeká (AD08): odeslání e-mailu trvá stovky
      // milisekund až sekundy a poptávka je přitom už uložená. `after()`
      // pustí e-mail i oznámení až po odeslání odpovědi — a na rozdíl od
      // plovoucí `void` promise je zaručeně dokončí.
      after(() => afterBookingSaved(cfg, data, projectId, scheduledAtISO))

      return NextResponse.json(
        { success: true, bookingId: projectId, eventId, message: 'Rezervace úspěšně vytvořena' },
        { headers: corsHeaders(origin, requestOrigin) },
      )
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === '23P01') {
        return errorResponse(origin, requestOrigin, 409, 'Tento termín je již obsazen. Zvolte prosím jiný.', 'SLOT_TAKEN')
      }
      console.error(`[api/public/booking:${origin}] DB chyba při vytváření zakázky/události:`, err instanceof Error ? err.message : err)
      return errorResponse(origin, requestOrigin, 500, 'Chyba serveru. Zkuste to prosím znovu.', 'SERVER_ERROR')
    }
  }
}

// ─── Rezervace s ověřeným volnem (Prvotka, VIZEON) ───────────────────────────
//
// Web volá ZakazIQ ze svého serveru (server-to-server, bez CORS):
//   GET  …/slots  → volné začátky hovorů z „Volna pro klienty"
//   POST …        → rezervace jednoho z nich, Meet v kalendáři Kryštofa
// Na rozdíl od bookingPostHandler (původní /api/public/booking pro vizeon.cz,
// alteno) se termín mimo volno odmítne. Potvrzení s Meetem a .ics posílá
// klientovi web sám, ZakazIQ klientovi nic nepíše.

/**
 * Délka hovoru podle zdroje (minuty): VIZEON 30 (R-203), ostatní hodina
 * (Prvotka, R-183). Z ní jsou začátky ve výpisu, ověření rezervace i konec
 * události v kalendáři, a tedy i délka Meetu.
 */
const BOOKING_MINUTES: Record<LeadOrigin, number> = { vizeon: 30, alteno: 60, prvotka: 60, jiny: 60 }
const SLOTS_DEFAULT_DAYS = 28
const SLOTS_MAX_DAYS = 60
/** Výpis je jen čtení a web si ho drží 30 s v paměti — velkorysý strop. */
const SLOTS_RATE = { windowMinutes: 1, max: 60 }
/** Rezervace blokuje kalendář — přísný strop na návštěvníka. */
const VERIFIED_BOOKING_RATE = { windowMinutes: 10, max: 5 }
/**
 * Stejný klíč zámku jako `consultation_book` a přesuny konzultací (migrace 123
 * a 163): rezervace z webu a konzultace z prostoru se serializují navzájem.
 */
const CONSULTATION_LOCK = `SELECT pg_advisory_xact_lock(hashtext('public.consultation_book'))`

function serverFail(status: number, error: string, code: string): NextResponse {
  return NextResponse.json({ success: false, error, code }, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Klíč, pak limit (i neplatný klíč se počítá, podle IP spojení), pak 401. */
async function guardServerRequest(
  req: NextRequest,
  keyEnv: string,
  endpoint: string,
  rate: { windowMinutes: number; max: number },
): Promise<NextResponse | null> {
  const keyOk = verifyApiKey(req, keyEnv)
  const ip = rateLimitIp(req, keyOk)
  if (await isApiRateLimited(endpoint, ip, rate.windowMinutes, rate.max)) {
    return serverFail(429, 'Příliš mnoho požadavků. Zkuste to prosím později.', 'RATE_LIMITED')
  }
  await recordApiRequest(endpoint, ip)
  if (!keyOk) return serverFail(401, 'Neplatný API klíč', 'UNAUTHORIZED')
  return null
}

/** Databáze bez migrace 123 (funkce nebo tabulka volna chybí). */
function isMissingSlotsSchema(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42883' || code === '42P01' || code === '42703'
}

/**
 * Meet k uložené rezervaci přes službu schůzek (R-177): z události se stane
 * schůzka bez hostů, bez pozvánek a bez připomínek — klientovi píše web
 * sám. Délku bere z události. Selhání rezervaci nezruší; vrátí `null`
 * a Kryštof dostane oznámení.
 */
async function attachMeet(eventId: string, origin: LeadOrigin): Promise<string | null> {
  try {
    if (!googleConfigured()) {
      console.error(`[api/public/booking:${origin}] Meet se nevytvořil: Google účet není nastavený.`)
      return null
    }
    if (!(await guestsAvailable())) {
      console.error(`[api/public/booking:${origin}] Meet se nevytvořil: databáze nemá migraci 162.`)
      return null
    }
    const res = await convertToMeeting(eventId, {
      guests: [],
      reminders: false,
      sendInvites: false,
      invite: null,
      source: 'web',
    })
    if (res.ok) return res.meetUrl
    console.error(`[api/public/booking:${origin}] Meet se nevytvořil:`, res.error)
  } catch (err) {
    console.error(`[api/public/booking:${origin}] Meet se nevytvořil:`, err instanceof Error ? err.message : err)
  }
  return null
}

/** `GET /api/public/booking/<zdroj>/slots?days=28` — volné začátky hovorů délky podle zdroje. */
export function bookingSlotsGetHandler(origin: LeadOrigin) {
  const keyEnv = LEAD_ORIGIN_KEYS[origin].booking
  if (!keyEnv) throw new Error(`Zdroj ${origin} nemá nastavený booking endpoint (lib/lead-origins.ts)`)
  const endpoint = bookingSlotsRateLimitKey(origin)
  const minutes = BOOKING_MINUTES[origin]

  return async function GET(req: NextRequest): Promise<NextResponse> {
    const blocked = await guardServerRequest(req, keyEnv, endpoint, SLOTS_RATE)
    if (blocked) return blocked

    const raw = req.nextUrl.searchParams.get('days')
    const days = raw === null ? SLOTS_DEFAULT_DAYS : /^\d{1,2}$/.test(raw) ? Number(raw) : NaN
    if (!(days >= 1 && days <= SLOTS_MAX_DAYS)) {
      return serverFail(400, `Parametr days musí být celé číslo 1–${SLOTS_MAX_DAYS}`, 'VALIDATION_ERROR')
    }

    let rows: FreeSlotRow[] = []
    try {
      rows = await adminDb<FreeSlotRow>`
        SELECT starts_at, ends_at FROM consultation_free_slots(now(), now() + make_interval(days => ${days}::int))
      `
    } catch (err) {
      if (!isMissingSlotsSchema(err)) {
        console.error(`[api/public/booking:${origin}/slots] DB chyba:`, err instanceof Error ? err.message : err)
        return serverFail(500, 'Chyba serveru. Zkuste to prosím znovu.', 'SERVER_ERROR')
      }
    }

    return NextResponse.json(
      {
        success: true,
        durationMinutes: minutes,
        timezone: 'Europe/Prague',
        slots: groupStartsByDay(hourStartsFromFreeSlots(rows, minutes)),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

/**
 * `POST /api/public/booking/<zdroj>` — rezervace hovoru jen ve volnu.
 *
 * 1. Volné sloty dne a z nich začátky stejnou funkcí jako výpis
 *    (`hourStartsFromFreeSlots`). Čas, který mezi nimi není → 409 SLOT_TAKEN.
 * 2. Jedna transakce pod zámkem konzultací: e-mail nemá jinou budoucí
 *    rezervaci z tohoto webu (jinak 409 ALREADY_BOOKED), sloty, na kterých
 *    začátek stojí, jsou pořád volné (jinak 409 SLOT_TAKEN), pak zakázka
 *    a událost na délku hovoru zdroje (`BOOKING_MINUTES`) jedním příkazem.
 *    Překryv v kalendáři (23P01) → 409.
 * 3. Meet synchronně přes službu schůzek; selhání rezervaci nezruší.
 */
export function verifiedBookingPostHandler(origin: LeadOrigin) {
  const cfg = LEAD_ORIGINS[origin]
  const keyEnv = LEAD_ORIGIN_KEYS[origin].booking
  if (!cfg.source || !keyEnv) {
    throw new Error(`Zdroj ${origin} nemá nastavený booking endpoint (lib/lead-origins.ts)`)
  }
  const schema = bookingSchemaFor(cfg.source)
  const endpoint = bookingRateLimitKey(origin)
  const minutes = BOOKING_MINUTES[origin]
  const taken = () => serverFail(409, 'Tento termín už není volný. Zvolte prosím jiný.', 'SLOT_TAKEN')

  return async function POST(req: NextRequest): Promise<NextResponse> {
    const blocked = await guardServerRequest(req, keyEnv, endpoint, VERIFIED_BOOKING_RATE)
    if (blocked) return blocked

    const read = await readJsonLimited(req, MAX_BODY_BYTES)
    if (!read.ok) {
      return read.reason === 'too-large'
        ? serverFail(413, 'Tělo požadavku je příliš velké', 'TOO_LARGE')
        : serverFail(400, 'Neplatné JSON tělo požadavku', 'INVALID_BODY')
    }
    const parsed = schema.safeParse(read.value)
    if (!parsed.success) {
      return serverFail(400, parsed.error.issues[0]?.message ?? 'Neplatná data', 'VALIDATION_ERROR')
    }
    const data = parsed.data

    const [year, month, day] = data.date.split('-').map(Number)
    if (new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) !== data.date) {
      return serverFail(400, 'Neplatné datum', 'VALIDATION_ERROR')
    }
    const nextDay = addIsoDays(data.date, 1).split('-').map(Number)
    const dayFrom = pragueWallClockToISO(year, month, day, 0, 0)
    const dayTo = pragueWallClockToISO(nextDay[0], nextDay[1], nextDay[2], 0, 0)

    let chosen: HourStart | undefined
    try {
      const rows = await adminDb<FreeSlotRow>`
        SELECT starts_at, ends_at FROM consultation_free_slots(${dayFrom}::timestamptz, ${dayTo}::timestamptz)
      `
      chosen = hourStartsFromFreeSlots(rows, minutes).find((s) => s.date === data.date && s.time === data.time)
    } catch (err) {
      if (!isMissingSlotsSchema(err)) {
        console.error(`[api/public/booking:${origin}] DB chyba při čtení volna:`, err instanceof Error ? err.message : err)
        return serverFail(500, 'Chyba serveru. Zkuste to prosím znovu.', 'SERVER_ERROR')
      }
    }
    if (!chosen) return taken()

    const startsAt = chosen.startsAt
    const endsAt = new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString()
    const evStarts = chosen.evidence.map((e) => e.startsAt)
    const evEnds = chosen.evidence.map((e) => e.endsAt)
    const evFrom = evStarts.reduce((a, b) => (a < b ? a : b))
    const evTo = new Date(new Date(evStarts.reduce((a, b) => (a > b ? a : b))).getTime() + 60_000).toISOString()

    let row: { fresh: boolean; free: boolean; event_id: string | null; project_id: string | null } | undefined
    try {
      const [, rows] = await adminDb.batch([
        { text: CONSULTATION_LOCK, params: [] },
        {
          text: `
            WITH guard AS (
              SELECT
                NOT EXISTS (
                  SELECT 1 FROM calendar_events e JOIN projects p ON p.id = e.project_id
                   WHERE p.lead_origin = $1 AND e.lead_origin = $1
                     AND lower(p.client_email) = lower($2) AND e.starts_at > now()
                ) AS fresh,
                (SELECT count(*) FROM consultation_free_slots($3::timestamptz, $4::timestamptz) f
                   JOIN unnest($5::timestamptz[], $6::timestamptz[]) AS ev(s, e)
                     ON f.starts_at = ev.s AND f.ends_at = ev.e) = $7::int AS free
            ),
            new_project AS (
              INSERT INTO projects (client_name, client_email, client_phone, service_type, description, status, source, lead_origin)
              SELECT $8, $2, $9, $10, $11, 'new', $12, $1 FROM guard WHERE guard.fresh AND guard.free
              RETURNING id
            ),
            new_event AS (
              INSERT INTO calendar_events (title, description, starts_at, ends_at, event_type, project_id, lead_origin)
              SELECT $13, $14, $15::timestamptz, $16::timestamptz, 'manual', new_project.id, $1 FROM new_project
              RETURNING id, project_id
            )
            SELECT g.fresh, g.free, ev.id::text AS event_id, ev.project_id::text AS project_id
              FROM guard g LEFT JOIN new_event ev ON true
          `,
          params: [
            origin,
            data.clientEmail,
            evFrom,
            evTo,
            evStarts,
            evEnds,
            chosen.evidence.length,
            data.clientName,
            data.clientPhone ?? null,
            data.projectType,
            data.message ?? null,
            cfg.source,
            `${cfg.name}: hovor s ${data.clientName}`,
            `Rezervace z ${cfg.domain} · ${data.projectType}`,
            startsAt,
            endsAt,
          ],
        },
      ])
      row = rows[0] as typeof row
    } catch (err) {
      if ((err as { code?: string })?.code === '23P01' || isMissingSlotsSchema(err)) return taken()
      console.error(`[api/public/booking:${origin}] DB chyba při rezervaci:`, err instanceof Error ? err.message : err)
      return serverFail(500, 'Chyba serveru. Zkuste to prosím znovu.', 'SERVER_ERROR')
    }

    if (row && !row.fresh) {
      return serverFail(409, 'Na tenhle e-mail už je hovor zarezervovaný.', 'ALREADY_BOOKED')
    }
    if (!row?.event_id || !row.project_id) return taken()
    const { event_id: eventId, project_id: projectId } = row

    const meetUrl = await attachMeet(eventId, origin)
    after(() => afterBookingSaved(cfg, data, projectId, startsAt, { meetUrl }))

    return NextResponse.json(
      { success: true, bookingId: projectId, eventId, meetUrl },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

function buildDescription(data: WebLeadPayload): string | null {
  const parts: string[] = []
  if (data.message) parts.push(data.message)
  if (data.companyUrl) parts.push(`Web: ${data.companyUrl}`)
  if (data.toolsUsed && data.toolsUsed.length > 0) parts.push(`Používané nástroje: ${data.toolsUsed.join(', ')}`)
  return parts.length > 0 ? parts.join('\n\n') : null
}

/**
 * Kontaktní formulář z webu: jen kontaktní údaje, bez termínu. Ukládá se jako
 * nepotvrzená poptávka nad `projects` (stejně jako objednávka), jen bez
 * záznamu v kalendáři. Vlastní podpisový klíč per zdroj, oddělený od klíče pro
 * booking — kdyby jeden unikl, nepustí poptávky za ostatní weby.
 *
 * Web si potvrzovací i notifikační e-mail posílá sám (Resend), proto tenhle
 * handler žádný e-mail neodesílá — jen zapíše do databáze a založí oznámení.
 */
export function webLeadPostHandler(origin: LeadOrigin) {
  const cfg = LEAD_ORIGINS[origin]
  const secretEnv = LEAD_ORIGIN_KEYS[origin].lead
  if (!cfg.source || !secretEnv) {
    throw new Error(`Zdroj ${origin} nemá nastavený endpoint pro kontaktní poptávky (lib/lead-origins.ts)`)
  }
  const schema = webLeadSchemaFor(origin)
  const endpoint = leadRateLimitKey(origin)
  const signatureHeader = `x-${origin}-lead-signature`

  return async function POST(req: NextRequest): Promise<NextResponse> {
    const fail = (status: number, error: string, code: string) =>
      NextResponse.json({ success: false, error, code }, { status })

    // Podpis, pak limit (i neplatný podpis se počítá, podle IP spojení), pak 401
    // — stejně jako guardServerRequest. Formulář posílá server webu, takže
    // s platným podpisem se limit počítá na IP návštěvníka z `x-visitor-ip`;
    // bez hlavičky na IP spojení jako dřív. Klíč se nikdy neloguje — ani
    // v chybové odpovědi, ani v konzoli.
    const keyOk = verifyApiKey(req, secretEnv, signatureHeader)
    const ip = rateLimitIp(req, keyOk)

    if (await isApiRateLimited(endpoint, ip, RATE_LIMIT_WINDOW_MINUTES, RATE_LIMIT_MAX_REQUESTS)) {
      return fail(429, 'Příliš mnoho požadavků. Zkuste to prosím později.', 'RATE_LIMITED')
    }
    await recordApiRequest(endpoint, ip)

    if (!keyOk) return fail(401, 'Neplatný nebo chybějící podpis', 'UNAUTHORIZED')

    const read = await readJsonLimited(req, MAX_BODY_BYTES)
    if (!read.ok) {
      return read.reason === 'too-large'
        ? fail(413, 'Tělo požadavku je příliš velké', 'TOO_LARGE')
        : fail(400, 'Neplatné JSON tělo požadavku', 'INVALID_BODY')
    }
    const body: unknown = read.value

    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return fail(400, parsed.error.issues[0]?.message ?? 'Neplatná data', 'VALIDATION_ERROR')
    }
    const data = parsed.data

    const rows = await sql`
      INSERT INTO projects (client_name, client_email, client_phone, service_type, description, status, source, lead_origin)
      VALUES (
        ${data.name}, ${data.email}, ${data.phone ?? null},
        ${data.automationGoal ?? cfg.defaultServiceType},
        ${buildDescription(data)}, 'new', ${cfg.source}, ${origin}
      )
      RETURNING id
    `
    const projectId = (rows[0] as { id: string }).id

    // Nekritický vedlejší efekt — createNotification si chyby chytá sama a
    // nikdy nesmí shodit odpověď webu. `after()` ho pustí po odpovědi, ale
    // na rozdíl od plovoucí `void` promise ho zaručeně dokončí (AD08).
    // Po poptávce se sám spustí rozbor firmy pro nabídku (R-158). Když není
    // podle čeho hledat, řekne to jedna věta v upozornění o poptávce.
    after(async () => {
      // Každá poptávka má kontakt (telefon a e-mail) v Kontaktech; nikdy nevyhazuje.
      await linkWebLeadContact(projectId, { name: data.name, email: data.email, phone: data.phone ?? null })
      // Přišla z reklamy (značky z odkazu, RK06)? Až s kontaktem; nikdy nevyhazuje.
      await recordWebLeadAttribution(projectId, data)
      const note = webLeadResearchNote(data.companyUrl, data.email)
      const text = data.automationGoal ?? data.message ?? null
      await createNotification({
        type: 'web_lead',
        title: `Nová poptávka z ${cfg.domain} — ${data.name}`,
        body: [note, text].filter(Boolean).join(' ') || undefined,
        link: LEADS_INBOX_PATH,
      })
      await researchAfterWebLead({
        projectId,
        name: data.name,
        email: data.email,
        phone: data.phone ?? null,
        companyUrl: data.companyUrl ?? null,
      })
    })

    return NextResponse.json({ success: true, id: projectId }, { status: 201 })
  }
}

/**
 * Jeden inbox nepotvrzených poptávek ze všech webů (/dashboard/poptavky).
 * Dřív to byly dva dotazy nad dvěma funkcemi; dnes stačí `lead_pending`.
 */
/**
 * Čekající poptávky pro inbox `/dashboard/poptavky` (AD07).
 *
 * Filtr zdroje i stránkování řeší databáze; dřív se stáhly všechny čekající
 * poptávky a filtrovalo se v prohlížeči. Počty u pilulek jdou stejným
 * požadavkem, aby nezávisely na otevřené stránce.
 */
export async function loadPendingLeads(
  params: TableParams,
  origin: LeadOrigin | 'vse' = 'vse',
): Promise<{ rows: WebLead[]; total: number; counts: Record<string, number>; all: number }> {
  const filter = origin === 'vse' ? '' : 'AND p.lead_origin = $3'
  const [rows, counts] = await adminDb.batch([
    {
      text: `
        SELECT
          p.id, p.client_name, p.client_email, p.client_phone, p.service_type, p.description,
          p.created_at, p.lead_origin,
          ce.starts_at AS consultation_at, ce.ends_at AS consultation_end_at, ce.id::text AS event_id
        FROM projects p
        LEFT JOIN calendar_events ce ON ce.project_id = p.id
        WHERE p.lead_pending ${filter}
        ORDER BY p.created_at DESC
        LIMIT $1 OFFSET $2
      `,
      params: origin === 'vse' ? [params.limit, params.offset] : [params.limit, params.offset, origin],
    },
    {
      text: `SELECT lead_origin, count(*)::int AS pocet FROM projects WHERE lead_pending GROUP BY lead_origin`,
      params: [],
    },
  ])

  const byOrigin: Record<string, number> = {}
  let all = 0
  for (const row of counts) {
    const key = toLeadOrigin(row.lead_origin as string | null)
    byOrigin[key] = (byOrigin[key] ?? 0) + Number(row.pocet)
    all += Number(row.pocet)
  }

  return {
    rows: rows as unknown as WebLead[],
    total: origin === 'vse' ? all : (byOrigin[origin] ?? 0),
    counts: byOrigin,
    all,
  }
}
