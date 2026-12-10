import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { EmptyState } from '@/components/ws/brand'
import { Card, CardHead } from '@/components/admin/card'
import { DiaryAddItem } from '@/components/admin/diary/add-item'
import { DiaryItemList } from '@/components/admin/diary/item-list'
import { DiaryReflection } from '@/components/admin/diary/day-reflection'
import { MoveAllButton, PlannedButton } from '@/components/admin/diary/plan-actions'
import { loadDiaryDays, type DiaryDays } from '@/lib/admin/diary/store'
import { diaryCompletion, openDiaryItems, parseDiaryView, type DiaryItem, type DiaryView } from '@/lib/admin/diary/model'
import { addDays, formatDayLong, pragueParts } from '@/lib/ws/time'

/**
 * Efektivita — deník a úkolníček (R-189). Přes den „Dnes" (odškrtávání,
 * poznámky), od 17:00 „Plánovat zítřek": vlevo nesplněné z dneška (Na zítra,
 * přetažení), vpravo zítřek a jedna hlavní akce „Zítřek je naplánovaný".
 */

export const DIARY_PATH = '/dashboard/efektivita'

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

function viewNav(view: DiaryView) {
  const items: { key: DiaryView; label: string }[] = [
    { key: 'dnes', label: 'Dnes' },
    { key: 'zitra', label: 'Plánovat zítřek' },
  ]
  return (
    <PillNav
      label="Pohledy deníku"
      variant="segmented"
      items={items.map((i) => ({ key: i.key, label: i.label, href: `${DIARY_PATH}?pohled=${i.key}`, active: i.key === view }))}
    />
  )
}

const splitPriorities = (items: DiaryItem[]) => ({
  priorities: items.filter((i) => i.isPriority && i.status !== 'moved'),
  rest: items.filter((i) => !i.isPriority && i.status !== 'moved'),
})

function DayLists({ day, items, acceptFrom, emptyHint }: { day: string; items: DiaryItem[]; acceptFrom?: string; emptyHint: string }) {
  const { priorities, rest } = splitPriorities(items)
  if (priorities.length === 0 && rest.length === 0) {
    return (
      <DiaryItemList
        day={day}
        items={[]}
        acceptFrom={acceptFrom}
        empty={<li className="rounded-box border border-dashed border-navy-100 px-4 py-6 text-center text-sm text-quiet">{emptyHint}</li>}
      />
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {priorities.length > 0 && (
        <div>
          <p className="mb-1 text-sm font-semibold text-ink">Nejdůležitější</p>
          <DiaryItemList day={day} items={priorities} acceptFrom={acceptFrom} />
        </div>
      )}
      <div>
        {priorities.length > 0 && rest.length > 0 && <p className="mb-1 text-sm font-semibold text-ink">Další úkoly</p>}
        <DiaryItemList day={day} items={rest} acceptFrom={acceptFrom} />
      </div>
    </div>
  )
}

export async function DiaryScreen({ params, now = new Date() }: { params: Params; now?: Date }) {
  const { date: today, minutes } = pragueParts(now)
  const data = await loadDiaryDays([today, addDays(today, 1)])
  return <DiaryScreenView data={data} today={today} view={parseDiaryView(one(params.pohled), minutes)} />
}

/** Vykreslení bez načítání (stránka i ukázka s vymyšlenými daty). */
export function DiaryScreenView({ data, today, view }: { data: DiaryDays; today: string; view: DiaryView }) {
  const tomorrow = addDays(today, 1)

  const todayItems = data.items[today] ?? []
  const tomorrowItems = data.items[tomorrow] ?? []
  const done = diaryCompletion(todayItems)
  const subtitle =
    done.planned > 0 ? `${formatDayLong(today)} · hotovo ${done.done} z ${done.planned}` : `${formatDayLong(today)}`

  if (!data.available) {
    return (
      <PageShell width="default">
        <PageHeader title="Efektivita" subtitle={subtitle} subtitleFont="sans" />
        <EmptyState
          size="large"
          title="Deník čeká na nastavení"
          description="V databázi chybí tabulky deníku (migrace 175). Po jejím spuštění tu půjde plánovat a odškrtávat úkoly."
        />
      </PageShell>
    )
  }

  if (view === 'zitra') {
    const leftover = openDiaryItems(todayItems)
    return (
      <PageShell width="default">
        <PageHeader title="Efektivita" subtitle={subtitle} subtitleFont="sans" />
        {viewNav('zitra')}
        {/* Telefon: nesplněné → zítřek → hodnocení. Počítač: vlevo dnešek, vpravo zítřek. */}
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Card className="min-w-0 lg:col-start-1 lg:row-start-1">
            <CardHead
              title="Dnes nesplněno"
              hint={leftover.length > 0 ? 'Co má smysl, pošlete na zítřek. Zbytek zahoďte, nebo nechte tady.' : undefined}
              action={<MoveAllButton ids={leftover.map((i) => i.id)} toDay={tomorrow} />}
            />
            {leftover.length > 0 ? (
              <DiaryItemList day={today} items={leftover} moveTo={tomorrow} />
            ) : (
              <p className="text-sm text-quiet">
                {done.planned > 0 ? 'Všechno z dneška je hotové nebo vyřešené.' : 'Na dnešek nebylo nic naplánované.'}
              </p>
            )}
          </Card>

          <Card className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <CardHead title={`Zítra · ${formatDayLong(tomorrow)}`} hint="Hvězdička označí 1–3 nejdůležitější věci." />
            <div className="flex flex-col gap-4">
              <DiaryAddItem day={tomorrow} placeholder="Co zítra udělat?" />
              <DayLists day={tomorrow} items={tomorrowItems} acceptFrom={today} emptyHint="Zatím nic. Napište první úkol, nebo sem přetáhněte nesplněný z dneška." />
              <div className="border-t border-navy-100 pt-4">
                <PlannedButton day={tomorrow} plannedAt={data.days[tomorrow].plannedAt} count={tomorrowItems.length} />
              </div>
            </div>
          </Card>

          <Card className="min-w-0 lg:col-start-1 lg:row-start-2">
            <CardHead title="Dnešní den" />
            <DiaryReflection day={data.days[today]} showRating showNotes />
          </Card>
        </div>
      </PageShell>
    )
  }

  return (
    <PageShell width="narrow">
      <PageHeader title="Efektivita" subtitle={subtitle} subtitleFont="sans" />
      {viewNav('dnes')}
      <Card className="min-w-0">
        <CardHead
          title="Úkoly na dnešek"
          hint={
            done.prioritiesPlanned > 0
              ? `Nejdůležitější: ${done.prioritiesDone} z ${done.prioritiesPlanned} hotovo.`
              : 'Hvězdička označí 1–3 nejdůležitější věci dne.'
          }
        />
        <div className="flex flex-col gap-4">
          <DayLists day={today} items={todayItems} emptyHint="Na dnešek nic naplánovaného. Napište první úkol níž." />
          <DiaryAddItem day={today} placeholder="Nový úkol na dnešek" />
        </div>
      </Card>
      <Card className="min-w-0">
        <CardHead title="Zápisník" />
        <DiaryReflection day={data.days[today]} showRating={false} />
      </Card>
    </PageShell>
  )
}
