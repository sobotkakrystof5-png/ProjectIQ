// Navigace administrace (KP01, R-071): jedno místo pro menu, počty a hledání.
// Čisté funkce a data bez React a DB, aby šly testovat. Od AD03 (R-087) je menu
// jedno pro celý admin — Hub zanikl a jeho obrazovky jsou pod /dashboard.
//
// „Kontakty“ (AD09) jsou v Práci hned za Hovory: Hovory jsou co se má udělat,
// Kontakty kdo to je. Od AD11 (R-090) v menu není Hodnocení. Dokončené se
// v R-109 vrátily jako vlastní výpis hotových a zaplacených zakázek.

export type NavIcon =
  | 'today' | 'projects' | 'done' | 'requests' | 'inbox'
  | 'calendar' | 'calls' | 'contacts' | 'invoices' | 'costs' | 'finance' | 'clients' | 'news'
  | 'personal' | 'startup' | 'bell' | 'profile' | 'assistant' | 'services' | 'messages' | 'voice' | 'offers' | 'process' | 'meetings' | 'coldCalling' | 'diary' | 'contracts' | 'ads' | 'sites' | 'team' | 'newsletter' | 'mailing' | 'warmCalls'

export type CountKey = 'requests' | 'leads' | 'notifications' | 'drafts' | 'messages' | 'coldCallbacks' | 'warmDue' | 'adsAlerts'

