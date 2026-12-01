import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { publicToken } from '@/lib/public-token'
import { loadPublicMeeting } from '@/lib/admin/attendance'
import { MeetingAttendance } from '@/components/meeting/meeting-attendance'

/**
 * Potvrzení účasti na schůzce (Z7, R-174). Bez přihlášení, přístup jen přes
 * odkaz z pozvánky nebo připomínky. Po přesunu schůzky starý odkaz neplatí
 * (404). Vyhledávače sem nesmí (`X-Robots-Tag` v next.config.mjs i meta značka).
 */

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Schůzka s Kryštofem Sobotkou',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function MeetingPage(props: { params: Promise<{ token: string }> }) {
  const { token: raw } = await props.params
  const token = publicToken(raw)
  if (token === null) notFound()
  const meeting = await loadPublicMeeting(token)
  if (meeting === null) notFound()
  return <MeetingAttendance token={token} meeting={meeting} />
}
