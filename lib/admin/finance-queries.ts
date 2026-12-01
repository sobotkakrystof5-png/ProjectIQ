import 'server-only'
import { sql } from '@/lib/db'
import { adminDb, q } from '@/lib/admin/db'
import { toForeignTotals, withLedger, type ForeignTotal } from '@/lib/admin/ledger'
import { remainingSql } from '@/lib/admin/project-payments'
import { requireAuth } from '@/lib/auth'

export type TransactionType = 'income' | 'expense'

export type RecurringFrequency = 'monthly' | 'annual'

export interface FinanceTransaction {
  id: string
  amount: number
  type: TransactionType
  category: string
  note: string | null
  area: string | null
  date: string
  /** Příjem fakturovaný na IČO — vstupuje do daňového základu (migrace 054) */
  declared: boolean
  /** Měna řádku (migrace 109). Součty jedou po měnách, nikdy přes ně (R-048). */
  currency: string
  created_at: string
}

export interface RecurringCashFlow {
  id: string
  type: TransactionType
  amount: number
  frequency: RecurringFrequency
  area: string | null
  category: string
  description: string | null
  created_at: string
}

export interface MonthlyAggregate {
  month: string // 'yyyy-MM'
  income: number
  expense: number
}

export async function getTransactions(month: string): Promise<FinanceTransaction[]> {
  await requireAuth()
  const [rows] = await withLedger((L) => adminDb.batch([
    {
      text: `
        SELECT
          id::text,
          amount::float AS amount,
          type,
          category,
          note,
          area,
          date::text,
          declared,
          ${L.currency()} AS currency,
          created_at::text
        FROM finance_transactions
        WHERE user_id IS NULL
          AND to_char(date, 'YYYY-MM') = $1
          AND source_recurring_cash_flow_id IS NULL
        ORDER BY date DESC, created_at DESC
      `,
      params: [month],
    },
  ]))
  return rows as unknown as FinanceTransaction[]
}

export async function getMonthlyAggregates(): Promise<MonthlyAggregate[]> {
  await requireAuth()

  const months: MonthlyAggregate[] = []
  const now = new Date()
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const yyyy = d.getFullYear()
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    months.push({ month: `${yyyy}-${mm}`, income: 0, expense: 0 })
  }

  // Jen koruny. Cizí měna se nikdy nepřičítá ke korunám (R-048, migrace 109) —
  // příjem v eurech je vidět ve Financích › Podnikání jako vlastní řádek.
  const [rows] = await withLedger((L) => adminDb.batch([
    {
      text: `
        SELECT
          to_char(date, 'YYYY-MM') AS month,
          type,
          SUM(amount)::float AS total
        FROM finance_transactions
        WHERE user_id IS NULL
          AND ${L.czkOnly()}
          AND date >= DATE_TRUNC('month', CURRENT_DATE - INTERVAL '5 months')
        GROUP BY 1, 2
        ORDER BY 1
      `,
      params: [],
    },
  ]))

  for (const row of rows as any[]) {
    const m = months.find(x => x.month === row.month)
    if (!m) continue
    if (row.type === 'income') m.income = row.total
    else m.expense = row.total
  }

  return months
}

export interface MonthSummary {
  month: string
  prevMonth: string
  income: number
  expense: number
  net: number
  prevIncome: number
  prevExpense: number
  prevNet: number
}

