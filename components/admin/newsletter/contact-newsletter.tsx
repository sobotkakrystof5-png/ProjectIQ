import Link from 'next/link'
import { czDay } from '@/components/admin/newsletter/bits'
import { plainLink } from '@/lib/admin/newsletter/analytics'
import type { ContactNewsletter } from '@/lib/admin/newsletter/sends'

/** Karta kontaktu › Newsletter (R-217): odebírá ho a co ho v něm zajímá. Dobrý začátek hovoru. */
export function ContactNewsletterCard({ data }: { data: ContactNewsletter }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-ink">Newsletter</h2>
      <Link
        href={`/dashboard/newsletter/${data.id}`}
        className="rounded-box border border-navy-100 bg-surface px-4 py-3 transition-colors hover:bg-navy-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="block text-sm font-medium text-ink">
          {data.unsubscribedAt ? `Odhlášený od ${czDay(data.unsubscribedAt)}` : `Odebírá od ${czDay(data.since)}`}
        </span>
        <span className="block text-xs break-all text-quiet">
          {data.clicked > 0
            ? `Klikl v ${data.clicked} z ${data.opened} otevřených e-mailů${data.lastUrl ? `, naposled ${plainLink(data.lastUrl)}` : ''}`
            : data.opened > 0
              ? `Otevřel ${data.opened}, zatím na nic neklikl`
              : 'Zatím nic neotevřel'}
        </span>
      </Link>
    </section>
  )
}
