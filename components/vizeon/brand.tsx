import '@/app/vizeon.css'
import { vizeonFontVariables } from '@/lib/vizeon/fonts'
import { cn } from '@/lib/utils'

/**
 * Společné prvky značky VIZEON pro stránky, které vidí klient Kryštofa
 * (docs/vizeon/DESIGN.md). Vzhled sedí s vizeon.cz: teplá bílá, Newsreader
 * a Hanken Grotesk, jedna oranžová a čtvereček z loga místo ikon.
 */

/** Kořen stránky: zapne tokeny a písma VIZEONu. `embedded` = náhled uvnitř adminu. */
export function VizeonRoot({
  children,
  className,
  embedded = false,
}: {
  children: React.ReactNode
  className?: string
  embedded?: boolean
}) {
  return (
    <div
      data-brand="vizeon"
      data-brand-page={embedded ? undefined : ''}
      className={cn(vizeonFontVariables, 'min-h-screen antialiased', className)}
    >
      {children}
    </div>
  )
}

const RATIO = 634.88 / 176.1

/**
 * Schválené logo. Nápis se nikdy nesází písmem, vždy je to soubor z `public/vizeon/`.
 * Do výšky 60 px verze se sluncem předkresleným (živý filtr je v malém zubatý).
 */
export function VizeonLogo({ height = 30, className }: { height?: number; className?: string }) {
  return (
    // Statické SVG z vlastního webu: optimalizace next/image by nic nepřinesla.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={height > 60 ? '/vizeon/vizeon-logo.svg' : '/vizeon/vizeon-logo-male.svg'}
      alt="VIZEON"
      width={Math.round(height * RATIO)}
      height={height}
      className={cn('block', className)}
    />
  )
}

/** Čtvereček z loga. Odrážka, oddělovač a značka doporučené volby. */
export function Pixel({ className }: { className?: string }) {
  return <span aria-hidden className={cn('inline-block h-2 w-2 shrink-0 bg-vz-orange', className)} />
}

/** Vlastní šipka z vizeon.cz (ne znak a ne ikona ze sady). */
export function Arrow({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      className={cn('h-[1em] w-[1em] shrink-0 -rotate-45', className)}
    >
      <path d="M2 8h11M9 3.5 13.5 8 9 12.5" />
    </svg>
  )
}

const BUTTON =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-md px-5 py-3 text-[15px] font-semibold leading-tight transition-shadow disabled:cursor-not-allowed disabled:opacity-60'

/** Jedno hlavní (oranžové) tlačítko na obrazovku, ostatní obrysové nebo podtržený odkaz. */
export const vizeonButton = {
  cta: `${BUTTON} bg-vz-cta text-vz-on-cta enabled:hover:shadow-[inset_0_0_0_1.5px_rgb(var(--vz-on-cta))]`,
  outline: `${BUTTON} border border-ink bg-transparent text-ink enabled:hover:shadow-[inset_0_0_0_1px_rgb(var(--ink))]`,
  link: 'inline-flex min-h-11 items-center text-[15px] font-semibold text-ink underline decoration-1 underline-offset-4 hover:decoration-2 disabled:opacity-60',
} as const

/** Odkaz v textu. */
export const vizeonLink = 'underline decoration-1 underline-offset-4 hover:decoration-2'

/**
 * Kostra krátké stránky (dotazník, schůzka, odhlášení): logo, redakční linka
 * se čtverečkem, obsah a podpis. Nabídka má vlastní, větší rozvržení.
 */
export function VizeonPage({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <VizeonRoot className="px-5 py-8 sm:px-6 sm:py-12">
      <main className="mx-auto flex max-w-[36rem] flex-col">
        <a href="https://vizeon.cz" className="inline-flex min-h-11 items-center self-start">
          <VizeonLogo height={32} />
        </a>
        <EditorialRule className="mt-5" />
        <div className="mt-10 sm:mt-12">{children}</div>
        <footer className="mt-14 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink">
          {footer ?? (
            <>
              <span>Kryštof Sobotka</span>
              <Pixel className="h-1.5 w-1.5" />
              <a href="mailto:krystof@vizeon.cz" className={cn(vizeonLink, 'inline-flex min-h-11 items-center')}>
                krystof@vizeon.cz
              </a>
            </>
          )}
        </footer>
      </main>
    </VizeonRoot>
  )
}

/** Tenká linka se čtverečkem na začátku, jako nad kontaktem na vizeon.cz. */
export function EditorialRule({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('flex items-center', className)}>
      <Pixel />
      <span className="h-px flex-1 bg-vz-line" />
    </div>
  )
}
