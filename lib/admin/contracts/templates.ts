import type { ContractArticle, ContractFieldDef, ContractKind, TemplateKind } from './model'

/**
 * Výchozí šablony tří druhů smluv a vlastní smlouvy (R-205, D-SM1).
 *
 * Osnova článků podle dialogu o Pravidlech (SM01, 2026-12-21). Články
 * o výsledcích, odpovědnosti, nákladech po předání, osobních údajích,
 * převzetí, heslech, vícepracích a vyšší moci jsou převzaté ze znění
 * Kryštofových skutečných smluv (2026-12-21). Žádná obchodní hodnota (procento zálohy,
 * splatnost, počet kol, záruka, výpovědní doba, pokuta, autorská práva…)
 * tu napsaná není: všechny jsou kolonky se zdrojem `rules` a doplní je AI
 * z Pravidel (SM03), nebo Kryštof ručně. Dokud chybí, smlouva ukazuje
 * `[DOPLNIT]` a podepsat nejde.
 *
 * Strany se do článků nepíšou: hlavička smlouvy se kreslí ze snímků
 * `counterparty` a `our_party`, články mluví o rolích (Objednatel, Zhotovitel…).
 * Šablona v DB je kopie tohohle souboru (`ensureDefaultTemplates`); úprava
 * šablony v DB vytvoří novou verzi a staré smlouvy si pamatují tu svou.
 */

export type TemplateDefinition = {
  kind: TemplateKind
  title: string
  articles: ContractArticle[]
  fields: ContractFieldDef[]
}

/** Jak se ve smlouvě jmenují strany. */
export const ROLE_LABELS: Record<ContractKind, { us: string; them: string }> = {
  dilo: { us: 'Zhotovitel', them: 'Objednatel' },
  sprava: { us: 'Poskytovatel', them: 'Objednatel' },
  nda: { us: 'Dodavatel', them: 'Klient' },
  vlastni: { us: 'Dodavatel', them: 'Objednatel' },
  ostatni: { us: 'Dodavatel', them: 'Objednatel' },
}

/** Verze výchozích šablon v kódu. Zvyšuje se, když se osnova změní, a do DB jde nová verze. */
export const DEFAULT_TEMPLATES_VERSION = 3

const rules = (key: string, label: string, type: ContractFieldDef['type'], hint?: string): ContractFieldDef => ({
  key,
  label,
  type,
  required: true,
  source: 'rules',
  ...(hint ? { hint } : {}),
})

const vatField: ContractFieldDef = {
  key: 'dph_veta',
  label: 'Věta o DPH',
  type: 'text',
  required: false,
  source: 'our.vat',
  optional: true,
  hint: 'Vyplní se z Údajů dodavatele (plátce / neplátce DPH).',
}

const closingExtra: ContractFieldDef = {
  key: 'zaver_doplnek',
  label: 'Doplnění závěru (nepovinné)',
  type: 'longtext',
  required: false,
  source: 'manual',
  optional: true,
}

const channelField: ContractFieldDef = {
  key: 'komunikacni_kanal',
  label: 'Komunikační kanál',
  type: 'text',
  required: true,
  source: 'manual',
  hint: 'Vyberte u každé smlouvy, např. „e-mail“, „WhatsApp“, „SMS“ nebo „písemně“.',
}

const disputesField = rules('spory', 'Rozhodné právo a spory', 'longtext', 'Z Pravidel › Rozhodné právo a spory.')

/** Komunikace (Pravidla › Rozhodné právo a spory): kanál se volí u každé smlouvy. */
const communication: ContractArticle = {
  key: 'komunikace',
  title: 'Komunikace',
  body:
    'Strany spolu komunikují přes: {{komunikacni_kanal}}, na kontaktech uvedených v záhlaví smlouvy. ' +
    'Potvrzení postupu, podkladů a jednotlivých fází v tomto kanálu jsou pro obě strany závazná a slouží jako doklad.',
}

