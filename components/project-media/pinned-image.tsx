/* eslint-disable @next/next/no-img-element */
import { cn } from '@/lib/utils'

/**
 * Obrázek se špendlíky z komentářů klienta (KP24, N5). Špendlíky jsou
 * očíslované v pořadí komentářů; poloha je podíl šířky a výšky, takže sedí
 * na jakékoli velikosti obrázku. Obrázek se nikdy neořezává (jinak by
 * špendlíky ukazovaly jinam).
 */

export interface PinMark {
  key: string
  x: number
  y: number
  /** Krátký popis pro čtečku a bublinu. */
  title: string
  /** Nový špendlík, který klient teprve umisťuje. */
  draft?: boolean
}

export function PinnedImage({
  src,
  alt,
  width,
  height,
  pins,
  className,
  imgClassName,
}: {
  src: string
  alt: string
  width?: number | null
  height?: number | null
  pins: PinMark[]
  className?: string
  imgClassName?: string
}) {
  return (
    <span className={cn('relative block', className)}>
      <img src={src} alt={alt} width={width ?? undefined} height={height ?? undefined} loading="lazy" className={cn('block h-auto w-full', imgClassName)} />
      {pins.map((p, i) => (
        <span
          key={p.key}
          title={p.title}
          className={cn(
            'pointer-events-none absolute flex h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white px-1 text-xs font-semibold shadow',
            p.draft ? 'bg-navy-700 text-white' : 'bg-signal text-signal-ink',
          )}
          style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
        >
          <span aria-hidden="true">{p.draft ? '+' : i + 1}</span>
          <span className="sr-only">{p.title}</span>
        </span>
      ))}
    </span>
  )
}
