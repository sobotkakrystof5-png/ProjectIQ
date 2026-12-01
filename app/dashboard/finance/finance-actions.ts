'use server'

import { sql } from '@/lib/db'
import { revalidatePath } from 'next/cache'
import { requireAuth } from '@/lib/auth'
import { generateRecurringCashFlowTransactionsInternal, generateRecurringCostTransactionsInternal } from '@/lib/recurring-transactions'
import { type RecurringFrequency, type TransactionType } from '@/lib/admin/finance-queries'

// Skutečné příjmy/výdaje za daný měsíc a měsíc předchozí (vč. vygenerovaných opakovaných položek), pro porovnání meziměsíční změny.

// Skutečné příjmy/výdaje úplně za celou dobu (bez ohledu na měsíc/rok) — pro "Celkově" pohled v Co kdyby analýze.

export async function createTransaction(data: {
  amount: number
  type: TransactionType
  category: string
  note?: string
  area?: string | null
  date: string
  /** Přiznaný příjem (fakturováno na IČO). U výdajů nedává smysl a ukládá se jako false. */
  declared?: boolean
}): Promise<{ error?: string }> {
  try {
    await requireAuth()

    if (!data.amount || data.amount <= 0) return { error: 'Neplatná částka' }
    if (!['income', 'expense'].includes(data.type)) return { error: 'Neplatný typ' }
    if (!data.category?.trim()) return { error: 'Kategorie je povinná' }
    if (!data.date) return { error: 'Datum je povinné' }

    const declared = data.type === 'income' && data.declared === true

    const rows = await sql`
      INSERT INTO finance_transactions (amount, type, category, note, area, date, user_id, declared)
      VALUES (
        ${data.amount},
        ${data.type},
        ${data.category},
        ${data.note?.trim() || null},
        ${data.area || null},
        ${data.date},
        NULL,
        ${declared}
      )
      RETURNING id::text AS id
    `

    // Byznys výdaj → automaticky přidat do nákladů
    if (data.type === 'expense' && data.area === 'byznys') {
      const transactionId = (rows[0] as { id: string }).id
      const name = data.note?.trim() || data.category
      await sql`
        INSERT INTO costs (name, amount, cost_type, category, description, source_finance_transaction_id)
        VALUES (
          ${name},
          ${data.amount},
          'one_time',
          'byznys',
          ${data.note?.trim() || null},
          ${transactionId}::uuid
        )
      `
      revalidatePath('/dashboard/naklady')
      revalidatePath('/dashboard/profil')
    }

    revalidatePath('/dashboard/finance')
    return {}
  } catch {
    return { error: 'Nepodařilo se uložit transakci' }
  }
}

/**
 * Přeřadí existující příjem mezi liniemi. Bez tohohle by se historická data
 * (která migrace 054 schválně nechala jako nepřiznaná) nedala označit vůbec.
 *
 * U příjmu ze zakázky je zdrojem pravdy checkbox „fakturováno na IČO" —
 * ruční přeřazení tady přežije jen do nejbližší úpravy té zakázky.
 */
export async function setTransactionDeclared(id: string, declared: boolean): Promise<void> {
  await requireAuth()
  await sql`
    UPDATE finance_transactions
    SET declared = ${declared}
    WHERE id = ${id} AND user_id IS NULL AND type = 'income'
  `
  revalidatePath('/dashboard/finance')
}

export async function deleteTransaction(id: string): Promise<void> {
  await requireAuth()
  // Smazat provázaný náklad — ať transakce vznikla z nákladu (jednorázový cost → transakce),
  // nebo z ní náklad vznikl (byznys výdaj → cost). Oba směry musí zmizet spolu, je to jeden celek.
  await sql`
    DELETE FROM costs
    WHERE source_finance_transaction_id = ${id}::uuid
       OR (cost_type = 'one_time' AND id = (SELECT source_cost_id FROM finance_transactions WHERE id = ${id}::uuid))
  `
  await sql`DELETE FROM finance_transactions WHERE id = ${id} AND user_id IS NULL`
  revalidatePath('/dashboard/finance')
  revalidatePath('/dashboard/naklady')
  revalidatePath('/dashboard/profil')
}

// --- Recurring cash flow ---

export async function createRecurringCashFlow(data: {
  type: TransactionType
  amount: number
  frequency: RecurringFrequency
  area?: string | null
  category: string
  description?: string
}): Promise<{ error?: string }> {
  try {
    await requireAuth()
    if (!data.amount || data.amount <= 0) return { error: 'Neplatná částka' }
    if (!data.category?.trim()) return { error: 'Kategorie je povinná' }

    await sql`
      INSERT INTO recurring_cash_flow (type, amount, frequency, area, category, description)
      VALUES (
        ${data.type},
        ${data.amount},
        ${data.frequency},
        ${data.area || null},
        ${data.category},
        ${data.description?.trim() || null}
      )
    `

    revalidatePath('/dashboard/finance')
    return {}
  } catch {
    return { error: 'Nepodařilo se uložit opakovanou transakci' }
  }
}

export async function deleteRecurringCashFlow(id: string): Promise<void> {
  await requireAuth()
  // CASCADE na source_recurring_cash_flow_id → smaže všechny generované transakce
  await sql`DELETE FROM recurring_cash_flow WHERE id = ${id}`
  revalidatePath('/dashboard/finance')
}

/**
 * Doplní chybějící opakované transakce (fixní náklady i cash-flow šablony)
 * za aktuální měsíc a rok. Idempotentní — `ON CONFLICT DO NOTHING`.
 *
 * Od AD08 je to **jediná ruční cesta**: render stránky Finance už nezapisuje,
 * běžně to dělá denní cron `/api/cron/send-reminders`. Tlačítko zůstává pro
 * případ, že cron neproběhl, nebo se šablona přidala dnes.
 */
export async function generateRecurringTransactions(): Promise<void> {
  await requireAuth()
  await Promise.all([
    generateRecurringCostTransactionsInternal(),
    generateRecurringCashFlowTransactionsInternal(),
  ])
  revalidatePath('/dashboard/finance')
}

// --- Podnikání: dvě linie příjmů (přiznané / nepřiznané) ---
//
// „Přiznané" = fakturováno na IČO, jde do daňového přiznání. Nemá to nic
// společného s DPH (neplátce). Linie visí na `finance_transactions.declared`,
// ne na existenci faktury — jinak by se nepřiznaný příjem nedal evidovat
// vůbec (viz migrace 054).
//
// Rok se bere podle `date`, tedy podle dne, kdy peníze dorazily. Daňová
// evidence jede na hotovostním principu, vystavení faktury tu nehraje roli.

