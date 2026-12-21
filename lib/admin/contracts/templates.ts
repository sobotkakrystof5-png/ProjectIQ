import type { ContractArticle, ContractFieldDef, ContractKind, TemplateKind } from './model'

/**
 * Výchozí šablony tří druhů smluv a vlastní smlouvy (R-205, D-SM1).
 *
 * NÁVRH OSNOVY K ODSOUHLASENÍ (SM01): Kryštof vzory zatím neposlal, takže
 * tohle je navržená osnova článků. Žádná obchodní hodnota (procento zálohy,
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
export const DEFAULT_TEMPLATES_VERSION = 1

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

function closing(us: string): ContractArticle {
  return {
    key: 'zaver',
    title: 'Závěrečná ustanovení',
    body:
      `Smlouva nabývá platnosti a účinnosti dnem podpisu oběma stranami. Měnit ji lze jen písemnými dodatky podepsanými oběma stranami.\n\n` +
      `Práva a povinnosti, které smlouva neupravuje, se řídí zákonem č. 89/2012 Sb., občanský zákoník.\n\n` +
      `${us} smlouvu podepisuje elektronicky; každá strana dostane její PDF.\n\n{{zaver_doplnek}}`,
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
        'Objednatel se zavazuje dílo převzít a zaplatit za ně cenu podle článku Cena a platební podmínky.',
    },
    {
      key: 'rozsah',
      title: 'Rozsah díla',
      body:
        '{{rozsah_dila}}\n\n' +
        'Co v rozsahu výslovně uvedené není, cena díla nezahrnuje; takovou práci zhotovitel provede jen po dohodě s objednatelem.',
    },
    {
      key: 'termin',
      title: 'Termín a postup',
      body:
        'Zhotovitel dokončí dílo do {{termin_dokonceni}}.\n\n{{etapy}}\n\n' +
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
        'Zhotovitel dílo předá objednateli a vyzve ho k převzetí. Objednatel se k dílu vyjádří do {{lhuta_prevzeti}} od výzvy.\n\n' +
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
      body: 'Vady díla, které se projeví do {{zarucni_doba}} od převzetí, zhotovitel odstraní bezplatně.\n\n{{zaruka_vyjimky}}',
    },
    {
      key: 'odstoupeni',
      title: 'Odstoupení od smlouvy',
      body: '{{odstoupeni}}',
    },
    closing('Zhotovitel'),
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
    rules('cena_dalsiho_kola', 'Cena dalšího kola', 'money', 'Z Pravidel › Kola úprav.'),
    rules('soucinnost_lhuta', 'Lhůta na podklady', 'text', 'Z Pravidel › Součinnost klienta, např. „10 dnů“.'),
    rules('soucinnost_nasledky', 'Když klient podklady nedodá', 'longtext', 'Z Pravidel › Součinnost klienta.'),
    rules('lhuta_prevzeti', 'Lhůta na vyjádření k dílu', 'text', 'Např. „7 dnů“.'),
    rules('autorska_prava', 'Autorská práva a kód', 'longtext', 'Z Pravidel › Autorská práva a kód.'),
    rules('zarucni_doba', 'Záruční doba', 'text', 'Z Pravidel › Záruka, např. „3 měsíců“.'),
    rules('zaruka_vyjimky', 'Co se za vadu nepovažuje', 'longtext', 'Z Pravidel › Záruka.'),
    rules('odstoupeni', 'Odstoupení', 'longtext', 'Z Pravidel › Odstoupení: rozpracovaná práce, záloha.'),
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
        'Objednatel se zavazuje platit za správu cenu podle článku Cena a platby.',
    },
    {
      key: 'obsah',
      title: 'Co správa obsahuje',
      body: '{{co_obsahuje}}\n\nPráci nad tento rozsah provede poskytovatel jen po dohodě s objednatelem, za cenu {{cena_prace_navic}}.',
    },
    {
      key: 'reakce',
      title: 'Reakční doba',
      body: 'Na chybu webu nahlášenou objednatelem poskytovatel zareaguje do {{reakcni_doba}}.',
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
        'Objednatel zajistí poskytovateli přístupy potřebné ke správě webu a bez zbytečného odkladu mu oznámí změny, které se webu týkají.',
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
      body: '{{odpovednost}}',
    },
    closing('Poskytovatel'),
  ],
  fields: [
    { key: 'web_adresa', label: 'Adresa webu', type: 'text', required: true, source: 'project.url' },
    rules('co_obsahuje', 'Co je v měsíční ceně', 'longtext', 'Z Pravidel › Správa webu: aktualizace, zálohy, hodiny úprav.'),
    rules('cena_prace_navic', 'Cena práce nad rozsah', 'text', 'Např. hodinová sazba.'),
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
      body: 'Povinnost mlčenlivosti trvá {{doba_mlcenlivosti}} od podpisu dohody.',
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
    rules('doba_mlcenlivosti', 'Jak dlouho', 'text', 'Z Pravidel › NDA, např. „3 roky“.'),
    rules('smluvni_pokuta', 'Smluvní pokuta', 'longtext', 'Z Pravidel › NDA: výše, nebo že pokuta není.'),
    closingExtra,
  ],
}

const VLASTNI: TemplateDefinition = {
  kind: 'vlastni',
  title: 'Smlouva',
  articles: [
    { key: 'predmet', title: 'Předmět smlouvy', body: '{{predmet}}' },
    closing('Dodavatel'),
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
