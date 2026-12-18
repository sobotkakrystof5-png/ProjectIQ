import { verifiedBookingPostHandler } from '@/lib/web-leads'

// Rezervace 30minutového hovoru s Kryštofem z nového vizeon.cz (R-194). Volá
// ji server webu (ne prohlížeč), proto bez CORS a bez OPTIONS. Klíč `x-api-key`
// = VIZEON_API_KEY, IP návštěvníka pro limit v `x-visitor-ip`. Termín musí
// ležet ve „Volnu pro klienty" (`lib/web-leads.ts` → verifiedBookingPostHandler).
// Tělo je `bookingSchemaFor('vizeon_web')` z types/booking.ts. Původní
// /api/public/booking (termín bez ověření volna) zůstává beze změny.

// Meet se zakládá synchronně v Google Kalendáři (až několik volání po 10 s).
export const maxDuration = 30

export const POST = verifiedBookingPostHandler('vizeon')
