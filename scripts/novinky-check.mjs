#!/usr/bin/env node
// Kontrola novinek u commitu (R-195). Spouští ji git hook .githooks/commit-msg
// (zapnutý přes `git config core.hooksPath .githooks`), jde pustit i ručně:
//
//   node scripts/novinky-check.mjs --commit-msg <soubor se zprávou>
//   node scripts/novinky-check.mjs                 jen zkontroluje soubory v novinky/
//
// Commit, který mění něco, co uvidí klient Workspace nebo klientského prostoru,
// musí přidat novinku novinky/RRRR-MM-DD-nazev.md pro to publikum (návod
// novinky/NAVOD.md). Čistě interní změna nese ve zprávě [bez novinky].
// Merge, cherry-pick a revert se nekontrolují (novinku nesou původní commity).

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { hasSkipMarker, isNewsFileName, NOVINKY_DIR, parseNovinka, SKIP_MARKER, touchedAudiences } from '../lib/novinky/format.ts'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const root = git('rev-parse', '--show-toplevel')
const LABEL = { workspace: 'Workspace', klient: 'klientský prostor', tym: 'Tým' }

function fail(lines) {
  console.error(['', '✗ Commit se zastavil: chybí novinka pro klienty (R-195).', ...lines, ''].join('\n'))
  process.exit(1)
}

/** Všechny soubory novinek ve složce: vadný zastaví commit i ruční kontrolu. */
function checkAllFiles() {
  const dir = path.join(root, NOVINKY_DIR)
  if (!existsSync(dir)) return []
  const errors = []
  for (const name of readdirSync(dir).filter(isNewsFileName)) {
    const r = parseNovinka(name, readFileSync(path.join(dir, name), 'utf8'))
    if (!r.ok) errors.push(r.error)
  }
  return errors
}

const args = process.argv.slice(2)
const msgFlag = args.indexOf('--commit-msg')

if (msgFlag === -1) {
  const errors = checkAllFiles()
  if (errors.length > 0) {
    console.error(errors.map((e) => `✗ ${e}`).join('\n'))
    process.exit(1)
  }
  console.log('✓ Novinky v pořádku.')
  process.exit(0)
}

// Merge, cherry-pick, revert: nic nového, novinky nesou původní commity.
for (const state of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
  if (existsSync(path.resolve(root, git('rev-parse', '--git-path', state)))) process.exit(0)
}

const message = readFileSync(args[msgFlag + 1], 'utf8')

// Novinky v commitu (přidané nebo upravené) musí jít přečíst.
const staged = git('diff', '--cached', '--name-status', '--no-renames')
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status, ...rest] = line.split('\t')
    return { status, file: rest.join('\t') }
  })

const newsInCommit = { workspace: [], klient: [], tym: [] }
const errors = []
for (const { status, file } of staged) {
  if (status === 'D') continue
  const dir = path.posix.dirname(file)
  const name = path.posix.basename(file)
  if (dir !== NOVINKY_DIR || !isNewsFileName(name)) continue
  const r = parseNovinka(name, git('show', `:${file}`))
  if (r.ok) newsInCommit[r.news.audience].push(file)
  else errors.push(r.error)
}
if (errors.length > 0) {
  fail(['Soubor novinky nejde přečíst:', ...errors.map((e) => `  • ${e}`), '', 'Tvar a příklady: novinky/NAVOD.md'])
}

if (hasSkipMarker(message)) process.exit(0)

const touched = touchedAudiences(staged.filter((s) => s.status !== 'D').map((s) => s.file))
const missing = Object.keys(touched).filter((a) => touched[a].length > 0 && newsInCommit[a].length === 0)
if (missing.length === 0) process.exit(0)

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date())
const lines = []
for (const a of missing) {
  const files = touched[a]
  lines.push(`Mění se ${LABEL[a]} (${files.slice(0, 3).join(', ')}${files.length > 3 ? ` a ${files.length - 3} další` : ''}).`)
}
lines.push(
  '',
  `Přidej do commitu novinku ${NOVINKY_DIR}/${today}-kratky-nazev.md, pro každé publikum zvlášť:`,
  '',
  '  ---',
  `  pro: ${missing[0]}`,
  '  stitek: vylepseni          (nove | vylepseni | oprava)',
  '  nadpis: Co se pro klienta změnilo',
  '  ---',
  '  Jedna až tři věty obyčejnou češtinou, oslovení vy: co teď klient může nebo co už nemusí.',
  '',
  'Návod a příklady: novinky/NAVOD.md. Po nasazení se novinka zveřejní sama.',
  `Když klient změnu nepozná (refaktor, výkon, interní úprava), dej do zprávy commitu ${SKIP_MARKER}.`,
)
fail(lines)
