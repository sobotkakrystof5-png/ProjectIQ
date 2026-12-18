import { bookingSlotsGetHandler } from '@/lib/web-leads'

// Volné začátky 30minutových hovorů pro rezervační kalendář vizeon.cz
// (`?days=1–60`, výchozí 28; R-203). Volá server webu s `x-api-key` =
// VIZEON_API_KEY; bez CORS. Odpověď se necachuje (`Cache-Control: no-store`).
export const dynamic = 'force-dynamic'

export const GET = bookingSlotsGetHandler('vizeon')
