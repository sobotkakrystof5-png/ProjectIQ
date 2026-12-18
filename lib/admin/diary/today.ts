import 'server-only'
import { loadDiaryDays } from '@/lib/admin/diary/store'
import { DIARY_EVENING_FROM, diaryCompletion, sortDiaryItems, type DiaryCompletion, type DiaryItem } from '@/lib/admin/diary/model'
import { addDays, pragueParts } from '@/lib/ws/time'

/**
 * Deník na Dnes (R-189): dnešní priority a kolik je hotovo, večer připomínka
 * naplánovat zítřek. Jeden požadavek, zvlášť od zbytku Dnes. Bez migrace 175 `null`.
 */

export type DiaryToday = {
  today: string
  completion: DiaryCompletion
  /** Priority, a když žádné nejsou, první čekající úkoly (nejvýš 3). */
  top: DiaryItem[]
  /** Večer (od 17:00) a zítřek ještě nemá úkoly ani „naplánováno". */
  planTomorrow: boolean
}

export async function loadDiaryToday(now: Date = new Date()): Promise<DiaryToday | null> {
  const { date: today, minutes } = pragueParts(now)
  const tomorrow = addDays(today, 1)
  const data = await loadDiaryDays([today, tomorrow])
  if (!data.available) return null
  const items = (data.items[today] ?? []).filter((i) => i.status !== 'moved' && i.status !== 'dropped')
  const priorities = items.filter((i) => i.isPriority)
  const top = sortDiaryItems(priorities.length > 0 ? priorities : items.filter((i) => i.status === 'open')).slice(0, 3)
  const tomorrowEmpty = (data.items[tomorrow] ?? []).length === 0 && !data.days[tomorrow].plannedAt
  return {
    today,
    completion: diaryCompletion(data.items[today] ?? []),
    top,
    planTomorrow: minutes >= DIARY_EVENING_FROM && tomorrowEmpty,
  }
}
