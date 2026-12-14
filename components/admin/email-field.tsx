'use client'

import { ContactPicker } from '@/components/admin/contact-picker'

/**
 * Pole pro e-mail s našeptávačem ze sítě kontaktů (R-198). Píše se adresa
 * nebo jméno; výběr vyplní e-mail kontaktu — a když se kontakt našel podle
 * dřívější nebo další adresy, tu, kterou jste začali psát.
 */
export function EmailField({
  value,
  onChange,
  className,
  placeholder = 'adresa@klient.cz',
  id,
  required,
}: {
  value: string
  onChange: (value: string) => void
  className?: string
  placeholder?: string
  id?: string
  required?: boolean
}) {
  return (
    <ContactPicker
      id={id}
      type="email"
      inputMode="email"
      value={value}
      onChange={onChange}
      onPick={(c) => {
        const address = c.matched?.includes('@') ? c.matched : c.email
        if (address) onChange(address)
      }}
      placeholder={placeholder}
      className={className}
      maxLength={254}
      required={required}
    />
  )
}
