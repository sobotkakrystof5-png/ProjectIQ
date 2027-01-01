'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { Sparkles } from 'lucide-react'
import { onAssistantOpen } from '@/lib/admin/assistant-open'
import { cn } from '@/lib/utils'

// Panel visí v kostře každé obrazovky, ale většina návštěv ho neotevře.
// V prvním stažení je jen tlačítko, chat se stáhne s prvním otevřením (R-224).
const AssistantPanel = dynamic(() => import('./assistant-panel').then((mod) => mod.AssistantPanel), { ssr: false })

/** `text` = věta z ⌘K (nový chat), `null` = tlačítko. `n` odliší dvě stejná otevření. */
export type AssistantRequest = { text: string | null; n: number }

export function AssistantLauncher() {
  const pathname = usePathname()
  const [request, setRequest] = useState<AssistantRequest | null>(null)
  const open = (text: string | null) => setRequest((prev) => ({ text, n: (prev?.n ?? 0) + 1 }))

  useEffect(() => onAssistantOpen(({ text }) => open(text)), [])

  return (
    <>
      <button
        type="button"
        onClick={() => open(null)}
        aria-label="Otevřít asistenta"
        title="Asistent"
        className={cn(
          'fixed bottom-20 right-4 z-30 h-14 w-14 items-center justify-center rounded-full bg-navy-700 text-white shadow-lg transition-transform hover:bg-navy-800 active:scale-95 lg:bottom-6 lg:right-6',
          // Ve Zprávách je na telefonu dole pole pro psaní a tlačítko by zakrylo
          // „Poslat ke schválení" i odeslání. Asistent jde dál otevřít z hledání.
          pathname?.startsWith('/dashboard/zpravy') ? 'hidden lg:flex' : 'flex',
        )}
      >
        <Sparkles size={22} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {request && <AssistantPanel request={request} />}
    </>
  )
}
