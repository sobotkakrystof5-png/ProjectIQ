'use client'

import { useEffect, useState } from 'react'
import { ExternalLink, MessageSquarePlus } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ImageWithComments } from '@/components/portal/gallery'
import { clientMediaUrl, takenLabel, type MediaItem } from '@/lib/project-media/model'
import type { ImagePin } from '@/lib/project-documents/model'
import { safeHttpUrl } from '@/lib/security/html'

/**
 * Živá verze webu v prostoru klienta (KP23, R-162): velký snímek s přepínačem
 * Počítač / Telefon, datem snímku a odkazem na skutečný web. Snímky dělá
 * ZakazIQ sám a obnovuje je po hlášení o práci. Klient do snímku může kliknout
 * a napsat, co změnit (KP24, N5); okomentovaný snímek se při obnově nesmaže.
 */

type Device = 'pc' | 'tel'

export function LivePreview({
  projectName,
  url,
  pc,
  tel,
  showName,
  pins = [],
}: {
  projectName: string
  url: string | null
  pc: MediaItem | null
  tel: MediaItem | null
  /** Název zakázky v nadpisu jen tam, kde běží víc zakázek. */
  showName?: boolean
  /** Komentáře klienta do obrázků (stačí všechny, vybere se podle snímku). */
  pins?: ImagePin[]
}) {
  const both = Boolean(pc && tel)
  const [device, setDevice] = useState<Device>(pc ? 'pc' : 'tel')
  const [commenting, setCommenting] = useState(false)

  // Na úzké obrazovce je přirozenější nejdřív telefon (až po načtení, ať se HTML neliší).
  useEffect(() => {
    if (pc && tel && window.matchMedia('(max-width: 639px)').matches) setDevice('tel')
  }, [pc, tel])

  const shown = device === 'pc' ? pc : tel
  if (!shown) return null
  const link = safeHttpUrl(url, { httpsOnly: true })
  const label = device === 'pc' ? 'na počítači' : 'na telefonu'
  const shownPins = pins.filter((p) => p.mediaId === shown.id)

  return (
    <section className="rounded-box border border-navy-100 bg-surface p-5" aria-labelledby={`zive-${shown.projectId}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`zive-${shown.projectId}`} className="text-base font-semibold text-ink">
          Živá verze{showName ? ` · ${projectName}` : ''}
        </h2>
        {both && (
          <div role="tablist" aria-label="Zařízení" className="inline-flex rounded-chip border border-navy-100 p-0.5">
            {(['pc', 'tel'] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={device === d}
                onClick={() => setDevice(d)}
                className={`min-h-11 rounded-chip px-4 text-sm font-medium ${device === d ? 'bg-navy-700 text-white' : 'text-ink hover:bg-navy-50'}`}
              >
                {d === 'pc' ? 'Počítač' : 'Telefon'}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={`mt-4 ${device === 'tel' ? 'mx-auto max-w-[260px]' : ''}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={clientMediaUrl(shown.id)}
          alt={`Snímek vašeho webu ${label}`}
          width={shown.width ?? undefined}
          height={shown.height ?? undefined}
          className="h-auto w-full rounded-box border border-navy-100"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-quiet">Snímek z {takenLabel(shown.takenAt)}. Skutečný web se mohl od té doby změnit.</span>
        <button
          type="button"
          onClick={() => setCommenting(true)}
          className="inline-flex min-h-11 items-center gap-1.5 font-medium text-ink hover:underline"
        >
          <MessageSquarePlus size={14} strokeWidth={1.5} aria-hidden="true" />
          {shownPins.length > 0 ? `Komentáře (${shownPins.length})` : 'Napsat, co změnit'}
        </button>
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 font-medium text-ink hover:underline"
          >
            <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
            Otevřít web
          </a>
        )}
      </div>

      <Dialog open={commenting} onOpenChange={setCommenting}>
        <DialogContent className="max-h-[95dvh] max-w-4xl overflow-y-auto">
          <DialogTitle className="pr-10">Živá verze {label}</DialogTitle>
          <DialogDescription className="sr-only">Snímek vašeho webu. Kliknutím do obrázku napíšete, co v tom místě změnit.</DialogDescription>
          {commenting && <ImageWithComments key={shown.id} item={shown} pins={shownPins} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}
