'use client'

import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Vytiskne stránku (podklady ke schůzce). Při tisku se samo schová. */
export function PrintButton({ label = 'Vytisknout' }: { label?: string }) {
  return (
    <Button type="button" variant="outline" className="min-h-11 print:hidden" onClick={() => window.print()}>
      <Printer size={16} strokeWidth={1.5} aria-hidden="true" />
      {label}
    </Button>
  )
}
