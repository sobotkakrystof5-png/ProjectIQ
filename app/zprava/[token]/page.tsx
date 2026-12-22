import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Logo } from '@/components/ws/brand'
import { SiteReportView } from '@/components/sites/site-report-view'
import { loadPublicReport } from '@/lib/admin/sites/reports'

/**
 * Měsíční zpráva o webu pro klienta bez prostoru (R-213, SW04). Bez přihlášení,
 * přístup jen přes odkaz z e-mailu. V databázi je jen otisk tokenu; koncept
 * a web s ukončenou správou vrací 404. Vyhledávače sem nesmí (`X-Robots-Tag`
 * v next.config.mjs i meta značka).
 */

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Zpráva o webu',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function SiteReportPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params
  const report = await loadPublicReport(typeof token === 'string' ? token : '')
  if (report === null) notFound()
  return (
    <main className="min-h-screen bg-ground px-4 py-10 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <SiteReportView data={report.data} intro={report.intro} heading="h1" />
        <footer className="mt-10 flex items-center gap-3 border-t border-navy-100 pt-5 text-xs text-quiet">
          <Logo size={20} />
          <span>Správu webu dělá Kryštof Sobotka. Na e-mail se zprávou stačí odpovědět.</span>
        </footer>
      </div>
    </main>
  )
}
