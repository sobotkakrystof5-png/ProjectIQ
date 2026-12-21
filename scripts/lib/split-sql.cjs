// Rozdělí text migrace na jednotlivé příkazy podle středníku.
//
// Středník se nepočítá uvnitř řetězce ('…', E'…'), identifikátoru v uvozovkách,
// těla s dolarovými uvozovkami ($$ … $$, $fn$ … $fn$) ani v komentáři (-- a /* */).
// Komentáře se do příkazu nepřenáší; zbytek textu zůstává beze změny.

function splitStatements(raw) {
  const statements = []
  let current = ''
  let i = 0
  const n = raw.length

  const push = () => {
    const stmt = current.trim()
    if (stmt) statements.push(stmt)
    current = ''
  }

  while (i < n) {
    const ch = raw[i]
    const next = raw[i + 1]

    // Řádkový komentář
    if (ch === '-' && next === '-') {
      const end = raw.indexOf('\n', i)
      i = end === -1 ? n : end
      continue
    }

    // Blokový komentář (v Postgresu se smí vnořovat)
    if (ch === '/' && next === '*') {
      let depth = 1
      i += 2
      while (i < n && depth > 0) {
        if (raw[i] === '/' && raw[i + 1] === '*') { depth++; i += 2; continue }
        if (raw[i] === '*' && raw[i + 1] === '/') { depth--; i += 2; continue }
        i++
      }
      current += ' '
      continue
    }

    // Řetězec: '…' s '' uvnitř, u E'…' i zpětné lomítko
    if (ch === "'") {
      const escaped = /[eE]$/.test(current) && !/[A-Za-z0-9_][eE]$/.test(current)
      let j = i + 1
      while (j < n) {
        if (escaped && raw[j] === '\\') { j += 2; continue }
        if (raw[j] === "'") {
          if (raw[j + 1] === "'") { j += 2; continue }
          break
        }
        j++
      }
      current += raw.slice(i, j + 1)
      i = j + 1
      continue
    }

    // Identifikátor v uvozovkách
    if (ch === '"') {
      let j = i + 1
      while (j < n) {
        if (raw[j] === '"') {
          if (raw[j + 1] === '"') { j += 2; continue }
          break
        }
        j++
      }
      current += raw.slice(i, j + 1)
      i = j + 1
      continue
    }

    // Dolarové uvozovky; $1 (parametr) tag nemá, proto tag nesmí začínat číslicí
    if (ch === '$') {
      const tag = raw.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/)
      if (tag && !/[A-Za-z0-9_]$/.test(current)) {
        const end = raw.indexOf(tag[0], i + tag[0].length)
        const stop = end === -1 ? n : end + tag[0].length
        current += raw.slice(i, stop)
        i = stop
        continue
      }
    }

    if (ch === ';') {
      push()
      i++
      continue
    }

    current += ch
    i++
  }

  push()
  return statements
}

module.exports = { splitStatements }
