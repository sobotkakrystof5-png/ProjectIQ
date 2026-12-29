import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { appBaseUrl } from '@/lib/utils'
import {
  ecomailClient,
  ecomailHookToken,
  EcomailError,
  num,
  type EcomailClient,
  type EcomailEvent,
} from './ecomail'
import { sourceLabel, KEEP_EVENTS_AFTER_UNSUBSCRIBE_DAYS } from './model'
import { promoteContacts } from './contacts'
import { isNewsletterReady } from './store'

/**
 * Newsletter ↔ Ecomail (R-217). ZakazIQ je hlavní: kdo odebírá, se rozhoduje tady,
 * v Ecomailu se jen píše a odesílá a výsledky se vracejí sem.
 *
 * Pořadí jednoho běhu je důležité: **nejdřív se přečtou odhlášení z Ecomailu, až
 * pak se tam posílají lidé.** Obráceně by opožděný zápis vrátil někoho, kdo se
 * mezitím odhlásil. Odhlášení proto vyhrává nad vším kromě novějšího souhlasu.
 *
 * Kdy běží: minutový spouštěč jednou za hodinu, hned po oznámení z Ecomailu
 * (nejvýš jednou za minutu) a tlačítkem. Všechny zápisy jdou opakovat.
 */

export const SYNC_EVERY_MINUTES = 55
const GUARD = 'newsletter-sync'
const HOOK = 'newsletter-hook'
export const LIST_NAME = 'Newsletter VIZEON'
const LIST_FROM = { name: 'VIZEON', email: 'info@vizeon.cz' }
/** Rozesílka starší 30 dní se už nemění, znovu se nečte. */
const FRESH_DAYS = 30
const DAY_MS = 86_400_000
const PUSH_LIMIT = 200
const PUSH_PARALLEL = 5
const MAX_ATTEMPTS = 20

export type NewsletterSettings = {
  listId: number
  listName: string
  connectedAt: string
  /** Hlásí nám Ecomail změny hned, nebo se čtou jen jednou za hodinu? */
  webhook: boolean
  /** Lidé v seznamu Ecomailu, ke kterým tady nemáme souhlas. */
  strangers: number
}

export async function loadSettings(): Promise<NewsletterSettings | null> {
  const rows = await adminDb<{ v: Partial<NewsletterSettings> | null }>`SELECT newsletter_settings AS v FROM admin_settings LIMIT 1`
  const v = rows[0]?.v
  if (!v || !num(v.listId)) return null
  return {
    listId: num(v.listId),
    listName: String(v.listName ?? LIST_NAME),
    connectedAt: String(v.connectedAt ?? ''),
    webhook: v.webhook === true,
    strangers: num(v.strangers),
  }
}

async function saveSettings(value: NewsletterSettings | null): Promise<void> {
  const json = JSON.stringify(value ?? {})
  await adminDb`
    INSERT INTO admin_settings (id, newsletter_settings) VALUES (true, ${json}::jsonb)
    ON CONFLICT (id) DO UPDATE SET newsletter_settings = ${json}::jsonb, updated_at = now()`
}

// ─── Připojení ───────────────────────────────────────────────────────────────

export type ConnectResult = { ok: true; settings: NewsletterSettings } | { ok: false; error: string }

export const explain = (err: unknown): string => {
  if (err instanceof EcomailError && err.auth) return 'Ecomail klíč nepřijal. Zkontrolujte ho v Ecomailu v části Pro vývojáře.'
  if (err instanceof EcomailError && err.status === 404) return 'Seznam v Ecomailu už neexistuje. Odpojte Ecomail a připojte ho znovu.'
  if (err instanceof EcomailError && err.status !== null) return `Ecomail požadavek odmítl (chyba ${err.status}).`
  return 'Ecomail teď neodpovídá. Zkuste to prosím za chvíli.'
}

const hookUrl = (): string | null => {
  const token = ecomailHookToken()
  const base = appBaseUrl()
  return token && base.startsWith('https://') ? `${base}/api/public/ecomail/${token}` : null
}

