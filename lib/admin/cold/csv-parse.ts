/**
 * Čtení seznamu firem pro cold calling (R-179, D-C2) — bez knihovny.
 *
 * Co sem chodí v praxi:
 *  - CSV z Excelu v češtině: středník, často Windows-1250, občas s BOM;
 *  - CSV z Google Sheets a z jiných nástrojů: čárka, UTF-8;
 *  - tabulka zkopírovaná z Excelu nebo Sheets a vložená do pole: tabulátory.
 *
 * Parser drží RFC 4180: pole v uvozovkách smí obsahovat oddělovač i zalomení
 * řádku, `""` uvnitř je jedna uvozovka. Prázdné řádky se zahodí, buňky se ořežou.
 * Soubor je čistý (bez importů), testuje se bez databáze.
 */

export type Delimiter = ';' | ',' | '\t'

export type ParsedTable = {
  delimiter: Delimiter
  rows: string[][]
}

/**
 * Bajty souboru → text. UTF-8 (s BOM i bez); když to UTF-8 není, Windows-1250,
 * ve kterém ukládá CSV česky nastavený Excel.
 */
export function decodeBytes(bytes: Uint8Array): { text: string; encoding: 'utf-8' | 'windows-1250' } {
  let start = 0
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3
  const body = bytes.subarray(start)
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(body), encoding: 'utf-8' }
  } catch {
    return { text: new TextDecoder('windows-1250').decode(body), encoding: 'windows-1250' }
  }
}

/** Kolikrát je znak v řádku mimo uvozovky. */
function countOutsideQuotes(line: string, ch: string): number {
  let inQuotes = false
  let n = 0
  for (const c of line) {
    if (c === '"') inQuotes = !inQuotes
    else if (c === ch && !inQuotes) n++
  }
  return n
}

/**
 * Oddělovač podle prvních řádků. Vyhrává ten, který je na všech ukázkových
 * řádcích stejně často (a aspoň jednou); při shodě tabulátor (vložená tabulka),
 * pak středník (český Excel), pak čárka. Čárka bývá i uvnitř textu („Praha 4, Nusle"),
 * proto má nejmenší přednost.
 */
export function detectDelimiter(text: string): Delimiter {
  const sample = text
    .split(/\r\n|\n|\r/)
    .filter((l) => l.trim() !== '')
    .slice(0, 6)
  const candidates: Delimiter[] = ['\t', ';', ',']
  let best: Delimiter = ';'
  let bestScore = -1
  for (const d of candidates) {
    const counts = sample.map((l) => countOutsideQuotes(l, d))
    const first = counts[0] ?? 0
    if (first === 0) continue
    const consistent = counts.filter((c) => c === first).length
    // Shoda napříč řádky je důležitější než počet sloupců.
    const score = consistent * 1000 + first
    if (score > bestScore) {
      best = d
      bestScore = score
    }
  }
  return best
}

/** Text → řádky a buňky. Prázdné řádky pryč, buňky oříznuté. */
export function parseTable(text: string, delimiter: Delimiter = detectDelimiter(text)): ParsedTable {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  let i = 0
  const pushCell = () => {
    row.push(cell.trim())
    cell = ''
  }
  const pushRow = () => {
    pushCell()
    if (row.some((c) => c !== '')) rows.push(row)
    row = []
  }

  while (i < text.length) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i += 2
          continue
        }
        inQuotes = false
      } else {
        cell += c
      }
      i++
      continue
    }
    if (c === '"' && cell.trim() === '') {
      // Uvozovka smí otevřít pole jen na jeho začátku (mezery před ní nevadí).
      cell = ''
      inQuotes = true
    } else if (c === delimiter) {
      pushCell()
    } else if (c === '\r' || c === '\n') {
      pushRow()
      if (c === '\r' && text[i + 1] === '\n') i++
    } else {
      cell += c
    }
    i++
  }
  if (cell !== '' || row.length > 0) pushRow()

  return { delimiter, rows }
}
