import { bookingSlotsGetHandler } from '@/lib/web-leads'

// Volné začátky 60minutových hovorů pro rezervační kalendář prvotka.cz
// (`?days=1–60`, výchozí 28). Volá server webu Prvotky s `x-api-key` =
// PRVOTKA_API_KEY; bez CORS. Odpověď se necachuje (`Cache-Control: no-store`).
export const dynamic = 'force-dynamic'

export const GET = bookingSlotsGetHandler('prvotka')
