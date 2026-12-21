import { escapeHtml } from '@/lib/security/html'
/**
 * Podpis Kryštofa jako SVG (R-205, D-SM6) — čištění bez závislostí.
 *
 * Neopravuje se cizí SVG „vyhozením nebezpečných částí“: SVG se rozloží na
 * značky a **znovu poskládá** jen z povolených prvků (`svg`, `g`, `path`)
 * a povolených atributů s ověřenou hodnotou. Cokoli jiného (skript, odkaz,
 * `foreignObject`, styl, obrázek, entita, komentář s obsahem) = odmítnutí.
 * Výsledek vkládá jen server do PDF; do prohlížeče jde jen náhled v Profilu.
 */

export const SIGNATURE_MAX = 200_000

const NUM = '-?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?'
const NUM_RE = new RegExp(`^${NUM}$`)
const LENGTH_RE = new RegExp(`^${NUM}(?:px|mm|cm|pt|%)?$`)
const VIEWBOX_RE = new RegExp(`^${NUM}(?:[\\s,]+${NUM}){3}$`)
const PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,eE\s+-]+$/
const COLOR_RE = /^(?:none|currentColor|black|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6})$/
const TRANSFORM_RE = new RegExp(`^(?:\\s*(?:matrix|translate|scale|rotate)\\(\\s*${NUM}(?:[\\s,]+${NUM}){0,5}\\s*\\)\\s*)+$`)
const LINE_RE = /^(?:butt|round|square|miter|bevel|inherit)$/
const FILL_RULE_RE = /^(?:nonzero|evenodd)$/

type Check = (v: string) => boolean

const ATTRS: Record<'svg' | 'g' | 'path', Record<string, Check>> = {
  svg: {
    xmlns: (v) => v === 'http://www.w3.org/2000/svg',
    viewBox: (v) => VIEWBOX_RE.test(v),
    width: (v) => LENGTH_RE.test(v),
    height: (v) => LENGTH_RE.test(v),
    fill: (v) => COLOR_RE.test(v),
    stroke: (v) => COLOR_RE.test(v),
    version: (v) => v === '1.1' || v === '1.0',
  },
  g: {
    fill: (v) => COLOR_RE.test(v),
    stroke: (v) => COLOR_RE.test(v),
    'stroke-width': (v) => LENGTH_RE.test(v),
    'stroke-linecap': (v) => LINE_RE.test(v),
    'stroke-linejoin': (v) => LINE_RE.test(v),
    transform: (v) => TRANSFORM_RE.test(v),
    opacity: (v) => NUM_RE.test(v),
  },
  path: {
    d: (v) => v.length <= 150_000 && PATH_RE.test(v),
    fill: (v) => COLOR_RE.test(v),
    stroke: (v) => COLOR_RE.test(v),
    'stroke-width': (v) => LENGTH_RE.test(v),
    'stroke-linecap': (v) => LINE_RE.test(v),
    'stroke-linejoin': (v) => LINE_RE.test(v),
    'fill-rule': (v) => FILL_RULE_RE.test(v),
    'clip-rule': (v) => FILL_RULE_RE.test(v),
    transform: (v) => TRANSFORM_RE.test(v),
    opacity: (v) => NUM_RE.test(v),
  },
}

/** Atributy, které editory přidávají a které se bez náhrady zahodí (nejsou nebezpečné, jen zbytečné). */
const DROP = new Set(['id', 'class', 'data-name', 'xml:space', 'xmlns:xlink', 'xmlns:svg', 'enable-background', 'preserveAspectRatio'])

export type SanitizeResult = { ok: true; svg: string } | { ok: false; error: string }

const TOKEN_RE = /<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/?[^>]+>|[^<]+/gi
const TAG_RE = /^<(\/)?([a-zA-Z][\w:-]*)([\s\S]*?)(\/)?>$/
const ATTR_RE = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g


