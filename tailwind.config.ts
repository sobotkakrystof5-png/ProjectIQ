import type { Config } from 'tailwindcss'
import { dilkyExtend } from './lib/ws/tailwind-dilky'

const config: Config = {
  // `.dark` pro admin (beze změny) + `data-theme="dark"` pro Workspace (R-027)
  darkMode: ['variant', ['&:is(.dark *)', '&:is([data-theme="dark"] *)']],
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './app/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        // Dílky platí pro celé repo (R-081); Inter se od AD04 nenačítá.
        sans: ['var(--font-instrument-sans)', 'system-ui', 'sans-serif'],
        ...dilkyExtend.fontFamily,
        // Nadpisy VIZEONu (jen v [data-brand="vizeon"], od 20 px).
        vizeon: ['var(--font-vizeon-serif)', 'Georgia', 'serif'],
      },
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        ...dilkyExtend.colors,
        // Značka VIZEON (docs/vizeon/DESIGN.md): proměnné žijí jen v [data-brand="vizeon"] (app/vizeon.css).
        vz: {
          orange: 'rgb(var(--vz-orange) / <alpha-value>)',
          cta: 'rgb(var(--vz-cta) / <alpha-value>)',
          'on-cta': 'rgb(var(--vz-on-cta) / <alpha-value>)',
          line: 'rgb(var(--vz-line) / <alpha-value>)',
          field: 'rgb(var(--vz-field) / <alpha-value>)',
          tint: 'rgb(var(--vz-tint) / <alpha-value>)',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
        ...dilkyExtend.borderRadius,
        // Zaoblení ploch značky VIZEON (docs/vizeon/DESIGN.md).
        vz: '12px',
        'vz-lg': '16px',
      },
      transitionTimingFunction: dilkyExtend.transitionTimingFunction,
      keyframes: dilkyExtend.keyframes,
      animation: dilkyExtend.animation,
    },
  },
  plugins: [],
}

export default config
