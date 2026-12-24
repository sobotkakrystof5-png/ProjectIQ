import 'server-only'
import { sendBrandedEmail } from '@/lib/email'
import { adminEmail } from '@/lib/lead-origins'
import { createNotification } from '@/lib/notifications'
import { appBaseUrl } from '@/lib/utils'
import type { NewsletterSubscriberInput } from '@/types/newsletter-subscriber'
import { sourceLabel } from './model'
import type { SaveResult } from './store'

const LIST = '/dashboard/newsletter'

/**
 * Upozornění na nového odběratele (R-215): zvonek vždy, e-mail jen když má
 * slíbený hovor a je potřeba se mu ozvat. Do zvonku schválně bez e-mailu
 * člověka, výmaz odběratele by upozornění nenašel. Nikdy nevyhazuje.
 */
export async function announceSubscriber(input: NewsletterSubscriberInput, saved: SaveResult): Promise<void> {
  if (saved.state === 'known' && !saved.callNew) return
  const from = sourceLabel(input.source)
  await createNotification({
    type: 'newsletter_subscriber',
    title: saved.state === 'returned' ? 'Odběratel newsletteru se vrátil' : 'Nový odběratel newsletteru',
    body: saved.callNew ? `Má slíbený hovor, domluvte mu termín. Odkud: ${from}.` : `Odkud: ${from}.`,
    link: saved.callNew ? `${LIST}?pohled=hovor` : LIST,
  })
  const to = adminEmail()
  if (!saved.callNew || !to) return
  try {
    await sendBrandedEmail({
      to,
      subject: 'Nový odběratel newsletteru, domluvte hovor',
      heading: 'Nový odběratel newsletteru',
      intro: 'Patří mezi prvních 30, má slíbených 20 minut hovoru o svém webu. Termín s ním domluvíte v ZakazIQ jedním tlačítkem.',
      fields: [
        { label: 'E-mail', value: input.email },
        { label: 'Web', value: input.website ?? 'neuvedl' },
        { label: 'Odkud', value: from },
      ],
      ctas: [{ label: 'Domluvit hovor', href: `${appBaseUrl()}${LIST}?pohled=hovor`, primary: true }],
    })
  } catch (err) {
    console.error('[newsletter] e-mail o odběrateli neodešel:', err instanceof Error ? err.name : 'unknown')
  }
}
