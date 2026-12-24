import { z } from 'zod'

// Potvrzený odběratel newsletteru z vizeon.cz (R-215). Posílá ho server webu, až
// když člověk klikne na odkaz v potvrzovacím e-mailu a potvrdí odběr na stránce.
// Kontrakt je i v repu webu (docs/newsletter.md).

/** Hodiny webu a ZakazIQ se můžou o chvíli lišit, víc už je nesmysl. */
const CLOCK_SKEW_MS = 10 * 60_000

export const newsletterSubscriberSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).email('Neplatný e-mail'),
    website: z.string().trim().max(300).nullish().transform((v) => v || null),
    // Klíč místa na webu. Volný řetězec: nové místo na webu nesmí příjem rozbít.
    source: z.string().regex(/^[a-z0-9-]{1,40}$/, 'Neplatný zdroj'),
    callPromised: z.boolean(),
    consentVersion: z.string().trim().min(1).max(40),
    consentText: z.string().trim().min(1, 'Chybí znění souhlasu').max(2000),
    requestedAt: z.iso.datetime({ offset: true }),
    confirmedAt: z.iso.datetime({ offset: true }),
  })
  .refine((d) => Date.parse(d.confirmedAt) >= Date.parse(d.requestedAt), 'Potvrzení je dřív než přihlášení')
  .refine((d) => Date.parse(d.confirmedAt) <= Date.now() + CLOCK_SKEW_MS, 'Potvrzení je v budoucnosti')

export type NewsletterSubscriberInput = z.infer<typeof newsletterSubscriberSchema>
