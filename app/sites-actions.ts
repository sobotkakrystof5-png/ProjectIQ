'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { firstIssue, newSiteSchema, siteFieldsSchema, SITE_STATUSES, WORK_KINDS, workEntrySchema } from '@/lib/admin/sites/model'
import {
  addWork,
  createSite,
  createSiteRecurring,
  deleteWork,
  restoreSiteStatus,
  restoreWork,
  setSiteSms,
  setSiteStatus,
  setWorkVisibility,
  updateSite,
  type DeletedWork,
  type SiteResult,
  type StatusSnapshot,
} from '@/lib/admin/sites/service'
import {
  REPORT_SEND_DELAY_MS,
  cancelReportSend,
  markReportForSend,
  prepareSiteReport,
  readyDraftIds,
  refreshReportData,
  saveReportIntro,
} from '@/lib/admin/sites/reports'
import { isPeriod } from '@/lib/admin/sites/report-model'
import { deferAfterUndo } from '@/lib/admin/deferred-jobs'

// Správa webů (R-210, SW01): weby ve správě, stav, deník prací a pravidelná faktura.

const idSchema = z.string().uuid()
const fail = (error: string) => ({ ok: false as const, error })
const BASE = '/dashboard/sprava'

function refresh(id?: string) {
  revalidatePath(BASE)
  if (id) revalidatePath(`${BASE}/${id}`)
}

function failed(err: unknown, what: string) {
  console.error(`[správa] ${what} selhalo:`, err instanceof Error ? err.message : 'unknown')
  return fail('Něco se nepovedlo. Zkuste to prosím znovu.')
}

export async function createSiteAction(raw: unknown): Promise<SiteResult<{ id: string; invoiceError?: string }>> {
  await requireAuth()
  const parsed = newSiteSchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  try {
    const res = await createSite(parsed.data)
    if (res.ok) {
      refresh(res.id)
      if (parsed.data.projectId) revalidatePath(`/dashboard/${parsed.data.projectId}`)
    }
    return res
  } catch (err) {
    return failed(err, 'založení webu')
  }
}

export async function updateSiteAction(id: unknown, raw: unknown): Promise<SiteResult> {
  await requireAuth()
  const siteId = idSchema.safeParse(id)
  if (!siteId.success) return fail('Web nenalezen.')
  const parsed = siteFieldsSchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  try {
    const res = await updateSite(siteId.data, parsed.data)
    if (res.ok) refresh(siteId.data)
    return res
  } catch (err) {
    return failed(err, 'úprava webu')
  }
}

export async function setSiteStatusAction(id: unknown, status: unknown): Promise<SiteResult<{ previous: StatusSnapshot }>> {
  await requireAuth()
  const parsed = z.object({ id: idSchema, status: z.enum(SITE_STATUSES) }).safeParse({ id, status })
  if (!parsed.success) return fail('Neplatný stav.')
  try {
    const res = await setSiteStatus(parsed.data.id, parsed.data.status)
    if (res.ok) refresh(parsed.data.id)
    return res
  } catch (err) {
    return failed(err, 'změna stavu')
  }
}

const dateOrNull = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()
const snapshotSchema = z.object({
  status: z.enum(SITE_STATUSES),
  startedOn: dateOrNull,
  endedOn: dateOrNull,
  recurringActive: z.boolean().nullable(),
})

export async function restoreSiteStatusAction(id: unknown, previous: unknown): Promise<SiteResult> {
  await requireAuth()
  const parsed = z.object({ id: idSchema, previous: snapshotSchema }).safeParse({ id, previous })
  if (!parsed.success) return fail('Stav už vrátit nejde.')
  try {
    const res = await restoreSiteStatus(parsed.data.id, parsed.data.previous)
    if (res.ok) refresh(parsed.data.id)
    return res
  } catch (err) {
    return failed(err, 'vrácení stavu')
  }
}

export async function createSiteRecurringAction(id: unknown): Promise<SiteResult<{ recurringId: string }>> {
  await requireAuth()
  const siteId = idSchema.safeParse(id)
  if (!siteId.success) return fail('Web nenalezen.')
  try {
    const res = await createSiteRecurring(siteId.data)
    if (res.ok) {
      refresh(siteId.data)
      revalidatePath('/dashboard/faktury/pravidelne')
    }
    return res
  } catch (err) {
    return failed(err, 'pravidelná faktura')
  }
}

export async function addWorkAction(siteId: unknown, raw: unknown): Promise<SiteResult<{ id: string }>> {
  await requireAuth()
  const id = idSchema.safeParse(siteId)
  if (!id.success) return fail('Web nenalezen.')
  const parsed = workEntrySchema.safeParse(raw)
  if (!parsed.success) return fail(firstIssue(parsed.error))
  try {
    const res = await addWork(id.data, parsed.data)
    if (res.ok) refresh(id.data)
    return res
  } catch (err) {
    return failed(err, 'zápis do deníku')
  }
}

export async function deleteWorkAction(workId: unknown): Promise<SiteResult<{ deleted: DeletedWork }>> {
  await requireAuth()
  const id = idSchema.safeParse(workId)
  if (!id.success) return fail('Záznam nenalezen.')
  try {
    const res = await deleteWork(id.data)
    if (res.ok) refresh(res.deleted.siteId)
    return res
  } catch (err) {
    return failed(err, 'smazání záznamu')
  }
}

const deletedSchema = z.object({
  id: idSchema,
  siteId: idSchema,
  doneOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(WORK_KINDS),
  text: z.string().min(1).max(1000),
  minutes: z.number().int().min(0).max(1440),
  visibleToClient: z.boolean(),
})

