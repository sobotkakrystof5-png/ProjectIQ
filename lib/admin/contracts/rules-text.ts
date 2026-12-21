/**
 * Pravidla smluv (R-205, D-SM3, plán oddíl 3) — výchozí text a rozbor na témata.
 *
 * Pravidla jsou jeden text s nadpisy `## Téma`. AI je čte před každým
 * vyplněním a úpravou. Hodnoty nadiktuje Kryštof; do té doby u každého
 * tématu stojí `[DOPLNIT]` a AI z něj nic nevyvozuje.
 */

export const RULES_BODY_MAX = 20000

export type RulesTopic = { key: string; title: string; ask: string }

/** Témata z plánu, oddíl 3, v tomhle pořadí. `ask` = co se Kryštofa zeptat. */
export const RULES_TOPICS: RulesTopic[] = [
  { key: 'platby', title: 'Platby', ask: 'Záloha (kolik % a kdy), doplatek (při předání, nebo po etapách), splatnost faktur ve dnech, úrok nebo pokuta z prodlení, smíte zastavit práci nebo vypnout web; správa fakturovaná měsíčně, nebo ročně.' },
  { key: 'kola_uprav', title: 'Kola úprav', ask: 'Kolik kol připomínek je v ceně, kolik stojí další kolo.' },
  { key: 'prava', title: 'Autorská práva a kód', ask: 'Komu po zaplacení patří web, grafika a zdrojový kód, jaká licence; sjednotit s vizeon.cz („kód zůstává VIZEONu“) a s cenovými pravidly R-147.' },
  { key: 'soucinnost', title: 'Součinnost klienta', ask: 'Do kdy klient dodá texty a fotky, co když je nedodá (posun termínu, příplatek, propadnutí).' },
  { key: 'zaruka', title: 'Záruka a reklamace', ask: 'Jak dlouho opravujete chyby zdarma, co se za chybu nepovažuje.' },
  { key: 'odstoupeni', title: 'Odstoupení', ask: 'U díla: vyúčtování rozpracované práce, co se zálohou.' },
  { key: 'sprava', title: 'Správa webu', ask: 'Co je v měsíční ceně (aktualizace, zálohy, hodiny úprav), reakční doba, výpovědní lhůta, odpovědnost.' },
  { key: 'nda', title: 'NDA', ask: 'Délka trvání, smluvní pokuta, jednostranná nebo oboustranná.' },
  { key: 'pravo', title: 'Rozhodné právo a spory', ask: 'České právo; soud podle sídla dodavatele (návrh), nebo nic navíc.' },
  { key: 'styl', title: 'Styl', ask: 'Tykání nebo vykání, délka článků, co do smlouvy nikdy nepatří.' },
]

/** Výchozí Pravidla: všechna témata, u každého [DOPLNIT]. Nic se nevymýšlí. */
export function defaultRulesBody(): string {
  return [
    '# Pravidla smluv',
    '',
    'AI tenhle text čte před každým vyplněním a úpravou smlouvy. Co je u tématu [DOPLNIT], AI nedoplní a nechá v kolonce [DOPLNIT].',
    '',
    ...RULES_TOPICS.flatMap((t) => [`## ${t.title}`, '', '[DOPLNIT]', '']),
  ]
    .join('\n')
    .trim()
}

export type RulesSection = { title: string; body: string; empty: boolean }

/** Rozdělí Pravidla podle nadpisů `## `. Úvod před prvním nadpisem je sekce bez názvu. */
export function splitRules(body: string): RulesSection[] {
  const out: RulesSection[] = []
  let title = ''
  let lines: string[] = []
  const push = () => {
    const text = lines.join('\n').trim()
    if (title || text) out.push({ title, body: text, empty: isEmptyRule(text) })
  }
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    const m = /^##\s+(.+?)\s*$/.exec(line)
    if (m) {
      push()
      title = m[1]
      lines = []
    } else if (!/^#\s/.test(line)) lines.push(line)
  }
  push()
  return out
}

/** Téma bez obsahu: prázdné nebo jen `[DOPLNIT]`. */
export function isEmptyRule(text: string): boolean {
  const t = text.replace(/\[DOPLNIT[^\]]*\]/g, '').trim()
  return t.length === 0
}

/** Kolik témat z plánu je vyplněných (pro stránku Pravidla a pro AI). */
export function rulesProgress(body: string): { filled: number; total: number; missing: string[] } {
  const sections = splitRules(body)
  const missing: string[] = []
  let filled = 0
  for (const t of RULES_TOPICS) {
    const s = sections.find((x) => x.title.toLowerCase() === t.title.toLowerCase())
    if (s && !s.empty) filled++
    else missing.push(t.title)
  }
  return { filled, total: RULES_TOPICS.length, missing }
}