/** Najde nebo založí seznam a řekne Ecomailu, kam hlásit změny. Nikomu nic neposílá. */
export async function connectEcomail(client: EcomailClient | null = ecomailClient()): Promise<ConnectResult> {
  if (!client) return { ok: false, error: 'Chybí klíč k Ecomailu (ECOMAIL_API_KEY ve Vercelu).' }
  try {
    const lists = await client.lists()
    const found = lists.find((l) => l.name === LIST_NAME)
    const listId = found?.id ?? (await client.createList(LIST_NAME, LIST_FROM))
    // Oznámení má účet jen jedno. Cizí adresu nepřepíšeme, data se pak čtou jednou za hodinu.
    const url = hookUrl()
    const current = await client.webhook().catch(() => null)
    const ours = current === null || current.includes('/api/public/ecomail/')
    const webhook = url !== null && ours ? await client.setWebhook(url).then(() => true, () => false) : false
    const settings: NewsletterSettings = { listId, listName: LIST_NAME, connectedAt: new Date().toISOString(), webhook, strangers: 0 }
    await saveSettings(settings)
    // Nový seznam o nikom neví, všichni se do něj musí předat znovu.
    if (!found) await adminDb`UPDATE newsletter_subscribers SET ecomail_state = 'pending', ecomail_attempts = 0 WHERE unsubscribed_at IS NULL`
    return { ok: true, settings }
  } catch (err) {
    return { ok: false, error: explain(err) }
  }
}

/** Přestane posílat i číst. V Ecomailu i tady data zůstanou. */
export async function disconnectEcomail(): Promise<void> {
  await saveSettings(null)
}

// ─── Do Ecomailu ─────────────────────────────────────────────────────────────

type PendingRow = {
  id: string
  email: string
  website: string | null
  source: string
  off: boolean
  bounced: boolean
  first: boolean
  version: string
}

export type PushResult = { sent: number; failed: number; erased: number }

async function pushOne(client: EcomailClient, listId: number, row: PendingRow): Promise<boolean> {
  try {
    if (row.off) await client.unsubscribe(listId, row.email)
    else if (!row.bounced) await client.subscribe(listId, { email: row.email, website: row.website, source: sourceLabel(row.source), first: row.first })
    // Když se řádek mezitím změnil, zůstane `pending` a pošle se znovu.
    await adminDb`
      UPDATE newsletter_subscribers SET ecomail_state = 'synced', ecomail_error = NULL, ecomail_attempts = 0, ecomail_synced_at = now()
       WHERE id = ${row.id}::uuid AND updated_at = ${row.version}::timestamptz`
    return true
  } catch (err) {
    // Neplatný klíč nebo zmizelý seznam není chyba člověka: skončí celý běh.
    if (err instanceof EcomailError && (err.auth || err.status === 404)) throw err
    await adminDb`
      UPDATE newsletter_subscribers SET ecomail_state = 'error', ecomail_error = ${explain(err)}, ecomail_attempts = ecomail_attempts + 1
       WHERE id = ${row.id}::uuid AND updated_at = ${row.version}::timestamptz`
    return false
  }
}

async function eraseQueued(client: EcomailClient): Promise<number> {
  // Kdo se mezitím přihlásil znovu, toho už mazat nejde.
  await adminDb`DELETE FROM newsletter_ecomail_erase e USING newsletter_subscribers s WHERE s.email = e.email`
  const rows = await adminDb<{ email: string }>`SELECT email FROM newsletter_ecomail_erase ORDER BY queued_at LIMIT 100`
  for (const { email } of rows) {
    await client.erase(email)
    await adminDb`DELETE FROM newsletter_ecomail_erase WHERE email = ${email}`
  }
  return rows.length
}

/** Předá Ecomailu, co se tu změnilo: nové, odhlášené, vymazané. Volá se hned po změně i z každého běhu. */
export async function pushNewsletter(client: EcomailClient | null = ecomailClient()): Promise<PushResult> {
  const done: PushResult = { sent: 0, failed: 0, erased: 0 }
  if (!client || !(await isNewsletterReady())) return done
  const settings = await loadSettings()
  if (!settings) return done
  done.erased = await eraseQueued(client)
  const rows = await adminDb<PendingRow>`
    SELECT id::text AS id, email, website, source, unsubscribed_at IS NOT NULL AS off, undeliverable_at IS NOT NULL AS bounced,
           ecomail_synced_at IS NULL AS first, updated_at::text AS version
      FROM newsletter_subscribers
     WHERE ecomail_state = 'pending' OR (ecomail_state = 'error' AND ecomail_attempts < ${MAX_ATTEMPTS}::int)
     ORDER BY updated_at LIMIT ${PUSH_LIMIT}::int`
  for (let i = 0; i < rows.length; i += PUSH_PARALLEL) {
    const results = await Promise.all(rows.slice(i, i + PUSH_PARALLEL).map((row) => pushOne(client, settings.listId, row)))
    for (const ok of results) ok ? done.sent++ : done.failed++
  }
  return done
}

