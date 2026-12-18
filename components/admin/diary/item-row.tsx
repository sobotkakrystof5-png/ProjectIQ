'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Check, CircleHelp, GripVertical, Link2, MoreHorizontal, Star, X } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DIARY_MOVED_WARN, DIARY_TEXT_MAX, type DiaryItem, type DiaryLink } from '@/lib/admin/diary/model'
import { cn } from '@/lib/utils'

/**
 * Jeden úkol deníku (R-189): odškrtnutí jedním klepnutím, text k úpravě,
 * hvězdička priority, návrh odkazu na klienta a nabídka dalších akcí.
 * Volá jen předané funkce; zápis, Zpět a obnovení řeší seznam.
 */

export type DiaryRowActions = {
  toggleDone(item: DiaryItem): void
  togglePriority(item: DiaryItem): void
  rename(item: DiaryItem, text: string): void
  drop(item: DiaryItem): void
  remove(item: DiaryItem): void
  link(item: DiaryItem, action: 'confirm' | 'remove'): void
  /** Jen ve sloupci „Dnes nesplněno" při plánování. */
  moveToTomorrow?(item: DiaryItem): void
}

export function linkHref(link: DiaryLink): string | null {
  if (link.kind === 'contact') return `/dashboard/kontakty/${link.id}`
  if (link.kind === 'project') return `/dashboard/${link.id}`
  return null
}

const ICON = { size: 18, strokeWidth: 1.5, 'aria-hidden': true } as const

