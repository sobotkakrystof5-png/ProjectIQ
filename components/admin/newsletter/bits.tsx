import Link from 'next/link'
import { cn } from '@/lib/utils'

/** Dlaždice s jedním číslem. */
export function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-chip border border-navy-100 bg-surface px-4 py-3">
      <p className="text-xs text-quiet">{label}</p>
      <p className="mt-1 font-num text-xl font-semibold text-ink">{value}</p>
      {hint && <p className="text-xs text-quiet">{hint}</p>}
    </div>
  )
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="-my-2 inline-flex min-h-11 w-fit items-center text-sm font-medium text-navy-700 hover:underline dark:text-navy-200">
      {children}
    </Link>
  )
}

export const czDay = (iso: string): string =>
  new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(iso))

/** Člověk v seznamu: e-mail vede na jeho detail, pod ním web. */
export function PersonLink({ id, email, website, className }: { id: string; email: string; website: string | null; className?: string }) {
  return (
    <span className={cn('block min-w-0', className)}>
      <Link href={`/dashboard/newsletter/${id}`} className="block font-medium break-all text-ink hover:underline">
        {email}
      </Link>
      <span className="block text-xs break-all text-quiet">{website ?? 'web neuvedl'}</span>
    </span>
  )
}
