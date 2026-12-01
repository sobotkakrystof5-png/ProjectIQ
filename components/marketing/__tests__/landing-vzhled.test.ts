import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Audit landing page (R-078, Z10): jedna typografická škála podle Dílků, nic pod 13 px,
// žádné ozdoby (záře v hero, plovoucí pilulka se stínem) a žádné řemeslné příklady (R-168).

const dir = join(__dirname, '..')
const files = readdirSync(dir).filter((f) => f.endsWith('.tsx'))
const read = (f: string) => readFileSync(join(dir, f), 'utf8')

/** Škála landing: drobné 13, vedlejší 15, tělo 17, mezititulek 20, H3 26, velký údaj 36, H2 56, cena 88. */
const SCALE = new Set([13, 15, 17, 20, 26, 36, 56, 88])

describe('vzhled landing page', () => {
  it('písmo jen ze škály Dílků, nic pod 13 px', () => {
    for (const f of files) {
      const src = read(f)
      // Pojmenované velikosti Tailwindu (text-sm = 14 px…) do škály nepatří.
      expect(src, f).not.toMatch(/(?<![\w-])text-(xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/)
      for (const m of src.matchAll(/text-\[(\d+)px\]/g)) {
        expect(SCALE.has(Number(m[1])), `${f}: text-[${m[1]}px]`).toBe(true)
      }
    }
  })

  it('bez modré záře v hero a bez plovoucí lišty se stínem', () => {
    expect(read('hero-backdrop.tsx')).not.toContain('radial-gradient(closest-side')
    expect(read('header.tsx')).not.toMatch(/rounded-full bg-navy-950\/95[^']*shadow/)
  })

  it('ukázky mluví o salonech, ne o řemeslech (R-168)', () => {
    const remesla = /oprava zámku|výměna vložky|revize kotle|oprava pračky|zámečn|instalatér/i
    for (const f of [...files, 'content.ts']) {
      expect(read(f), f).not.toMatch(remesla)
    }
  })
})
