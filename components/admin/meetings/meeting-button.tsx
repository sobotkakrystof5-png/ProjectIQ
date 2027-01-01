'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MeetingDialog } from '@/components/admin/meetings/meeting-dialog-lazy'
import type { MeetingFormInitial } from '@/components/admin/meetings/meeting-form'
import type { MeetingContext } from '@/lib/admin/meetings/entry'

/**
 * Tlačítko „Domluvit schůzku" (R-177): otevře jeden formulář schůzky
 * předvyplněný kontaktem. Karta kontaktu, Hovory a další místa ho sdílí.
 */
export function MeetingButton({
  context,
  initial,
  variant = 'outline',
  label = 'Domluvit schůzku',
  className,
}: {
  context: MeetingContext
  initial?: MeetingFormInitial
  variant?: 'primary' | 'outline'
  label?: string
  className?: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" variant={variant} onClick={() => setOpen(true)} className={className}>
        <Video size={15} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </Button>
      <MeetingDialog
        open={open}
        onOpenChange={setOpen}
        context={context}
        initial={initial}
        onDone={() => router.refresh()}
        onReload={() => router.refresh()}
      />
    </>
  )
}
