import { initials, studioPhotoUrl, type ClientContact } from '@/lib/client-contact/schema'

/**
 * Fotka Kryštofa v kartě kontaktu (KP24, R-162), bez fotky iniciály. Obrázek
 * vydá naše routa `/api/klient/foto` po kontrole přihlášení (CSP se nemění).
 */
export function StudioAvatar({ contact, size }: { contact: ClientContact; size: 'sm' | 'md' }) {
  const box = size === 'md' ? 'h-11 w-11' : 'h-9 w-9 text-xs'
  if (contact.photoAt) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={studioPhotoUrl(contact.photoAt)}
        alt=""
        width={size === 'md' ? 44 : 36}
        height={size === 'md' ? 44 : 36}
        className={`${box} shrink-0 rounded-full border border-navy-100 object-cover`}
      />
    )
  }
  return (
    <span className={`inline-flex ${box} shrink-0 items-center justify-center rounded-full bg-navy-700 font-semibold text-white`} aria-hidden="true">
      {initials(contact.name)}
    </span>
  )
}
