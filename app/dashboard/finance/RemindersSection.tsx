import Link from 'next/link'
import { Card, CardHead } from '@/components/admin/card'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { InvoiceEmailTemplateForm } from '@/components/admin/invoices/email-template-form'
import { RemindersSwitch } from '@/components/admin/invoices/reminders/reminders-switch'
import { ReminderToggle } from '@/components/admin/invoices/reminders/reminder-toggle'
import { formatMoney } from '@/lib/money-currency'
import { DEFAULT_REMINDER_TEMPLATE } from '@/lib/admin/invoice-reminders/model'
import type { RemindersOverview } from '@/lib/admin/invoice-reminders/store'
import { saveInvoiceReminderTemplate } from './reminder-actions'

/**
 * Finance › Připomínky (R-194): připomínka splatnosti faktury den předem.
 * Nahoře vypínač, pod ním nejbližší splatnosti s tím, co se u které stane,
 * odeslané připomínky se stavem doručení a text e-mailu.
 */
export function RemindersSection({ data }: { data: RemindersOverview }) {
  return (
    <div className="flex flex-col gap-6">
      <RemindersSwitch enabled={data.settings.enabled} ready={data.ready} />

      {data.ready && (
        <Card>
          <CardHead
            title="Nejbližší splatnosti"
            hint="Nezaplacené faktury na příštích 60 dní a co se u každé stane."
          />
          {data.upcoming.length === 0 ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-quiet">
                Žádná nezaplacená faktura se splatností v příštích 60 dnech. Až nějakou vystavíte a pošlete
                klientovi, uvidíte tady, kdy mu odejde připomínka.
              </p>
              <Link href="/dashboard/faktury/nova" className={buttonVariants({ variant: 'outline' })}>
                Vystavit fakturu
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-navy-100">
              {data.upcoming.map((row) => (
                <li key={row.invoiceId} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-1.5">
                      <Link
                        href={`/dashboard/faktury/${row.invoiceId}`}
                        className="inline-flex min-h-11 items-center font-semibold text-ink underline-offset-4 hover:underline"
                      >
                        Faktura {row.number}
                      </Link>
                      <span aria-hidden="true" className="hidden text-quiet sm:inline">·</span>
                      <span className="w-full text-quiet sm:w-auto">{row.client}</span>
                    </p>
                    <p className="text-sm text-quiet">
                      <span className="font-num text-ink">{formatMoney(row.amount, row.currency)}</span>
                      {' · splatnost '}
                      <span className="font-num">{row.dueLabel}</span>
                      {row.email ? <span className="[overflow-wrap:anywhere]"> · {row.email}</span> : null}
                    </p>
                    {row.state.hint && <p className="mt-1 text-xs text-quiet">{row.state.hint}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                    <Badge variant={row.state.tone}>{row.state.label}</Badge>
                    {row.canToggle && (
                      <ReminderToggle invoiceId={row.invoiceId} number={row.number} off={row.remindersOff} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {data.ready && data.sent.length > 0 && (
        <Card>
          <CardHead title="Odeslané připomínky a upomínky" hint="Posledních 30, nejnovější nahoře. Upomínku posíláte z detailu faktury po splatnosti." />
          <ul className="divide-y divide-navy-100">
            {data.sent.map((row) => (
              <li key={row.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-1.5">
                    <Link
                      href={`/dashboard/faktury/${row.invoiceId}`}
                      className="inline-flex min-h-11 items-center font-semibold text-ink underline-offset-4 hover:underline"
                    >
                      Faktura {row.number}
                    </Link>
                    <span aria-hidden="true" className="hidden text-quiet sm:inline">·</span>
                      <span className="w-full text-quiet sm:w-auto">{row.client}</span>
                  </p>
                  <p className="text-sm text-quiet">
                    {row.kindLabel}{' · '}
                    <span className="font-num">{row.whenLabel}</span>
                    {row.toEmail ? <span className="[overflow-wrap:anywhere]"> · {row.toEmail}</span> : null}
                    {' · splatnost '}
                    <span className="font-num">{row.dueLabel}</span>
                  </p>
                  {row.state.hint && row.state.tone === 'danger' && (
                    <p className="mt-1 text-xs text-quiet">{row.state.hint}</p>
                  )}
                </div>
                <Badge variant={row.state.tone} className="self-start sm:self-auto">
                  {row.state.label}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHead
          title="Text připomínky"
          hint="Takhle e-mail dorazí klientovi. Údaje z faktury se doplní samy."
        />
        <InvoiceEmailTemplateForm
          initial={data.settings.template}
          defaults={DEFAULT_REMINDER_TEMPLATE}
          onSave={saveInvoiceReminderTemplate}
          submitLabel="Uložit text připomínky"
          savedMessage="Text připomínky uložený"
          attachmentHint="Faktura v PDF jde v příloze."
        />
      </Card>
    </div>
  )
}
