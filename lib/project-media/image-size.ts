/**
 * Rozměry obrázku z hlaviček souboru (PNG, JPEG, WebP) bez knihovny
 * (KP23). Pomáhá klientovi vyhradit místo, než se obrázek načte. Neznámý
 * nebo poškozený tvar = `null`, obrázek se i tak uloží.
 */
export function imageSize(bytes: Uint8Array, mime: string): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ok = (w: number, h: number) => (w > 0 && h > 0 && w <= 20000 && h <= 20000 ? { width: w, height: h } : null)
  try {
    if (mime === 'image/png' && bytes.length >= 24) return ok(view.getUint32(16), view.getUint32(20))
    if (mime === 'image/jpeg') {
      let i = 2
      while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) {
          i += 1
          continue
        }
        const marker = bytes[i + 1]
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          i += 2
          continue
        }
        const length = view.getUint16(i + 2)
        // SOF0–SOF15 bez DHT (C4), JPG (C8) a DAC (CC)
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return ok(view.getUint16(i + 7), view.getUint16(i + 5))
        }
        i += 2 + length
      }
      return null
    }
    if (mime === 'image/webp' && bytes.length >= 30) {
      const tag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15])
      if (tag === 'VP8 ') return ok(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
      if (tag === 'VP8L') {
        const b = view.getUint32(21, true)
        return ok((b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1)
      }
      if (tag === 'VP8X') {
        const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16))
        const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16))
        return ok(w, h)
      }
    }
  } catch {
    return null
  }
  return null
}