export async function restoreWorkAction(entry: unknown): Promise<SiteResult> {
  await requireAuth()
  const parsed = deletedSchema.safeParse(entry)
  if (!parsed.success) return fail('Záznam už vrátit nejde.')
  try {
    const res = await restoreWork(parsed.data)
    if (res.ok) refresh(parsed.data.siteId)
    return res
  } catch (err) {
    return failed(err, 'vrácení záznamu')
  }
}

export async function setWorkVisibilityAction(workId: unknown, siteId: unknown, visible: unknown): Promise<SiteResult> {
  await requireAuth()
  const parsed = z.object({ w: idSchema, s: idSchema, v: z.boolean() }).safeParse({ w: workId, s: siteId, v: visible })
  if (!parsed.success) return fail('Záznam nenalezen.')
  try {
    const res = await setWorkVisibility(parsed.data.w, parsed.data.v)
    if (res.ok) refresh(parsed.data.s)
    return res
  } catch (err) {
    return failed(err, 'viditelnost záznamu')
  }
}

export async function setSiteSmsAction(id: unknown, on: unknown): Promise<SiteResult> {
  await requireAuth()
  const parsed = z.object({ id: idSchema, on: z.boolean() }).safeParse({ id, on })
  if (!parsed.success) return fail('Web nenalezen.')
  try {
    const res = await setSiteSms(parsed.data.id, parsed.data.on)
    if (res.ok) refresh(parsed.data.id)
    return res
  } catch (err) {
    return failed(err, 'SMS při výpadku')
  }
}

// ─── Měsíční zprávy (R-213, SW04) ────────────────────────────────────────────

export async function prepareSiteReportAction(siteId: unknown): Promise<SiteResult<{ id: string }>> {
  await requireAuth()
  const id = idSchema.safeParse(siteId)
  if (!id.success) return fail('Web nenalezen.')
  try {
    const res = await prepareSiteReport(id.data)
    if (res.ok) refresh(id.data)
    return res
  } catch (err) {
    return failed(err, 'Příprava zprávy')
  }
}

export async function saveReportIntroAction(reportId: unknown, siteId: unknown, intro: unknown): Promise<SiteResult> {
  await requireAuth()
  const id = idSchema.safeParse(reportId)
  const site = idSchema.safeParse(siteId)
  const text = z.string().max(2000, 'Úvod je moc dlouhý (nejvýš 2000 znaků).').safeParse(intro)
  if (!id.success || !site.success) return fail('Zpráva nenalezena.')
  if (!text.success) return fail(firstIssue(text.error))
  try {
    const res = await saveReportIntro(id.data, text.data)
    if (res.ok) refresh(site.data)
    return res
  } catch (err) {
    return failed(err, 'Uložení úvodu')
  }
}

export async function refreshReportAction(reportId: unknown, siteId: unknown): Promise<SiteResult> {
  await requireAuth()
  const id = idSchema.safeParse(reportId)
  const site = idSchema.safeParse(siteId)
  if (!id.success || !site.success) return fail('Zpráva nenalezena.')
  try {
    const res = await refreshReportData(id.data)
    if (res.ok) refresh(site.data)
    return res
  } catch (err) {
    return failed(err, 'Načtení čísel')
  }
}

/** Poslat: zapíše komu a pošle po 15 s, pokud nepřijde Zpět. */
export async function sendReportAction(reportId: unknown, siteId: unknown): Promise<SiteResult<{ to: string }>> {
  await requireAuth()
  const id = idSchema.safeParse(reportId)
  const site = idSchema.safeParse(siteId)
  if (!id.success || !site.success) return fail('Zpráva nenalezena.')
  try {
    const marked = await markReportForSend(id.data)
    if (!marked.ok) return marked
    await deferAfterUndo({ kind: 'site_report_send', refId: id.data, delayMs: REPORT_SEND_DELAY_MS })
    refresh(site.data)
    return marked
  } catch (err) {
    return failed(err, 'Odeslání zprávy')
  }
}

/** Zpět u jedné i u hromadného odeslání. */
export async function cancelReportSendAction(reportIds: unknown, siteId?: unknown): Promise<SiteResult<{ stopped: number }>> {
  await requireAuth()
  const ids = z.array(idSchema).min(1).max(200).safeParse(Array.isArray(reportIds) ? reportIds : [reportIds])
  if (!ids.success) return fail('Zpráva nenalezena.')
  try {
    let stopped = 0
    for (const id of ids.data) if ((await cancelReportSend(id)).stopped) stopped += 1
    const site = idSchema.safeParse(siteId)
    refresh(site.success ? site.data : undefined)
    return { ok: true, stopped }
  } catch (err) {
    return failed(err, 'Zastavení zprávy')
  }
}

/** Poslat všechny připravené koncepty za měsíc najednou (jedno Zpět pro všechny). */
export async function sendAllReportsAction(period: unknown): Promise<SiteResult<{ ids: string[] }>> {
  await requireAuth()
  if (!isPeriod(period)) return fail('Neplatný měsíc.')
  try {
    const ids: string[] = []
    for (const id of await readyDraftIds(period)) {
      const marked = await markReportForSend(id)
      if (!marked.ok) continue
      await deferAfterUndo({ kind: 'site_report_send', refId: id, delayMs: REPORT_SEND_DELAY_MS })
      ids.push(id)
    }
    if (ids.length === 0) return fail('Žádná zpráva k odeslání. Zkontrolujte, že weby mají e-mail.')
    refresh()
    return { ok: true, ids }
  } catch (err) {
    return failed(err, 'Hromadné odeslání zpráv')
  }
}