/** Po změně v adminu a po přihlášení z webu. Chyba se zapíše a zkusí to další běh. */
export async function pushSoon(): Promise<void> {
  await pushNewsletter().catch((err) => console.error('[newsletter] předání do Ecomailu selhalo:', err instanceof Error ? err.message.slice(0, 200) : 'chyba'))
}

// ─── Z Ecomailu: kdo se odhlásil ─────────────────────────────────────────────

async function pullMembers(client: EcomailClient, settings: NewsletterSettings, startedAt: string): Promise<void> {
  const [active, unsubscribed, complained, bounced] = await Promise.all([
    client.members(settings.listId, 'subscribed'),
    client.members(settings.listId, 'unsubscribed'),
    client.members(settings.listId, 'complained'),
    client.members(settings.listId, 'bounced'),
  ])
  const off = JSON.stringify([
    ...unsubscribed.map((m) => ({ email: m.email, at: m.unsubscribedAt, via: 'ecomail' })),
    ...complained.map((m) => ({ email: m.email, at: m.unsubscribedAt, via: 'spam' })),
  ])
  const activeEmails = active.map((m) => m.email)
  const bouncedEmails = bounced.map((m) => m.email)
  const known = [...activeEmails, ...bouncedEmails, ...unsubscribed.map((m) => m.email), ...complained.map((m) => m.email)]

  // Odhlášení platí, pokud není starší než poslední souhlas. Bez času jen u člověka, o kterém Ecomail nemá co nového čekat.
  await adminDb`
    UPDATE newsletter_subscribers s
       SET unsubscribed_at = coalesce(x.at, now()), unsubscribed_via = x.via, ecomail_state = 'synced', ecomail_error = NULL, updated_at = now()
      FROM jsonb_to_recordset(${off}::jsonb) AS x(email text, at timestamptz, via text)
     WHERE s.email = x.email AND s.unsubscribed_at IS NULL
       AND (x.at > s.confirmed_at OR (x.at IS NULL AND s.ecomail_state = 'synced'))`
  await adminDb`
    UPDATE newsletter_subscribers
       SET undeliverable_at = CASE WHEN email = ANY(${bouncedEmails}::text[]) THEN coalesce(undeliverable_at, now()) END
     WHERE (undeliverable_at IS NULL) = (email = ANY(${bouncedEmails}::text[]))`
  // Co se rozešlo (někdo sáhl do seznamu přímo v Ecomailu), se pošle znovu podle nás.
  await adminDb`
    UPDATE newsletter_subscribers SET ecomail_state = 'pending', ecomail_attempts = 0
     WHERE ecomail_state = 'synced' AND ecomail_synced_at < ${startedAt}::timestamptz
       AND ((unsubscribed_at IS NULL AND undeliverable_at IS NULL AND NOT (email = ANY(${known}::text[])))
         OR (unsubscribed_at IS NOT NULL AND email = ANY(${activeEmails}::text[])))`
  const rows = await adminDb<{ n: number }>`
    SELECT count(*)::int AS n FROM unnest(${activeEmails}::text[]) AS a(email)
     WHERE NOT EXISTS (SELECT 1 FROM newsletter_subscribers s WHERE s.email = a.email)`
  const strangers = rows[0]?.n ?? 0
  if (strangers !== settings.strangers) await saveSettings({ ...settings, strangers })
}

// ─── Z Ecomailu: rozesílky a co s nimi kdo udělal ────────────────────────────

type SendKind = 'campaign' | 'automation'

