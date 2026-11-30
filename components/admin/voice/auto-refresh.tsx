'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/**
 * Obnoví stránku, dokud se shrnutí schůzky připravuje na pozadí
 * (`meeting-auto.ts`). Nejvýš 10 minut, pak přestane (server mezitím
 * `summaryPending` vypne sám).
 */
export function MeetingAutoRefresh({ every = 8000 }: { every?: number }) {
  const router = useRouter()
  useEffect(() => {
    let left = Math.ceil(600_000 / every)
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      left -= 1
      if (left <= 0) window.clearInterval(timer)
      router.refresh()
    }, every)
    return () => window.clearInterval(timer)
  }, [router, every])
  return null
}