function closing(us: string, disputes = true, full = false): ContractArticle {
  return {
    key: 'zaver',
    title: 'Závěrečná ustanovení',
    body:
      `Smlouva nabývá platnosti a účinnosti dnem podpisu oběma stranami. Měnit ji lze jen písemnými dodatky podepsanými oběma stranami.\n\n` +
      (full
        ? 'Tato smlouva představuje úplnou dohodu stran ohledně jejího předmětu. Neplatnost některého ustanovení nemá vliv na platnost ostatních.\n\n'
        : '') +
      `Práva a povinnosti, které smlouva neupravuje, se řídí zákonem č. 89/2012 Sb., občanský zákoník.` +
      (disputes ? '\n\n{{spory}}' : '') +
      `\n\n${us} smlouvu podepisuje elektronicky; každá strana dostane její PDF.\n\n{{zaver_doplnek}}`,
  }
}

/** Objednatel jako provozovatel webu (ze skutečné smlouvy o dílo, 2026-12-21). */
const operatorParagraph = (us: string): string =>
  'Objednatel je provozovatelem webu a odpovídá za jeho obchodní a právní fungování, zejména za obchodní a reklamační podmínky, ceny, produkty, dostupnost, fakturaci, daňové povinnosti a za veškeré právní informace zveřejněné na webu. ' +
  `${us} neposkytuje právní poradenství a neodpovídá za právní správnost podkladů a pravidel dodaných objednatelem; ty pouze technicky implementuje.`

const thirdParties = (us: string): string =>
  `${us} neodpovídá za obchodní výsledky objednatele (návštěvnost, obrat, zisk, konverze, SEO pozice, úspěšnost marketingu apod.) ani za výpadky, změny API, cen či podmínek, ukončení nebo zablokování účtu u služeb třetích stran (např. hosting, doména, platební brána, e-mailové a další externí služby). ` +
  'Případná dodatečná práce vyvolaná změnou služby třetí strany může být účtována samostatně.'

function personalData(us: string): ContractArticle {
  const low = us.toLowerCase()
  return {
    key: 'osobni_udaje',
    title: 'Ochrana osobních údajů',
    body:
      'Objednatel jako provozovatel webu odpovídá za zákonnost zpracování osobních údajů svých zákazníků (právní titul, informační povinnost, zásady ochrany osobních údajů, nastavení souhlasů).\n\n' +
      `Vzhledem k tomu, že ${low} může mít v rámci technické realizace a případné podpory přístup k osobním údajům zpracovávaným objednatelem (např. prostřednictvím formulářů, automatizací, e-mailových služeb či administrace webu), vystupuje v tomto rozsahu jako zpracovatel ve smyslu GDPR. ` +
      `Strany se zavazují před takovým zpracováním uzavřít samostatnou zpracovatelskou smlouvu upravující rozsah, účel, dobu a podmínky zpracování; do jejího uzavření je ${low} oprávněn přístup k osobním údajům omezit na míru nezbytnou pro technickou realizaci.`,
  }
}

function forceMajeure(us: string, extends_: string): ContractArticle {
  return {
    key: 'vyssi_moc',
    title: 'Vyšší moc',
    body:
      `${us} neodpovídá za prodlení způsobené okolnostmi vyšší moci, které nemohl přiměřeně ovlivnit (výpadky infrastruktury a služeb třetích stran, kybernetické incidenty mimo jeho kontrolu, neposkytnutí součinnosti objednatelem); ` +
      `po dobu trvání takové překážky se ${extends_} přiměřeně prodlužují.`,
  }
}

