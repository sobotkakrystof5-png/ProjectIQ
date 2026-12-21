'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { deleteDemoAdsAction, loadDemoAdsAction, syncAdsNowAction, type AdsActionResult } from '@/app/ads-actions'

/** Tlačítka Reklam (R-206, RK01): ukázková data a ruční synchronizace. */

function useAdsAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const run = (action: () => Promise<AdsActionResult>) =>
    start(async () => {
      const result = await action()
      if (result.ok) {
        toast.success(result.message)
        router.refresh()
      } else toast.error(result.error)
    })
  return { pending, run }
}

export function LoadDemoAdsButton({ variant = 'primary' }: { variant?: 'primary' | 'inverse' }) {
  const { pending, run } = useAdsAction()
  return (
    <Button variant={variant} disabled={pending} onClick={() => run(loadDemoAdsAction)}>
      {pending ? 'Načítám…' : 'Načíst ukázková data'}
    </Button>
  )
}

export function DeleteDemoAdsButton() {
  const { pending, run } = useAdsAction()
  return (
    <Button variant="ghost" disabled={pending} onClick={() => run(deleteDemoAdsAction)}>
      {pending ? 'Mažu…' : 'Smazat ukázková data'}
    </Button>
  )
}

export function SyncAdsButton({ lastSyncedLabel }: { lastSyncedLabel: string | null }) {
  const { pending, run } = useAdsAction()
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Button variant="outline" disabled={pending} onClick={() => run(syncAdsNowAction)}>
        <RefreshCw size={16} strokeWidth={1.5} className={pending ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />
        {pending ? 'Synchronizuji…' : 'Synchronizovat teď'}
      </Button>
      {lastSyncedLabel && <span className="text-xs text-quiet">{lastSyncedLabel}</span>}
    </div>
  )
}
