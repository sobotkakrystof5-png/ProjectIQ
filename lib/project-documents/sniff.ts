import 'server-only'
import { sniffMime } from '@/lib/chat/storage'
import { DOCX_MIME, type DocumentMime } from './model'

/**
 * Typ dokumentu nebo podkladu podle obsahu, ne podle přípony (KP24, R-162).
 * Navíc proti přílohám chatu jde i Word (DOCX) a prostý text, protože podklady
 * jsou hlavně texty. Soubor se nikde nerozbaluje ani nezobrazuje, jen se stáhne
 * (`attachmentHeaders`: `nosniff`, sandbox CSP). `null` = soubor nepovolíme.
 */
export function sniffDocumentMime(bytes: Uint8Array): DocumentMime | null {
  const basic = sniffMime(bytes)
  if (basic) return basic
  if (isDocx(bytes)) return DOCX_MIME
  if (isPlainText(bytes)) return 'text/plain'
  return null
}

const has = (buf: Buffer, text: string) => buf.includes(text, 0, 'latin1')

/**
 * DOCX je ZIP s `[Content_Types].xml` a `word/document.xml` (názvy jsou v ZIP
 * hlavičkách nekomprimované). Dokument s makry (`vbaProject.bin`, tedy .docm)
 * a jiné ZIPy odmítneme.
 */
function isDocx(bytes: Uint8Array): boolean {
  if (bytes.length < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) return false
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return has(buf, '[Content_Types].xml') && has(buf, 'word/document.xml') && !has(buf, 'vbaProject.bin')
}

/** Prostý text v UTF-8 bez řídicích znaků (kromě tabulátoru a konců řádků). */
function isPlainText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return false
  }
  // eslint-disable-next-line no-control-regex
  return !/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(text.replace(/^﻿/, ''))
}