export async function getMonthSummary(month: string): Promise<MonthSummary> {
  await requireAuth()

  const [y, m] = month.split('-').map(Number)
  const prevDate = new Date(y, m - 2, 1)
  const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`

  const [rows] = await withLedger((L) => adminDb.batch([
    {
      text: `
        SELECT
          to_char(date, 'YYYY-MM') AS month,
          type,
          SUM(amount)::float AS total
        FROM finance_transactions
        WHERE user_id IS NULL
          AND ${L.czkOnly()}
          AND to_char(date, 'YYYY-MM') IN ($1, $2)
        GROUP BY 1, 2
      `,
      params: [month, prevMonth],
    },
  ]))

  let income = 0, expense = 0, prevIncome = 0, prevExpense = 0
  for (const row of rows as { month: string; type: TransactionType; total: number }[]) {
    const isCurrent = row.month === month
    if (row.type === 'income') {
      if (isCurrent) income = row.total
      else prevIncome = row.total
    } else {
      if (isCurrent) expense = row.total
      else prevExpense = row.total
    }
  }

  return {
    month,
    prevMonth,
    income,
    expense,
    net: income - expense,
    prevIncome,
    prevExpense,
    prevNet: prevIncome - prevExpense,
  }
}

export interface AllTimeSummary {
  income: number
  expense: number
  net: number
}

export async function getAllTimeSummary(): Promise<AllTimeSummary> {
  await requireAuth()

  const [rows] = await withLedger((L) => adminDb.batch([
    {
      text: `
        SELECT type, SUM(amount)::float AS total
        FROM finance_transactions
        WHERE user_id IS NULL AND ${L.czkOnly()}
        GROUP BY type
      `,
      params: [],
    },
  ]))

  let income = 0, expense = 0
  for (const row of rows as { type: TransactionType; total: number }[]) {
    if (row.type === 'income') income = row.total
    else expense = row.total
  }

  return { income, expense, net: income - expense }
}

export type FinanceHealth = 'good' | 'warning' | 'bad'

export interface FinanceHealthOverview {
  income12m: number
  expense12m: number
  savings12m: number
  savingsRate: number
  health: FinanceHealth
  trend: MonthlyAggregate[]
}

export async function getFinanceHealthOverview(): Promise<FinanceHealthOverview> {
  await requireAuth()

  const [[rows], trend] = await Promise.all([
    withLedger((L) => adminDb.batch([
      {
        text: `
          SELECT
            type,
            SUM(amount)::float AS total
          FROM finance_transactions
          WHERE user_id IS NULL
            AND ${L.czkOnly()}
            AND date >= CURRENT_DATE - INTERVAL '12 months'
          GROUP BY type
        `,
        params: [],
      },
    ])),
    getMonthlyAggregates(),
  ])

  let income12m = 0
  let expense12m = 0
  for (const row of rows as { type: TransactionType; total: number }[]) {
    if (row.type === 'income') income12m = row.total
    else expense12m = row.total
  }

  const savings12m = income12m - expense12m
  const savingsRate = income12m > 0 ? (savings12m / income12m) * 100 : 0
  const health: FinanceHealth = savingsRate < 0 ? 'bad' : savingsRate >= 20 ? 'good' : 'warning'

  return { income12m, expense12m, savings12m, savingsRate, health, trend }
}

export async function getRecurringCashFlow(): Promise<RecurringCashFlow[]> {
  await requireAuth()
  const rows = await sql`
    SELECT
      id::text,
      type,
      amount::float AS amount,
      frequency,
      area,
      category,
      description,
      created_at::text
    FROM recurring_cash_flow
    ORDER BY created_at DESC
  `
  return rows as RecurringCashFlow[]
}

export interface IncomeLine {
  income: number
  transactionCount: number
  /** Kolik různých zakázek se na příjmu podílelo (transakce bez zakázky se nepočítají) */
  projectCount: number
  /**
   * Nezaplacené zakázky téhle linie — očekávaný, ale zatím nedoručený příjem.
   * Napříč roky, ne za vybraný rok: dokud peníze nedorazí, nepatří žádnému.
   */
  outstanding: number
  /** Kolik z příjmů za rok byly zálohy (vlastní záloha zakázky i zálohy z Podnikání). */
  deposits: number
}

export interface BusinessIncomeSummary {
  year: number
  /** Roky, ve kterých nějaký příjem existuje (vždy včetně letošního) */
  availableYears: number[]
  declared: IncomeLine
  undeclared: IncomeLine
  /** Součet obou linií — musí sedět na celkový příjem za rok, v korunách */
  total: number
  /**
   * Příjmy v cizí měně za tentýž rok. Stojí **vedle** korun, ne v nich:
   * bez uloženého kurzu by jakýkoli součet přes měny byl vymyšlené číslo
   * (R-048). Do daňového základu proto nevstupují a kalkulačka to říká.
   */
  foreign: ForeignTotal[]
}

const EMPTY_LINE: IncomeLine = { income: 0, transactionCount: 0, projectCount: 0, outstanding: 0, deposits: 0 }

export async function getBusinessIncome(year: number): Promise<BusinessIncomeSummary> {
  await requireAuth()

  // Čtyři dotazy jedním požadavkem (AD06). Linie se počítají **jen
  // z korun** — eurová faktura se do daňového základu nesmí připočíst
  // nepřepočtená (AD13, migrace 109). Cizí měny jdou vedle, vlastním dotazem.
  const [incomeRows, outstandingRows, yearRows, foreignRows] = await withLedger((L) =>
    adminDb.batch([
      {
        text: `
          SELECT
            declared,
            SUM(amount)::float AS income,
            COUNT(*)::int AS transaction_count,
            -- Po migraci 106 (AD11) visí každý příjem z Dokončených na zakázce,
            -- takže druhá větev COALESCE zmizela.
            COUNT(DISTINCT source_project_id::text)::int AS project_count,
            -- Zálohy: vlastní záloha zakázky i zálohy zapsané z Podnikání (R-110).
            COALESCE(SUM(amount) FILTER (WHERE deposit_transaction), 0)::float AS deposits
          FROM finance_transactions
          WHERE user_id IS NULL
            AND type = 'income'
            AND ${L.czkOnly()}
            AND EXTRACT(YEAR FROM date) = $1
          GROUP BY declared
        `,
        params: [year],
      },
      // Zbývá doplatit = cena − vlastní záloha − zálohy zapsané z Podnikání
      // (R-110, `remainingSql`). Zakázky obou byznysů dohromady: je to jedno
      // IČO a jedno daňové přiznání.
      {
        text: `
          SELECT
            p.invoiced_on_ico AS declared,
            SUM(${remainingSql('p')})::float AS outstanding
          FROM projects p
          WHERE p.paid = false
            AND p.price IS NOT NULL
            AND p.price > 0
          GROUP BY p.invoiced_on_ico
        `,
        params: [],
      },
      q`
        SELECT DISTINCT EXTRACT(YEAR FROM date)::int AS year
        FROM finance_transactions
        WHERE user_id IS NULL AND type = 'income'
        ORDER BY year DESC
      `,
      {
        text: `
          SELECT ${L.currency()} AS currency, SUM(amount)::float AS amount, COUNT(*)::int AS count
          FROM finance_transactions
          WHERE user_id IS NULL
            AND type = 'income'
            AND NOT (${L.czkOnly()})
            AND EXTRACT(YEAR FROM date) = $1
          GROUP BY 1
        `,
        params: [year],
      },
    ]),
  )

  const lines: Record<'true' | 'false', IncomeLine> = {
    true: { ...EMPTY_LINE },
    false: { ...EMPTY_LINE },
  }

  for (const row of incomeRows as { declared: boolean; income: number; transaction_count: number; project_count: number; deposits: number }[]) {
    const key = row.declared ? 'true' : 'false'
    lines[key].income = row.income
    lines[key].transactionCount = row.transaction_count
    lines[key].projectCount = row.project_count
    lines[key].deposits = Number(row.deposits ?? 0)
  }

  for (const row of outstandingRows as { declared: boolean; outstanding: number }[]) {
    lines[row.declared ? 'true' : 'false'].outstanding = row.outstanding
  }

  const currentYear = new Date().getFullYear()
  const years = (yearRows as { year: number }[]).map(r => r.year)
  const availableYears = Array.from(new Set([currentYear, year, ...years])).sort((a, b) => b - a)

  return {
    year,
    availableYears,
    declared: lines.true,
    undeclared: lines.false,
    total: lines.true.income + lines.false.income,
    foreign: toForeignTotals((foreignRows ?? []) as { currency: unknown; amount: unknown; count: unknown }[]),
  }
}