const DILO: TemplateDefinition = {
  kind: 'dilo',
  title: 'Smlouva o dílo',
  articles: [
    {
      key: 'predmet',
      title: 'Předmět smlouvy',
      body:
        'Zhotovitel se zavazuje provést pro objednatele dílo: {{predmet_dila}}.\n\n' +
        'Objednatel se zavazuje dílo převzít a zaplatit za ně cenu podle článku Cena a platební podmínky.\n\n' +
        'Zhotovitel odpovídá za technickou realizaci díla v rozsahu sjednaném touto smlouvou. Zhotovitel neposkytuje záruku na konkrétní obchodní, marketingové ani ekonomické výsledky webu (návštěvnost, konverze, obrat, SEO pozice apod.); bližší úprava odpovědnosti je v článku Odpovědnost.',
    },
    {
      key: 'rozsah',
      title: 'Rozsah díla',
      body:
        '{{rozsah_dila}}\n\n' +
        'Cena díla zahrnuje rozsah podle této smlouvy. Za vícepráce se považují zejména nové sekce, funkcionality, integrace, automatizace či rozsáhlejší strukturální změny nad tento rozsah; drobné úpravy přirozeně náležející k dokončení díla se za vícepráce nepovažují. ' +
        'Vícepráce a jejich cena budou před provedením odsouhlaseny objednatelem prokazatelným způsobem (postačí e-mail).',
    },
    {
      key: 'termin',
      title: 'Termín a postup',
      body:
        'Zhotovitel dokončí dílo do {{termin_dokonceni}}.\n\n{{etapy}}\n\n' +
        'Konkrétní termíny jednotlivých fází budou průběžně komunikovány. Zhotovitel postupuje bez zbytečných průtahů.\n\n' +
        'Termín se prodlužuje o dobu, po kterou objednatel neposkytl součinnost podle článku Součinnost objednatele.',
    },
    {
      key: 'cena',
      title: 'Cena a platební podmínky',
      body:
        'Cena díla činí {{cena_dila}}. {{dph_veta}}\n\n' +
        'Záloha: {{zaloha}}\n\nDoplatek: {{doplatek}}\n\n' +
        'Faktury jsou splatné do {{splatnost_dni}} dnů od vystavení.\n\n{{prodleni}}',
    },
    {
      key: 'upravy',
      title: 'Připomínky a úpravy',
      body:
        'Počet kol připomínek, která jsou v ceně díla: {{pocet_kol_uprav}}.\n\n' +
        'Cena každého dalšího kola připomínek: {{cena_dalsiho_kola}}.',
    },
    {
      key: 'soucinnost',
      title: 'Součinnost objednatele',
      body:
        'Objednatel dodá podklady potřebné k provedení díla (zejména texty, fotografie, loga a přístupy) do {{soucinnost_lhuta}} od výzvy zhotovitele.\n\n' +
        '{{soucinnost_nasledky}}',
    },
    {
      key: 'predani',
      title: 'Předání a převzetí díla',
      body:
        'Zhotovitel dílo předá objednateli a vyzve ho k převzetí. Objednatel dílo přiměřeně zkontroluje a oznámí případné technické vady bránící běžnému užívání; zhotovitel je odstraní v přiměřené lhůtě.\n\n' +
        'Dílo se považuje za převzaté výslovným potvrzením objednatele, nebo okamžikem, kdy je objednatel začne fakticky užívat jako svůj provozní web bez vznesení relevantních výhrad k technickému dokončení, nejpozději však do {{lhuta_prevzeti}} od výzvy k převzetí, pokud se objednatel do té doby nevyjádří. ' +
        'Předáním přechází odpovědnost za běžný provoz díla na objednatele.\n\n' +
        'Zhotovitel bude v průběhu realizace průběžně evidovat veškerá hesla a API klíče související s projektem do sdíleného dokumentu, který bude nejpozději při předání díla zpřístupněn objednateli.\n\n' +
        'O předání a převzetí díla mohou strany sepsat předávací dokument.',
    },
    {
      key: 'prava',
      title: 'Autorská práva a zdrojový kód',
      body: '{{autorska_prava}}',
    },
    {
      key: 'zaruka',
      title: 'Záruka a vady',
      body: 'Vady díla, které se projeví do {{zarucni_doba}}, zhotovitel odstraní bezplatně.\n\n{{zaruka_vyjimky}}',
    },
    {
      key: 'odpovednost',
      title: 'Odpovědnost',
      body:
        'Zhotovitel odpovídá za technickou realizaci webu, sjednaných integrací a automatizací a za odstranění vlastních prokazatelných technických chyb podle článku Záruka a vady. ' +
        thirdParties('Zhotovitel') +
        '\n\nZhotovitel neodpovídá objednateli za škodu vzniklou v souvislosti s touto smlouvou nebo realizací díla, ledaže byla způsobena úmyslně nebo z hrubé nedbalosti zhotovitele, popřípadě jde o újmu na zdraví; v rozsahu, ve kterém právní předpisy neumožňují odpovědnost vyloučit, zůstává odpovědnost zhotovitele zachována. ' +
        'Strany se dohodly, že si za plnění této smlouvy neúčtují a nevyplácejí žádné smluvní pokuty ani penále; tím není dotčeno výše uvedené omezení odpovědnosti za škodu ani zákonný úrok z prodlení.\n\n' +
        operatorParagraph('Zhotovitel'),
    },
    {
      key: 'provoz',
      title: 'Provoz a náklady po předání',
      body:
        'Cena díla nezahrnuje pravidelné provozní náklady vznikající po předání (hosting, server, provoz automatizací, databáze, doména, e-mailové služby, poplatky platební brány, licence, předplatné, technická podpora nad rámec článku Záruka a vady, další vývoj apod.); tyto hradí objednatel, není-li písemně dohodnuto jinak. ' +
        'Je-li některá služba vedena přes účet zhotovitele, objednatel náklady uhradí, případně bude služba podle možností poskytovatele převedena na účet objednatele. ' +
        'Zhotovitel není povinen tyto náklady hradit ani udržovat v provozu služby, jejichž neuhrazením objednatel způsobí přerušení provozu.\n\n' +
        'Jakákoli další správa, údržba, aktualizace nebo rozvoj webu po předání díla (nad rámec bezplatných oprav podle článku Záruka a vady) je mimo rámec ceny díla a bude řešena samostatnou dohodou.',
    },
    personalData('Zhotovitel'),
    {
      key: 'odstoupeni',
      title: 'Odstoupení od smlouvy',
      body: '{{odstoupeni}}',
    },
    forceMajeure('Zhotovitel', 'termíny'),
    communication,
    closing('Zhotovitel', true, true),
  ],
  fields: [
    { key: 'predmet_dila', label: 'Co je dílo', type: 'longtext', required: true, source: 'project.subject', hint: 'Jednou větou, např. „nový web firmy“.' },
    { key: 'rozsah_dila', label: 'Rozsah díla', type: 'longtext', required: true, source: 'offer.scope', hint: 'Co dílo obsahuje, po bodech.' },
    { key: 'termin_dokonceni', label: 'Termín dokončení', type: 'date', required: true, source: 'project.deadline' },
    { key: 'etapy', label: 'Etapy', type: 'longtext', required: false, source: 'project.phases', optional: true },
    { key: 'cena_dila', label: 'Cena díla', type: 'money', required: true, source: 'offer.price' },
    vatField,
    rules('zaloha', 'Záloha (kolik a kdy)', 'longtext', 'Z Pravidel › Platby. Z přijaté nabídky se doplní procento.'),
    rules('doplatek', 'Doplatek (kdy)', 'longtext', 'Z Pravidel › Platby.'),
    rules('splatnost_dni', 'Splatnost faktur (dní)', 'number', 'Z Pravidel › Platby.'),
    rules('prodleni', 'Prodlení s platbou', 'longtext', 'Z Pravidel › Platby: úrok nebo pokuta, co když klient neplatí.'),
    rules('pocet_kol_uprav', 'Kola připomínek v ceně', 'number', 'Z Pravidel › Kola úprav.'),
    rules('cena_dalsiho_kola', 'Cena dalšího kola', 'text', 'Z Pravidel › Kola úprav, např. „individuálně podle rozsahu“.'),
    rules('soucinnost_lhuta', 'Lhůta na podklady', 'text', 'Z Pravidel › Součinnost klienta, např. „10 dnů“.'),
    rules('soucinnost_nasledky', 'Když klient podklady nedodá', 'longtext', 'Z Pravidel › Součinnost klienta.'),
    rules('lhuta_prevzeti', 'Lhůta na převzetí díla', 'text', 'Z Pravidel › Součinnost klienta, např. „10 pracovních dnů“.'),
    rules('autorska_prava', 'Autorská práva a kód', 'longtext', 'Z Pravidel › Autorská práva a kód.'),
    rules('zarucni_doba', 'Záruční doba', 'text', 'Z Pravidel › Záruka, např. „14 dnů od spuštění webu“.'),
    rules('zaruka_vyjimky', 'Co se za vadu nepovažuje', 'longtext', 'Z Pravidel › Záruka.'),
    rules('odstoupeni', 'Odstoupení', 'longtext', 'Z Pravidel › Odstoupení: rozpracovaná práce, záloha.'),
    channelField,
    disputesField,
    closingExtra,
  ],
}