export function DiaryItemRow({
  item,
  actions,
  busy,
  draggable,
  onDragStart,
}: {
  item: DiaryItem
  actions: DiaryRowActions
  busy: boolean
  draggable?: boolean
  onDragStart?: (e: React.DragEvent<HTMLLIElement>) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.text)
  const done = item.status === 'done'
  const dropped = item.status === 'dropped'
  const settled = done || dropped

  const save = () => {
    setEditing(false)
    const text = draft.trim()
    if (text && text !== item.text) actions.rename(item, text)
    else setDraft(item.text)
  }

  const href = item.link ? linkHref(item.link) : null

  return (
    <li
      data-diary-id={item.id}
      draggable={draggable && !editing}
      onDragStart={onDragStart}
      className={cn(
        'group flex items-start gap-1 rounded-chip py-1 pr-1 transition-colors duration-200 ease-zq hover:bg-navy-50/60 dark:hover:bg-navy-900',
        busy && 'opacity-60',
      )}
    >
      {draggable && (
        <span className="hidden h-11 w-5 shrink-0 cursor-grab items-center justify-center text-navy-300 lg:flex" aria-hidden>
          <GripVertical size={16} strokeWidth={1.5} />
        </span>
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Vrátit „${item.text}" mezi nesplněné` : `Hotovo: ${item.text}`}
        disabled={busy || dropped}
        onClick={() => actions.toggleDone(item)}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-500"
      >
        <span
          className={cn(
            'flex h-6 w-6 items-center justify-center rounded-tiny border-2 transition-colors duration-300 ease-zq',
            done ? 'border-navy-700 bg-navy-700 text-white' : 'border-navy-300 bg-surface',
          )}
        >
          {done && <Check size={16} strokeWidth={2.5} aria-hidden />}
        </span>
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1 py-2.5">
        {editing ? (
          <input
            autoFocus
            value={draft}
            maxLength={DIARY_TEXT_MAX}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save()
              if (e.key === 'Escape') {
                setDraft(item.text)
                setEditing(false)
              }
            }}
            aria-label="Upravit úkol"
            className="-my-1 h-9 w-full rounded-tiny border border-navy-300 bg-surface px-2 text-[15px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          />
        ) : (
          <button
            type="button"
            onClick={() => !settled && setEditing(true)}
            className={cn(
              '-my-2.5 min-h-11 w-fit max-w-full py-2.5 text-left text-[15px] leading-snug break-words',
              done && 'text-quiet line-through decoration-navy-300',
              dropped && 'text-quiet line-through',
              !settled && 'text-ink',
              item.isPriority && !settled && 'font-semibold',
            )}
            aria-label={settled ? item.text : `Upravit: ${item.text}`}
          >
            {item.text}
          </button>
        )}

        {(item.uncertain || item.movedCount > 0 || item.link || dropped) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {dropped && <span className="text-xs text-quiet">Zahozeno</span>}
            {item.uncertain && !settled && (
              <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-navy-300 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-navy-700 dark:text-navy-200">
                <CircleHelp size={13} strokeWidth={1.5} aria-hidden />
                Zkontrolujte přepis
              </span>
            )}
            {item.movedCount > 0 && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 font-num text-xs whitespace-nowrap',
                  item.movedCount >= DIARY_MOVED_WARN && !settled ? 'bg-danger/10 text-danger' : 'bg-navy-50 text-quiet dark:bg-navy-900',
                )}
                title={item.movedCount >= DIARY_MOVED_WARN ? 'Udělat, dát na konkrétní den, nebo zahodit?' : undefined}
              >
                přesunuto {item.movedCount}×
              </span>
            )}
            {item.link && item.link.state === 'confirmed' && href && (
              <Link
                href={href}
                className="relative inline-flex min-h-7 max-w-full items-center gap-1 rounded-full border border-navy-100 px-2 text-xs font-medium text-navy-700 after:absolute after:inset-x-0 after:-inset-y-2 after:content-[''] hover:border-navy-300 dark:text-navy-200"
              >
                <Link2 size={13} strokeWidth={1.5} className="shrink-0" aria-hidden />
                <span className="truncate">{item.link.label}</span>
              </Link>
            )}
            {item.link && item.link.state === 'suggested' && !settled && (
              <span className="flex min-w-0 max-w-full items-center gap-1 rounded-full border border-dashed border-navy-300 pl-2 text-xs text-quiet">
                <Link2 size={13} strokeWidth={1.5} className="shrink-0" aria-hidden />
                <span className="min-w-0 truncate">{item.link.label}?</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => actions.link(item, 'confirm')}
                  aria-label={`Propojit s: ${item.link.label}`}
                  className="relative flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full font-semibold text-navy-700 after:absolute after:-inset-2 after:content-[''] hover:bg-navy-50 sm:px-2 dark:text-navy-200"
                >
                  <Check size={14} strokeWidth={2} className="sm:hidden" aria-hidden />
                  <span className="hidden sm:inline">Propojit</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => actions.link(item, 'remove')}
                  aria-label="Nepropojovat"
                  className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full after:absolute after:-inset-2 after:content-[''] hover:bg-navy-50"
                >
                  <X size={13} strokeWidth={1.5} aria-hidden />
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      {actions.moveToTomorrow && !settled && (
        <button
          type="button"
          disabled={busy}
          onClick={() => actions.moveToTomorrow?.(item)}
          aria-label={`Na zítra: ${item.text}`}
          className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full text-sm font-semibold text-navy-700 hover:bg-navy-50 sm:px-3 dark:text-navy-200 dark:hover:bg-navy-800"
        >
          <span className="hidden sm:inline">Na zítra</span>
          <ArrowRight size={18} strokeWidth={1.5} aria-hidden />
        </button>
      )}

      {!settled && (
        <button
          type="button"
          aria-pressed={item.isPriority}
          aria-label={item.isPriority ? 'Zrušit prioritu' : 'Udělat z úkolu prioritu'}
          disabled={busy}
          onClick={() => actions.togglePriority(item)}
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-navy-50 dark:hover:bg-navy-800',
            item.isPriority ? 'text-navy-700 dark:text-navy-200' : 'text-navy-300',
          )}
        >
          <Star {...ICON} fill={item.isPriority ? 'currentColor' : 'none'} />
        </button>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={busy}
          aria-label="Další akce s úkolem"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-quiet hover:bg-navy-50 dark:hover:bg-navy-800"
        >
          <MoreHorizontal {...ICON} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!settled && <DropdownMenuItem onSelect={() => setEditing(true)}>Upravit text</DropdownMenuItem>}
          {dropped ? (
            <DropdownMenuItem onSelect={() => actions.toggleDone({ ...item, status: 'done' })}>Vrátit mezi nesplněné</DropdownMenuItem>
          ) : (
            !done && <DropdownMenuItem onSelect={() => actions.drop(item)}>Zahodit (nebudu dělat)</DropdownMenuItem>
          )}
          {item.link && <DropdownMenuItem onSelect={() => actions.link(item, 'remove')}>Odebrat propojení</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => actions.remove(item)} className="text-danger focus:text-danger">
            Smazat
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}
