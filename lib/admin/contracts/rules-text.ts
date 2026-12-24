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
  { key: 'soucinnost', title: 'Součinnost klienta', ask: 'Do kdy klient dodá texty a fotky, co když je nedodá (posun termínu, příplatek, propadnutí), do kdy se vyjádří k předanému dílu.' },
  { key: 'zaruka', title: 'Záruka a reklamace', ask: 'Jak dlouho opravujete chyby zdarma, co se za chybu nepovažuje.' },
  { key: 'odstoupeni', title: 'Odstoupení', ask: 'U díla: vyúčtování rozpracované práce, co se zálohou.' },
  { key: 'sprava', title: 'Správa webu', ask: 'Co je v měsíční ceně (aktualizace, zálohy, hodiny úprav), reakční doba, výpovědní lhůta, odpovědnost.' },
  { key: 'nda', title: 'NDA', ask: 'Délka trvání, smluvní pokuta, jednostranná nebo oboustranná.' },
  { key: 'pravo', title: 'Rozhodné právo a spory', ask: 'České právo; soud podle sídla dodavatele (návrh), nebo nic navíc.' },
  { key: 'styl', title: 'Styl', ask: 'Tykání nebo vykání, délka článků, co do smlouvy nikdy nepatří.' },
]

/**
 * Pravidla, jak je Kryštof nadiktoval v SM01 (dialog 2026-12-21). První verze
 * v DB vznikne z tohohle textu; další změny jsou verze na stránce Pravidla.
 * Všech 10 témat je vyplněných; nové téma bez odpovědi by bylo `[DOPLNIT]`.
 */