const SPRAVA: TemplateDefinition = {
  kind: 'sprava',
  title: 'Smlouva o správě webu',
  articles: [
    {
      key: 'predmet',
      title: 'Předmět smlouvy',
      body:
        'Poskytovatel se zavazuje zajišťovat pro objednatele správu webu {{web_adresa}} v rozsahu podle článku Co správa obsahuje.\n\n' +
        'Objednatel se zavazuje platit za správu cenu podle článku Cena a platby.\n\n' +
        'Poskytovatel odpovídá za řádnou odbornou péči při správě webu. Neposkytuje záruku na konkrétní obchodní, marketingové ani ekonomické výsledky webu (návštěvnost, konverze, obrat, SEO pozice apod.); bližší úprava odpovědnosti je v článku Odpovědnost.',
    },
    {
      key: 'obsah',
      title: 'Co správa obsahuje',
      body:
        '{{co_obsahuje}}\n\nPráci nad tento rozsah provede poskytovatel jen po dohodě s objednatelem, za cenu {{cena_prace_navic}}. ' +
        'Práce nad rozsah a její cena budou před provedením odsouhlaseny objednatelem prokazatelným způsobem (postačí e-mail).',
    },
    {
      key: 'reakce',
      title: 'Reakční doba',
      body: 'Chybu webu nahlášenou objednatelem a úpravu v rámci správy poskytovatel vyřeší do {{reakcni_doba}}.',
    },
    {
      key: 'cena',
      title: 'Cena a platby',
      body:
        'Cena správy činí {{cena_mesicne}} měsíčně. {{dph_veta}}\n\n' +
        'Fakturace: {{fakturace}}\n\nFaktury jsou splatné do {{splatnost_dni}} dnů od vystavení.\n\n{{prodleni}}',
    },
    {
      key: 'soucinnost',
      title: 'Součinnost objednatele',
      body:
        'Objednatel zajistí poskytovateli přístupy potřebné ke správě webu a bez zbytečného odkladu mu oznámí změny, které se webu týkají.\n\n' +
        'Poskytovatel průběžně eviduje veškerá hesla a API klíče související s webem ve sdíleném dokumentu, který objednateli zpřístupní na jeho žádost, nejpozději ke dni skončení správy.',
    },
    {
      key: 'doba',
      title: 'Doba trvání a výpověď',
      body:
        'Správa začíná {{zacatek_spravy}}. Smlouva se uzavírá {{doba_trvani}}.\n\n' +
        'Výpovědní doba činí {{vypovedni_doba}}. Výpověď musí mít písemnou podobu.',
    },
    {
      key: 'odpovednost',
      title: 'Odpovědnost',
      body: thirdParties('Poskytovatel') + '\n\n{{odpovednost}}\n\n' + operatorParagraph('Poskytovatel'),
    },
    {
      key: 'provoz',
      title: 'Náklady na služby třetích stran',
      body:
        'Cena správy nezahrnuje náklady na služby třetích stran, které nejsou uvedené v článku Co správa obsahuje (např. doména, poplatky platební brány, licence a předplatné); tyto hradí objednatel, není-li písemně dohodnuto jinak. ' +
        'Je-li některá služba vedena přes účet poskytovatele, objednatel náklady uhradí, případně bude služba podle možností poskytovatele převedena na účet objednatele.',
    },
    personalData('Poskytovatel'),
    forceMajeure('Poskytovatel', 'lhůty'),
    communication,
    closing('Poskytovatel', true, true),
  ],
  fields: [
    { key: 'web_adresa', label: 'Adresa webu', type: 'text', required: true, source: 'project.url' },
    rules('co_obsahuje', 'Co je v měsíční ceně', 'longtext', 'Z Pravidel › Správa webu: aktualizace, zálohy, hodiny úprav.'),
    rules('cena_prace_navic', 'Cena práce nad rozsah', 'text', 'Z Pravidel › Správa webu, např. „individuálně podle rozsahu“.'),
    rules('reakcni_doba', 'Reakční doba', 'text', 'Z Pravidel › Správa webu.'),
    { key: 'cena_mesicne', label: 'Cena za měsíc', type: 'money', required: true, source: 'offer.management' },
    vatField,
    rules('fakturace', 'Jak se fakturuje', 'text', 'Z Pravidel › Platby: měsíčně / ročně předem.'),
    rules('splatnost_dni', 'Splatnost faktur (dní)', 'number', 'Z Pravidel › Platby.'),
    rules('prodleni', 'Prodlení s platbou', 'longtext', 'Z Pravidel › Platby.'),
    { key: 'zacatek_spravy', label: 'Začátek správy', type: 'date', required: true, source: 'manual' },
    rules('doba_trvani', 'Na jak dlouho', 'text', 'Např. „na dobu neurčitou“.'),
    rules('vypovedni_doba', 'Výpovědní doba', 'text', 'Z Pravidel › Správa webu.'),
    rules('odpovednost', 'Odpovědnost', 'longtext', 'Z Pravidel › Správa webu.'),
    channelField,
    disputesField,
    closingExtra,
  ],
}