/** Jen naši odběratelé. Chování lidí odhlášených přes 30 dní se už nezapisuje. */
async function saveEvents(kind: SendKind, id: number, events: EcomailEvent[]): Promise<void> {
  if (events.length === 0) return
  const json = JSON.stringify(events)
  await adminDb`
    INSERT INTO newsletter_events (event_key, subscriber_id, kind, ecomail_id, type, url, occurred_at)
    SELECT x.key, s.id, ${kind}, ${id}::bigint, x.type, x.url, x.at
      FROM jsonb_to_recordset(${json}::jsonb) AS x(key text, email text, type text, url text, at timestamptz)
      JOIN newsletter_subscribers s ON s.email = x.email
       AND (s.unsubscribed_at IS NULL OR s.unsubscribed_at > now() - make_interval(days => ${KEEP_EVENTS_AFTER_UNSUBSCRIBE_DAYS}::int))
    ON CONFLICT (event_key) DO NOTHING`
}

async function saveSend(
  kind: SendKind,
  id: number,
  info: { title: string; subject: string | null; sentAt: string | null; recipients: number; archiveUrl: string | null },
  stats: Record<string, unknown>,
): Promise<number> {
  const rows = await adminDb<{ log_seen: number }>`
    INSERT INTO newsletter_sends AS n (kind, ecomail_id, title, subject, sent_at, recipients, archive_url,
                                       delivered, opened, clicked, bounced, unsubscribed, spam, stats)
    VALUES (${kind}, ${id}::bigint, ${info.title}, ${info.subject}, ${info.sentAt}::timestamptz, ${info.recipients}::int, ${info.archiveUrl},
            ${num(stats.delivery ?? stats.send)}::int, ${num(stats.open)}::int, ${num(stats.click)}::int, ${num(stats.bounce)}::int,
            ${num(stats.unsub)}::int, ${num(stats.spam)}::int, ${JSON.stringify(stats)}::jsonb)
    ON CONFLICT (kind, ecomail_id) DO UPDATE SET
      title = excluded.title, subject = excluded.subject, sent_at = excluded.sent_at, recipients = excluded.recipients,
      archive_url = excluded.archive_url, delivered = excluded.delivered, opened = excluded.opened, clicked = excluded.clicked,
      bounced = excluded.bounced, unsubscribed = excluded.unsubscribed, spam = excluded.spam, stats = excluded.stats, synced_at = now()
    RETURNING n.log_seen`
  return rows[0]?.log_seen ?? 0
}

async function pullCampaigns(client: EcomailClient, now: Date, late: () => boolean): Promise<number> {
  const campaigns = await client.sentCampaigns()
  const stored = new Set((await adminDb<{ id: string }>`SELECT ecomail_id::text AS id FROM newsletter_sends WHERE kind = 'campaign' AND log_seen > 0`).map((r) => Number(r.id)))
  let count = 0
  for (const c of campaigns) {
    if (late()) break
    if (stored.has(c.id) && now.getTime() - Date.parse(c.sentAt ?? '') > FRESH_DAYS * DAY_MS) continue
    const seen = await saveSend('campaign', c.id, c, await client.campaignStats(c.id))
    // Záznam jen přibývá, proto se navazuje na poslední přečtené stránce. Kdyby se
    // zkrátil (v Ecomailu někoho smazali), čte se od začátku; dvakrát se nic nezapíše.
    let page = Math.max(1, Math.floor(seen / 100))
    for (let first = true; !late(); first = false) {
      const log = await client.campaignLog(c.id, page)
      if (first && page > 1 && log.total < seen) {
        page = 1
        continue
      }
      await saveEvents('campaign', c.id, log.events)
      const done = log.last ? log.total : page * 100
      await adminDb`UPDATE newsletter_sends SET log_seen = ${done}::int WHERE kind = 'campaign' AND ecomail_id = ${c.id}::bigint`
      if (log.last) break
      page++
    }
    count++
  }
  return count
}

async function pullAutomations(client: EcomailClient, listId: number, now: Date, late: () => boolean): Promise<number> {
  const known = new Set((await adminDb<{ id: string }>`SELECT ecomail_id::text AS id FROM newsletter_sends WHERE kind = 'automation'`).map((r) => Number(r.id)))
  let count = 0
  for (const a of await client.automations()) {
    if (late()) break
    if (a.listId !== null && a.listId !== listId) continue
    const stats = await client.automationStats(a.id)
    await saveSend('automation', a.id, { title: a.name, subject: null, sentAt: null, recipients: num(stats.triggered), archiveUrl: null }, stats)
    // Ecomail dovolí nejvýš rok zpátky; pak stačí poslední týden.
    const from = new Date(now.getTime() - (known.has(a.id) ? 7 : 360) * DAY_MS).toISOString().slice(0, 10)
    for (let page = 1; !late(); page++) {
      const log = await client.automationLog(a.id, from, page)
      await saveEvents('automation', a.id, log.events)
      if (log.last) break
    }
    count++
  }
  return count
}

