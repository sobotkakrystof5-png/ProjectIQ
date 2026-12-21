'use client'

import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'

/** Řádek s textem ke zkopírování (značky odkazu, adresa webhooku). Text je vidět celý, tlačítko ho dá do schránky. */
export function CopyTextRow({ text, label, done }: { text: string; label: string; done: string }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <code className="min-w-0 flex-1 break-all rounded-chip border border-navy-100 bg-navy-50 px-3 py-2.5 font-num text-xs text-ink dark:bg-navy-900">
        {text}
      </code>
      <Button
        type="button"
        variant="outline"
        className="shrink-0"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            toast.success(done)
          } catch {
            toast.error('Schránka teď nejde použít. Označte text a zkopírujte ho ručně.')
          }
        }}
      >
        <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </Button>
    </div>
  )
}