const NDA: TemplateDefinition = {
  kind: 'nda',
  title: 'Dohoda o mlčenlivosti',
  articles: [
    {
      key: 'ucel',
      title: 'Účel dohody',
      body: 'Strany spolu jednají o spolupráci: {{ucel}}. Při tom si mohou předat informace, které nejsou veřejně známé.',
    },
    {
      key: 'duverne',
      title: 'Důvěrné informace',
      body:
        'Důvěrné jsou informace, které si strany předají v souvislosti s účelem podle článku 1, ať ústně, písemně nebo elektronicky, ' +
        'pokud nejsou veřejně dostupné a pokud je druhá strana prokazatelně neznala už dříve.\n\n{{rozsah_mlcenlivosti}}',
    },
    {
      key: 'povinnosti',
      title: 'Povinnosti',
      body:
        'Strana, která důvěrné informace dostane, je použije jen k účelu podle článku 1, nezpřístupní je třetím osobám a chrání je alespoň tak, jako chrání své vlastní.',
    },
    {
      key: 'vyjimky',
      title: 'Výjimky',
      body:
        'Povinnost mlčenlivosti se nevztahuje na informace, které je strana povinna sdělit podle zákona nebo rozhodnutí úřadu. O takovém sdělení druhou stranu bez odkladu informuje, pokud jí to zákon nezakazuje.',
    },
    {
      key: 'trvani',
      title: 'Doba trvání',
      body: 'Povinnost mlčenlivosti trvá {{doba_mlcenlivosti}}.',
    },
    {
      key: 'pokuta',
      title: 'Smluvní pokuta',
      body: '{{smluvni_pokuta}}',
    },
    closing('Dodavatel'),
  ],
  fields: [
    { key: 'ucel', label: 'Účel (o čem jednáte)', type: 'longtext', required: true, source: 'project.subject' },
    rules('rozsah_mlcenlivosti', 'Kdo mlčí (jednostranná / oboustranná)', 'longtext', 'Z Pravidel › NDA.'),
    rules('doba_mlcenlivosti', 'Jak dlouho', 'text', 'Z Pravidel › NDA, např. „po dobu spolupráce a jeden rok po jejím skončení“.'),
    rules('smluvni_pokuta', 'Smluvní pokuta', 'longtext', 'Z Pravidel › NDA: výše, nebo že pokuta není.'),
    disputesField,
    closingExtra,
  ],
}

const VLASTNI: TemplateDefinition = {
  kind: 'vlastni',
  title: 'Smlouva',
  articles: [
    { key: 'predmet', title: 'Předmět smlouvy', body: '{{predmet}}' },
    closing('Dodavatel', false),
  ],
  fields: [
    { key: 'predmet', label: 'Předmět smlouvy', type: 'longtext', required: true, source: 'manual' },
    closingExtra,
  ],
}

export const DEFAULT_TEMPLATES: Record<TemplateKind, TemplateDefinition> = {
  dilo: DILO,
  sprava: SPRAVA,
  nda: NDA,
  vlastni: VLASTNI,
}

/** Prázdná šablona pro nahranou smlouvu bez druhu. */
export const EMPTY_TEMPLATE_FIELDS: ContractFieldDef[] = [closingExtra]

/** Dodatek (R-205): jen popis změny; strany a číslo původní smlouvy jdou z hlavičky. */
export const AMENDMENT_FIELDS: ContractFieldDef[] = [
  { key: 'zmena', label: 'Co se mění', type: 'longtext', required: true, source: 'manual', hint: 'Které články a jak, třeba nový termín nebo rozšíření rozsahu.' },
  closingExtra,
]