const DICTATED: Record<string, string[]> = {
  platby: [
    'Záloha 50 % ceny díla předem, doplatek 50 % po spuštění webu.',
    'Podle dohody s objednatelem může být faktura i částečná (po etapě) nebo jen jedna finální; která možnost platí, se volí u každé smlouvy.',
    'Splatnost faktur je 7 dní.',
    'Práce začíná až po zaplacení zálohy. Když záloha zaplacená není, zhotovitel objednatele upozorní; po třetím upozornění bez zaplacení práci nezačne a od smlouvy odstoupí.',
    'Po zahájení prací je záloha nevratná, pokud se strany nedohodnou jinak.',
    'Při prodlení s platbou platí zákonný úrok z prodlení; smluvní pokuta se nesjednává.',
    'Správa webu za 999 Kč měsíčně jen tehdy, když se na ní strany domluví; fakturuje se měsíčně, nebo ročně předem, podle dohody (volí se u smlouvy).',
  ],
  kola_uprav: [
    'V ceně díla jsou 3 kola připomínek. Každé další kolo se účtuje individuálně podle rozsahu.',
    'Jedno kolo je jeden souhrnný seznam připomínek předaný najednou, případně jedna schůzka k jedné fázi.',
    'Před přechodem do další fáze si strany dohodnuté potvrdí ve zvoleném komunikačním kanálu.',
  ],
  prava: [
    'Bez správy patří web objednateli. Se správou běží web na hostingu VIZEONu; když objednatel správu zruší, web se zdarma převede na jeho hosting a předá se mu zdrojový kód.',
    'Zdrojový kód přechází na objednatele po úplném zhotovení díla.',
    'Autorská práva k designu zůstávají VIZEONu. Objednatel smí design používat na svém webu natrvalo a bez omezení; nesmí ho prodat ani použít pro jiný web.',
    'Na fotografie a písma z fotobank a od třetích stran se vztahuje licence jejich autora.',
    'Zhotovitel smí web použít k propagaci, ve svém portfoliu, jako referenci na vizeon.cz a ve svých dalších souvisejících projektech.',
  ],
  soucinnost: [
    'Objednatel dodá podklady (texty, fotografie, přístupy) podle domluvy, nejpozději do 14 dní od výzvy, pokud se strany nedohodnou jinak.',
    'Termín dokončení se prodlužuje o dobu, po kterou zhotovitel čekal na podklady.',
    'Když objednatel podklady nedodá ani do 30 dní (pokud se strany nedohodnou jinak), smí zhotovitel vyúčtovat dosud odvedenou práci. Strany si to potvrdí ve zvoleném komunikačním kanálu.',
    'Objednatel se k předanému dílu vyjádří do 10 pracovních dnů od výzvy k převzetí. Když se nevyjádří, nebo začne web používat jako svůj bez výhrad, platí dílo za převzaté.',
  ],
  zaruka: [
    'Technické chyby webu zhotovitel opravuje zdarma 14 dní od spuštění webu. Potom začíná správa, pokud je domluvená.',
    'Za vadu se nepovažuje změna zadání, zásah objednatele nebo třetí osoby do webu, změny v prohlížečích a ve službách třetích stran po předání ani výpadek cizího hostingu.',
    'Se správou zhotovitel opravuje chyby zdarma po celou dobu správy.',
  ],
  odstoupeni: [
    'Když objednatel odstoupí v průběhu prací, zaplatí odvedenou práci podle rozpracovanosti (procentem z ceny díla); zaplacená záloha se do ní započítá.',
    'Zhotovitel smí odstoupit, když objednatel nezaplatí, nedodá podklady ani do 30 dní, přestane komunikovat, nebo z jiného vážného důvodu, například když poškozuje dobré jméno zhotovitele a značky VIZEON.',
    'Dílo se předává až po úplném dokončení. Rozpracované části zhotovitel po odstoupení předávat nemusí, pokud se strany nedohodnou jinak.',
  ],
  sprava: [
    'Správa stojí 999 Kč měsíčně a sjednává se jen po dohodě. Obsahuje hosting VIZEONu, aktualizace, zabezpečení, zálohy a 1 hodinu úprav měsíčně, pokud se strany nedohodnou jinak; nevyčerpaná hodina se do dalšího měsíce nepřevádí.',
    'Články podle dohody, nejvýš 4 měsíčně.',
    'Nahlášenou chybu a úpravu v rámci správy poskytovatel vyřeší do 24 hodin v pracovní dny.',
    'Novou stránku nebo funkci poskytovatel udělá na základě samostatné nabídky; práce nad rozsah správy se účtuje individuálně podle rozsahu.',
    'Správu lze vypovědět s měsíční výpovědní dobou. Web se pak zdarma převede na hosting objednatele.',
    'Náhrada škody je omezená na částku, kterou objednatel zaplatil za správu za poslední 3 měsíce.',
  ],
  nda: [
    'Mlčenlivost je oboustranná.',
    'Platí po dobu spolupráce a ještě 1 rok po jejím skončení.',
    'Smluvní pokuta se nesjednává; za porušení se hradí jen způsobená škoda.',
  ],
  pravo: [
    'Smlouva se řídí českým právem. Spory řeší soud příslušný podle sídla zhotovitele.',
    'Strany si u každé smlouvy zvolí komunikační kanál (e-mail, WhatsApp, SMS, písemně). Potvrzení a dohody v něm jsou pro obě strany závazné a slouží jako doklad. Změnu ceny nebo rozsahu lze sjednat jen písemným dodatkem.',
  ],
  styl: [
    'Vykání, strany ve třetí osobě (Objednatel, Zhotovitel).',
    'Přirozený tón, srozumitelná čeština s nutnou právní přesností; krátké články.',
    'Nikdy nic nevymýšlet a nikdy neslibovat, co slíbit nejde (počet poptávek, pozice ve vyhledávačích, výsledky). Žádná hodinová sazba.',
  ],
}

/** Pravidla bez hodnot: všechna témata, u každého [DOPLNIT]. */
export function emptyRulesBody(): string {
  return rulesBody(() => ['[DOPLNIT]'])
}

/** Výchozí Pravidla = nadiktovaná v SM01; témata bez odpovědi zůstávají [DOPLNIT]. */
export function defaultRulesBody(): string {
  return rulesBody((key) => (DICTATED[key] ?? ['[DOPLNIT]']).map((line) => (line.startsWith('[') ? line : `- ${line}`)))
}

function rulesBody(lines: (key: string) => string[]): string {
  return [
    '# Pravidla smluv',
    '',
    'AI tenhle text čte před každým vyplněním a úpravou smlouvy. Co je u tématu [DOPLNIT], AI nedoplní a nechá v kolonce [DOPLNIT].',
    '',
    ...RULES_TOPICS.flatMap((t) => [`## ${t.title}`, '', ...lines(t.key), '']),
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
