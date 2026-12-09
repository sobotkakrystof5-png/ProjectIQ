import { verifiedBookingPostHandler } from '@/lib/web-leads'

// Rezervace 60minutového hovoru s Kryštofem z prvotka.cz. Volá ji server webu
// Prvotky (ne prohlížeč), proto bez CORS a bez OPTIONS. Klíč `x-api-key` =
// PRVOTKA_API_KEY, IP návštěvníka pro limit v `x-visitor-ip`. Termín musí ležet
// ve „Volnu pro klienty" (`lib/web-leads.ts` → verifiedBookingPostHandler).
// Tělo je `bookingSchemaFor('prvotka_web')` z types/booking.ts.

// Meet se zakládá synchronně v Google Kalendáři (až několik volání po 10 s).
export const maxDuration = 30

export const POST = verifiedBookingPostHandler('prvotka')
