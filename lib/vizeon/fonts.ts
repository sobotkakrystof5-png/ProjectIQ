import localFont from 'next/font/local'

// Písma značky VIZEON (docs/vizeon/DESIGN.md). Tytéž soubory jako na vizeon.cz:
// licence OFL, subset latinka + čeština, woff2. Načítají se jen na stránkách,
// které vykreslí `VizeonRoot`, ne v celé aplikaci.

/** Nadpisy, velké ceny a citace, vždy od 20 px (optická velikost 20–72). */
const serif = localFont({
  src: './fonts/Newsreader.woff2',
  variable: '--font-vizeon-serif',
  weight: '400 600',
  display: 'swap',
  fallback: ['Georgia', 'serif'],
})

/** Text, tlačítka, popisky. */
const sans = localFont({
  src: './fonts/HankenGrotesk.woff2',
  variable: '--font-vizeon-sans',
  weight: '400 700',
  display: 'swap',
  fallback: ['ui-sans-serif', 'system-ui', 'sans-serif'],
})

export const vizeonFontVariables = `${serif.variable} ${sans.variable}`
