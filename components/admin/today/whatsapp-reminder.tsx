'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { MessageCircle } from 'lucide-react'
import { WhatsappCompose } from '@/components/admin/meetings/whatsapp-compose'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { TodayWhatsapp } from '@/lib/admin-today'

/**
 * „Připomenout" u schůzky na Dnes (R-208, R-209): okno s hotovou připomínkou.
 * S WhatsApp API ji pošle po kliknutí, bez něj ji otevře ve WhatsAppu.
 */
export function WhatsappReminderButton({ data, label, api }: { data: TodayWhatsapp; label: string; api: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Připomenout přes WhatsApp: ${label}`}
        title="Připomenout přes WhatsApp"
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold text-navy-700 transition-colors hover:bg-navy-50"
      >
        <MessageCircle size={16} strokeWidth={1.5} aria-hidden="true" />
        <span className="hidden sm:inline">Připomenout</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base leading-tight">Připomínka přes WhatsApp</DialogTitle>
            <DialogDescription>{label}</DialogDescription>
          </DialogHeader>
          {open && (
            <WhatsappCompose
              eventId={data.eventId}
              guestId={data.guestId}
              phone={data.phone}
              name={data.name}
              meeting={{ startsAt: data.startsAt, meetUrl: data.meetUrl }}
              api={api}
              initialKind={data.kind}
              kinds={['h24', 'soon']}
              startOpen
              onClose={() => setOpen(false)}
              onSent={() => {
                setOpen(false)
                router.refresh()
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
