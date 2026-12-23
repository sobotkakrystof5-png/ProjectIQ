'use client'

import { useEffect, useRef } from 'react'

/** Otevřená stránka Upozornění jednou zapíše „přečteno" (odznak v menu zmizí při dalším kliknutí). */
export function MarkTeamNotificationsRead({ action, pending }: { action: () => Promise<void>; pending: boolean }) {
  const done = useRef(false)
  useEffect(() => {
    if (!pending || done.current) return
    done.current = true
    void action()
  }, [action, pending])
  return null
}
