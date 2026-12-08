'use client'

import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'

/** Zkopíruje zadání pro rozbor v Claude (R-184). Nic neposílá, jen schránka. */
export function CopyAnalysisPrompt({ text }: { text: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          toast.success('Rozbor je ve schránce.', { description: 'Vložte ho do Claude a dostanete rozbor s doporučením na další týden.' })
        } catch {
          toast.error('Schránka teď nejde použít. Zkuste to znovu.')
        }
      }}
    >
      <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
      Zkopírovat rozbor pro Claude
    </Button>
  )
}