// ─── Běh ─────────────────────────────────────────────────────────────────────

/** Zabere běh: jednou za `minutes`, po oznámení z Ecomailu i dřív, nejvýš však jednou za minutu. */
async function claim(minutes: number): Promise<boolean> {
  const rows = await adminDb`
    INSERT INTO cron_runs (name, last_run_at, last_ok) VALUES (${GUARD}, now(), true)
    ON CONFLICT (name) DO UPDATE SET last_run_at = now()
      WHERE cron_runs.last_run_at < now() - make_interval(mins => ${minutes}::int)
         OR (cron_runs.last_run_at < now() - interval '1 minute'
             AND EXISTS (SELECT 1 FROM cron_runs h WHERE h.name = ${HOOK} AND h.last_run_at > cron_runs.last_run_at))
    RETURNING name`
  return rows.length > 0
}

/** Ecomail hlásí, že se něco stalo. Co přesně, se nečte: data si stáhneme sami přes klíč. */
export async function noteHook(): Promise<void> {
  await adminDb`
    INSERT INTO cron_runs (name, last_run_at, last_ok) VALUES (${HOOK}, now(), true)
    ON CONFLICT (name) DO UPDATE SET last_run_at = now()`
}

export type SyncResult =
  | { ran: false; reason: 'not_connected' | 'busy' }
  | { ran: true; ok: true; sends: number; pushed: PushResult }
  | { ran: true; ok: false; error: string }

export type SyncOptions = { force?: boolean; now?: Date; client?: EcomailClient | null; budgetMs?: number }

export async function syncNewsletter(options: SyncOptions = {}): Promise<SyncResult> {
  const client = options.client === undefined ? ecomailClient() : options.client
  if (!client || !(await isNewsletterReady())) return { ran: false, reason: 'not_connected' }
  const settings = await loadSettings()
  if (!settings) return { ran: false, reason: 'not_connected' }
  if (!(await claim(options.force ? 1 : SYNC_EVERY_MINUTES))) return { ran: false, reason: 'busy' }

  const started = Date.now()
  const now = options.now ?? new Date()
  const late = () => Date.now() - started > (options.budgetMs ?? 45_000)
  try {
    // Převedený kontakt se zapsaným souhlasem (R-222), kdyby se nezařadil hned při zápisu.
    await promoteContacts()
    await pullMembers(client, settings, new Date(started).toISOString())
    const pushed = await pushNewsletter(client)
    let sends = await pullCampaigns(client, now, late)
    // Automatizace nemusí být v tarifu; kvůli nim nesmí spadnout zbytek.
    sends += await pullAutomations(client, settings.listId, now, late).catch((err) => {
      console.warn('[newsletter] automatizace se nenačetly:', err instanceof Error ? err.message.slice(0, 200) : 'chyba')
      return 0
    })
    await adminDb`UPDATE cron_runs SET last_ok = true, last_error = NULL WHERE name = ${GUARD}`
    return { ran: true, ok: true, sends, pushed }
  } catch (err) {
    const error = explain(err)
    console.error('[newsletter] synchronizace s Ecomailem selhala:', err instanceof Error ? err.message.slice(0, 200) : 'chyba')
    await adminDb`UPDATE cron_runs SET last_ok = false, last_error = ${error} WHERE name = ${GUARD}`.catch(() => null)
    return { ran: true, ok: false, error }
  }
}

export type SyncStatus = { at: string | null; ok: boolean; error: string | null }

export async function loadSyncStatus(): Promise<SyncStatus> {
  const rows = await adminDb<{ at: string | Date | null; last_ok: boolean; last_error: string | null }>`
    SELECT last_run_at AS at, last_ok, last_error FROM cron_runs WHERE name = ${GUARD}`
  const r = rows[0]
  return { at: r?.at ? new Date(r.at).toISOString() : null, ok: r?.last_ok ?? true, error: r?.last_error ?? null }
}
