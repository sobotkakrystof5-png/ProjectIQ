'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { invoiceEmailTemplateSchema } from '@/lib/admin/invoice-email-template'
import { loadReminderSettings, saveReminderSettings, setInvoiceRemindersOff } from '@/lib/admin/invoice-reminders/store'

// Finance › Připomínky (R-194): vypínač, text připomínky a „Nepřipomínat"
// u jedné faktury. Odeslání samo dělá denní cron, odsud nic neodchází.

type ActionResult = { success: true } | { success: false; error: string }

const PATH = '/dashboard/finance'

export async function setInvoiceRemindersEnabled(enabled: boolean): Promise<ActionResult> {
  await requireAuth()
  const parsed = z.boolean().safeParse(enabled)
  if (!parsed.success) return { success: false, error: 'Nastavení se nepodařilo uložit.' }
  const current = await loadReminderSettings()
  const res = await saveReminderSettings({
    enabled: parsed.data,
    template: current.custom ? current.template : null,
  })
  if (!res.ok) return { success: false, error: res.error }
  revalidatePath(PATH)
  return { success: true }
}

/** Text připomínky; `null` vrátí výchozí. */
export async function saveInvoiceReminderTemplate(raw: unknown): Promise<{ error?: string }> {
  await requireAuth()
  const parsed = invoiceEmailTemplateSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Text připomínky nesedí.' }
  const current = await loadReminderSettings()
  const res = await saveReminderSettings({ enabled: current.enabled, template: parsed.data })
  if (!res.ok) return { error: res.error }
  revalidatePath(PATH)
  return {}
}

const toggleInput = z.object({ invoiceId: z.string().uuid(), off: z.boolean() })

export async function setInvoiceReminderOff(invoiceId: string, off: boolean): Promise<ActionResult> {
  await requireAuth()
  const parsed = toggleInput.safeParse({ invoiceId, off })
  if (!parsed.success) return { success: false, error: 'Fakturu jsem nenašel. Obnovte prosím stránku.' }
  const res = await setInvoiceRemindersOff(parsed.data.invoiceId, parsed.data.off)
  if (!res.ok) return { success: false, error: res.error }
  revalidatePath(PATH)
  return { success: true }
}
