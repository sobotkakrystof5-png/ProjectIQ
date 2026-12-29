import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { EditorialRule, VizeonLogo, VizeonRoot, vizeonLink } from '@/components/vizeon/brand'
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
    <VizeonRoot className="px-5 py-8 sm:px-6 sm:py-12">
      <main className="mx-auto max-w-[44rem]">
        <VizeonLogo height={32} />
        <EditorialRule className="mb-10 mt-6 sm:mb-14" />
        <SiteReportView data={report.data} intro={report.intro} heading="h1" />
        <footer className="mt-14 border-t border-vz-line pt-5 text-[15px] leading-[1.6]">
          O váš web se stará Kryštof Sobotka z{' '}
          <a href="https://vizeon.cz" className={vizeonLink}>
            VIZEONu
          </a>
          . Na e-mail se zprávou stačí odpovědět.
        </footer>
      </main>
    </VizeonRoot>
  )
}