export function sanitizeSignatureSvg(input: string): SanitizeResult {
  const raw = input.replace(/^\uFEFF/, '').trim()
  if (raw.length < 20 || raw.length > SIGNATURE_MAX) return { ok: false, error: 'Soubor podpisu je prázdný nebo moc velký.' }
  if (/&(?!amp;|quot;|apos;|lt;|gt;|#\d+;)/.test(raw) || /<!ENTITY/i.test(raw)) return { ok: false, error: 'SVG obsahuje entity, takový soubor nepřijmu.' }

  const out: string[] = []
  const stack: string[] = []
  let paths = 0
  for (const tok of raw.match(TOKEN_RE) ?? []) {
    if (/^<\?xml/i.test(tok) || /^<!--/.test(tok) || /^<!DOCTYPE/i.test(tok)) continue
    if (!tok.startsWith('<')) {
      if (tok.trim()) return { ok: false, error: 'SVG podpisu nesmí obsahovat text.' }
      continue
    }
    const m = TAG_RE.exec(tok)
    if (!m) return { ok: false, error: 'SVG podpisu se nepodařilo přečíst.' }
    const [, closing, nameRaw, attrText, selfClose] = m
    const name = nameRaw.toLowerCase()
    if (name !== 'svg' && name !== 'g' && name !== 'path') {
      // Popisky z editorů jsou neškodné, ale obsah mít nesmí — <title>/<desc>/<metadata> odmítneme radši celé.
      return { ok: false, error: `SVG obsahuje prvek <${nameRaw}>. Podpis smí mít jen čáry (path).` }
    }
    if (closing) {
      if (stack.pop() !== name) return { ok: false, error: 'SVG podpisu má rozbité značky.' }
      out.push(`</${name}>`)
      continue
    }
    if (stack.length === 0 && name !== 'svg') return { ok: false, error: 'Soubor nezačíná značkou <svg>.' }
    if (stack.length > 0 && name === 'svg') return { ok: false, error: 'Vnořené <svg> nepřijmu.' }
    const allowed = ATTRS[name]
    const attrs: string[] = []
    const rest = attrText.replace(ATTR_RE, (_all, key: string, v1?: string, v2?: string) => {
      const value = (v1 ?? v2 ?? '').trim()
      if (DROP.has(key)) return ''
      const check = allowed[key]
      if (!check || !check(value)) throw new SvgReject(`Atribut ${key} u <${name}> nepřijmu.`)
      attrs.push(`${key}="${escapeHtml(value)}"`)
      return ''
    })
    if (rest.trim()) return { ok: false, error: `U <${name}> je něco, čemu nerozumím.` }
    if (name === 'svg' && !attrs.some((a) => a.startsWith('viewBox='))) return { ok: false, error: 'SVG podpisu musí mít viewBox.' }
    if (name === 'svg' && !attrs.some((a) => a.startsWith('xmlns='))) attrs.unshift('xmlns="http://www.w3.org/2000/svg"')
    if (name === 'path') {
      if (!attrs.some((a) => a.startsWith('d='))) return { ok: false, error: 'Čára v podpisu nemá tvar (d).' }
      paths++
    }
    const tag = `<${name}${attrs.length ? ` ${attrs.join(' ')}` : ''}${selfClose ? '/>' : '>'}`
    out.push(tag)
    if (!selfClose) stack.push(name)
  }
  if (stack.length > 0) return { ok: false, error: 'SVG podpisu není uzavřené.' }
  if (paths === 0) return { ok: false, error: 'V SVG není žádná čára podpisu.' }
  return { ok: true, svg: out.join('') }
}

class SvgReject extends Error {}

/** Obal, který chybu z nahrazování atributů převede na výsledek. */
export function sanitizeSignature(input: string): SanitizeResult {
  try {
    return sanitizeSignatureSvg(input)
  } catch (err) {
    if (err instanceof SvgReject) return { ok: false, error: err.message }
    return { ok: false, error: 'SVG podpisu se nepodařilo přečíst.' }
  }
}
