import { pinCrop } from '@/lib/project-documents/model'

/**
 * Výřez obrázku kolem špendlíku z komentáře klienta (KP24, N5). Obrázek je
 * zvětšený a posunutý tak, aby bod byl vidět; tečka ukazuje, kam klient
 * klikl. Obrázek vydává naše routa (CSP `img-src 'self'` beze změny).
 */

export interface PinPreview {
  src: string
  x: number
  y: number
  /** Poměr stran obrázku „šířka / výška"; bez rozměrů 4 / 3. */
  ratio: string
  /** Odkaz na celý obrázek (admin: karta Obrázky). */
  href?: string
}

export function PinCrop({ pin, label = 'Místo v obrázku, kam klient klikl' }: { pin: PinPreview; label?: string }) {
  const crop = pinCrop(pin.x, pin.y)
  const box = (
    <span
      role="img"
      aria-label={label}
      className="relative block w-40 overflow-hidden rounded-chip border border-navy-100 bg-navy-50 sm:w-48"
      style={{ aspectRatio: pin.ratio, backgroundImage: `url("${pin.src}")`, backgroundSize: crop.size, backgroundPosition: crop.position, backgroundRepeat: 'no-repeat' }}
    >
      <span
        aria-hidden="true"
        className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-signal shadow"
        style={{ left: `${crop.dotLeft}%`, top: `${crop.dotTop}%` }}
      />
    </span>
  )
  return (
    <div className="mt-2">
      {pin.href ? (
        <a href={pin.href} target="_blank" rel="noopener noreferrer" className="inline-block hover:opacity-90" aria-label="Otevřít celý obrázek">
          {box}
        </a>
      ) : (
        box
      )}
    </div>
  )
}