export interface NavItem {
  href: string
  label: string
  icon: NavIcon
  /** Odznak s počtem nevyřízených věcí. */
  count?: CountKey
  /** Další adresy, na kterých je položka aktivní (detail zakázky, nová zakázka…). */
  also?: string[]
  /** Adresy podle vzoru (detail zakázky má v cestě id). Vzor je méně specifický než pevná adresa. */
  patterns?: RegExp[]
  /** Aktivní jen na přesné adrese (Dnes nesmí svítit na každé stránce /dashboard/…). */
  exact?: boolean
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const ADMIN_NAV: NavGroup[] = [
  {
    label: 'Přehled',
    items: [{ href: '/dashboard', label: 'Dnes', icon: 'today', exact: true }],
  },
  {
    label: 'Práce',
    items: [
      { href: '/dashboard/zakazky', label: 'Zakázky', icon: 'projects', also: ['/dashboard/new'], patterns: [/^\/dashboard\/[0-9a-f]{8}-[0-9a-f-]{27}(\/|$)/i] },
      // Weby, o které se stará (R-210): vlastní záznam, ne stav zakázky.
      { href: '/dashboard/sprava', label: 'Správa', icon: 'sites' },
      // Lidé, kteří dělají weby pro VIZEON (R-214): pozvat, vypnout, NDA.
      { href: '/dashboard/tym', label: 'Tým', icon: 'team' },
      // Hotové a zaplacené zakázky odděleně od rozpracovaných (R-109).
      { href: '/dashboard/zakazky/dokoncene', label: 'Dokončené', icon: 'done' },
      // Jeden inbox pro všechny weby (AD02); staré adresy přesměrují, viz lib/legacy-redirects.mjs.
      { href: '/dashboard/poptavky', label: 'Poptávky z webů', icon: 'inbox', count: 'leads' },
      // Chat s klienty u zakázek (KP15, R-122) — nepřečtené zprávy od klientů.
      { href: '/dashboard/zpravy', label: 'Zprávy', icon: 'messages', count: 'messages' },
      // Proces přes všechny klienty, běžící stopky a výkaz času (KP20, R-162).
      { href: '/dashboard/proces', label: 'Proces', icon: 'process' },
      { href: '/dashboard/pozadavky', label: 'Požadavky klientů', icon: 'requests', count: 'requests' },
      { href: '/dashboard/calls', label: 'Hovory', icon: 'calls' },
      { href: '/dashboard/kontakty', label: 'Kontakty', icon: 'contacts' },
      // Navrhovač nabídek (R-147, R-155): odeslané nabídky, vyhodnocení a cenová pravidla.
      { href: '/dashboard/nabidky', label: 'Nabídky', icon: 'offers' },
      // Smlouvy (R-205): generování podle Pravidel, editor s AI, podpis, archiv a povinnosti.
      { href: '/dashboard/smlouvy', label: 'Smlouvy', icon: 'contracts' },
      { href: '/dashboard/calendar', label: 'Kalendář', icon: 'calendar' },
      // Nahrané online schůzky s přepisem, shrnutím a odesláním klientovi (ZakazIQ Voice, R-151).
      { href: '/dashboard/schuzky', label: 'Schůzky', icon: 'meetings' },
      // Hodnocení v menu není (AD11, R-090): je na zakázce, souhrn na Profilu.
    ],
  },
  {
    // Získávání klientů: reklamy, newsletter, vlastní obvolávání a AI asistent z Growth OS.
    label: 'Marketing',
    items: [
      // Reklamy z Mety jen ke čtení, trychtýř až po klienta (R-206).
      { href: '/dashboard/reklamy', label: 'Reklamy', icon: 'ads', count: 'adsAlerts' },
      // Potvrzení odběratelé z vizeon.cz a jim slíbené hovory (R-215).
      { href: '/dashboard/newsletter', label: 'Newsletter', icon: 'newsletter' },
      // E-mailové vlny lidem z Hovorů a od AI asistenta, s měřením (R-216).
      { href: '/dashboard/mailing', label: 'E-maily', icon: 'mailing' },
      // Obvolávání firem ze seznamu s měřením (R-179); do Hovorů jen warm a schůzka.
      { href: '/dashboard/cold-calling', label: 'Cold calling', icon: 'coldCalling', count: 'coldCallbacks' },
      // Ohřátí lidé z cold callingu a Hovorů ve vlastních seznamech, s měřením (R-219).
      { href: '/dashboard/warm-calls', label: 'Warm Calls', icon: 'warmCalls', count: 'warmDue' },
      // Hovory z Growth OS: kontakty od robota, denní reporty a analýza (R-118).
      { href: '/dashboard/ai-asistent', label: 'AI asistent', icon: 'assistant' },
    ],
  },
  {
    label: 'Peníze',
    items: [
      { href: '/dashboard/faktury', label: 'Faktury', icon: 'invoices' },
      { href: '/dashboard/naklady', label: 'Náklady', icon: 'costs' },
      { href: '/dashboard/finance', label: 'Finance a daně', icon: 'finance' },
    ],
  },
  {
    // ZakazIQ jako produkt pro cizí firmy — ne osobní systém, proto vlastní skupina.
    label: 'Klienti',
    items: [
      { href: '/dashboard/klientsky-prostor', label: 'Klientský prostor', icon: 'clients' },
      // Šablony etap podle druhu práce (KP12, R-121) — u nové zakázky se předvyplní.
      { href: '/dashboard/sluzby', label: 'Služby a etapy', icon: 'services' },
      { href: '/dashboard/klienti', label: 'Klienti Workspace', icon: 'clients' },
      { href: '/dashboard/novinky', label: 'Novinky', icon: 'news' },
    ],
  },
  {
    label: 'Osobní',
    items: [
      // Deník a úkolníček (R-189): večer plán na zítřek, přes den odškrtávání.
      { href: '/dashboard/efektivita', label: 'Efektivita', icon: 'diary' },
      { href: '/dashboard/projekty', label: 'Projekty', icon: 'personal' },
      { href: '/dashboard/startup', label: 'Startup', icon: 'startup' },
      // Diktování na Macu přes Fn (R-150): zařízení, později statistiky a učení (VO10).
      { href: '/dashboard/voice', label: 'ZakazIQ Voice', icon: 'voice' },
    ],
  },
]

/** Položky mimo skupiny (záhlaví): oznámení a profil. */
export const ADMIN_UTILITY_NAV: NavItem[] = [
  { href: '/dashboard/notifications', label: 'Oznámení', icon: 'bell', count: 'notifications' },
  { href: '/dashboard/profil', label: 'Profil a statistiky', icon: 'profile' },
]

/**
 * Čtyři nejčastější místa pro spodní lištu na telefonu; zbytek je v nabídce „Více“.
 * Po AD02 je hlavní inbox jeden (Poptávky z webů), proto je na liště místo
 * Požadavků klientů — ty mají odznak i v menu a hlásí se samy na Dnes.
 */
export const ADMIN_MOBILE_TABS: string[] = ['/dashboard', '/dashboard/zakazky', '/dashboard/poptavky', '/dashboard/calendar']

export const allNavItems = (): NavItem[] => [...ADMIN_NAV.flatMap((g) => g.items), ...ADMIN_UTILITY_NAV]

const startsWithPath = (pathname: string, base: string): boolean => pathname === base || pathname.startsWith(`${base}/`)

/** Je položka aktivní na dané adrese? Z víc shod vyhrává nejdelší (viz activeHref). */
/** Adresa položky, která má na `pathname` svítit (nejspecifičtější shoda), nebo null. */
export function activeHref(pathname: string): string | null {
  let best: { href: string; length: number } | null = null
  const consider = (href: string, length: number) => {
    if (!best || length > best.length) best = { href, length }
  }
  for (const item of allNavItems()) {
    const bases = item.exact ? [item.href] : [item.href, ...(item.also ?? [])]
    for (const base of bases) {
      const hit = item.exact ? pathname === base : startsWithPath(pathname, base)
      if (hit) consider(item.href, base.length)
    }
    if (item.patterns?.some((re) => re.test(pathname))) consider(item.href, 1)
  }
  return (best as { href: string } | null)?.href ?? null
}

export const formatBadge = (n: number): string => (n > 99 ? '99+' : String(n))

export type AdminCounts = Record<CountKey, number>
export const EMPTY_COUNTS: AdminCounts = { requests: 0, leads: 0, notifications: 0, drafts: 0, messages: 0, coldCallbacks: 0, warmDue: 0, adsAlerts: 0 }
