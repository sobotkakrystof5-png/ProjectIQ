import { PHOTOS_FIELD, VISIT_STAGES } from './common'
import type { IndustryKey, IndustryTemplate, TemplateField, TemplateSegments } from './types'

// Obory péče o tělo (R-168): všichni pracují přímo na zákazníkovi, na objednávku,
// v časových blocích a zákazníci se vracejí. Proto všude kalendář, připomínky
// a stavy návštěvy. Délky služeb jsou jen výchozí, ceny si byznys zadá sám (B10).
// Kolonky o zdravotním stavu záměrně nejsou: jde o zvláštní kategorii údajů
// (čl. 9 GDPR) a sbírat je přes formulář na webu chce samostatné rozhodnutí.

function visitTemplate(
  key: IndustryKey,
  label: string,
  services: [name: string, durationMin: number][],
  segments: TemplateSegments,
  extra: { fields?: TemplateField[]; stampsNeeded?: number } = {},
): IndustryTemplate {
  return {
    key,
    label,
    modules: ['calendar', 'reminders'],
    services: services.map(([name, durationMin]) => ({ name, durationMin, price: null })),
    fields: extra.fields ?? [],
    stages: VISIT_STAGES,
    segments,
    loyalty: { stampsNeeded: extra.stampsNeeded ?? 5, counts: 'visit_paid' },
  }
}

// Kdo chodí každý měsíc (vlasy, nehty, řasy), usne po pár týdnech bez návštěvy.
const MONTHLY: TemplateSegments = { newDays: 30, regularMinVisits: 3, regularWindowDays: 180, dormantFactor: 2, dormantMinDays: 42 }
// Kdo chodí jednou za čas (kosmetika, masáže), usne až po pár měsících.
const SEASONAL: TemplateSegments = { newDays: 30, regularMinVisits: 3, regularWindowDays: 365, dormantFactor: 2, dormantMinDays: 90 }

export const kadernictvi = visitTemplate(
  'kadernictvi',
  'Kadeřnictví',
  [
    ['Dámský střih', 60],
    ['Pánský střih', 30],
    ['Barvení', 120],
    ['Melír', 150],
    ['Foukaná', 45],
  ],
  // kadeřnice měří v týdnech (plán, Segmenty)
  { newDays: 30, regularMinVisits: 3, regularWindowDays: 365, dormantFactor: 2, dormantMinDays: 56 },
  {
    fields: [
      {
        key: 'delka_vlasu',
        label: 'Délka vlasů',
        type: 'choice',
        required: false,
        options: ['Krátké', 'Střední', 'Dlouhé'],
        showOnWeb: true,
      },
    ],
  },
)

export const barber = visitTemplate(
  'barber',
  'Barber',
  [
    ['Pánský střih', 30],
    ['Úprava vousů', 20],
    ['Střih a vousy', 45],
    ['Holení břitvou', 30],
  ],
  { ...MONTHLY, dormantMinDays: 35 },
  { stampsNeeded: 10 },
)

export const kosmetika = visitTemplate(
  'kosmetika',
  'Kosmetika',
  [
    ['Kosmetické ošetření', 60],
    ['Čištění pleti', 60],
    ['Úprava a barvení obočí', 30],
  ],
  SEASONAL,
)

export const nehty = visitTemplate(
  'nehty',
  'Nehty, manikúra a pedikúra',
  [
    ['Manikúra', 45],
    ['Nová modeláž', 120],
    ['Doplnění nehtů', 90],
    ['Pedikúra', 60],
  ],
  MONTHLY,
)

export const rasyOboci = visitTemplate(
  'rasy-oboci',
  'Řasy a obočí',
  [
    ['Prodloužení řas', 120],
    ['Doplnění řas', 75],
    ['Lash lifting', 60],
    ['Laminace obočí', 45],
  ],
  MONTHLY,
)

export const masaze = visitTemplate(
  'masaze',
  'Masáže',
  [
    ['Klasická masáž', 60],
    ['Masáž zad a šíje', 30],
    ['Relaxační masáž', 90],
    ['Sportovní masáž', 60],
  ],
  SEASONAL,
)

export const tetovani = visitTemplate(
  'tetovani',
  'Tetování a piercing',
  [
    ['Konzultace', 30],
    ['Tetování', 180],
    ['Piercing', 30],
  ],
  // tetování je jednou za čas, spící až po roce
  { newDays: 90, regularMinVisits: 2, regularWindowDays: 730, dormantFactor: 2, dormantMinDays: 365 },
  {
    fields: [
      { key: 'misto', label: 'Kam na tělo', type: 'text', required: false, showOnWeb: true },
      {
        key: 'velikost',
        label: 'Velikost',
        type: 'choice',
        required: false,
        options: ['Malé (do 5 cm)', 'Střední', 'Velké'],
        showOnWeb: true,
      },
      { ...PHOTOS_FIELD, label: 'Předloha' },
    ],
  },
)

export const fyzioterapie = visitTemplate(
  'fyzioterapie',
  'Fyzioterapie a rehabilitace',
  [
    ['Vstupní vyšetření', 60],
    ['Terapie', 45],
    ['Kontrolní návštěva', 30],
  ],
  { newDays: 30, regularMinVisits: 4, regularWindowDays: 180, dormantFactor: 2, dormantMinDays: 90 },
)

export const chiropraxe = visitTemplate(
  'chiropraxe',
  'Chiropraxe',
  [
    ['První návštěva', 60],
    ['Kontrolní návštěva', 30],
  ],
  { ...SEASONAL, dormantMinDays: 120 },
)
