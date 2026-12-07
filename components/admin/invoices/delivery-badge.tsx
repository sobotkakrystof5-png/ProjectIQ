import { Check, Clock, MailWarning, Send } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { invoiceDeliveryView } from '@/lib/admin/email-delivery'

/**
 * Štítek doručení faktury e-mailem (R-146, migrace 170): Neodesláno,
 * Odesláno, Doručeno, Zdržuje se, Nedorazila. Stav zapisuje webhook Resendu.
 */
export function InvoiceDeliveryBadge(props: {
  issuedHere: boolean
  cancelled: boolean
  sentAt: string | null
  tracked: boolean
  status: string | null
}) {
  const view = invoiceDeliveryView(props)
  if (!view) return null
  const Icon =
    view.tone === 'danger' ? MailWarning : view.tone === 'signal' ? Clock : view.label === 'Doručeno' ? Check : Send
  return (
    <Badge variant={view.tone} title={view.hint}>
      <Icon size={10} strokeWidth={1.75} aria-hidden />
      {view.label}
    </Badge>
  )
}
