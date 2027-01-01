import { launchLocal, type LaunchBrowser } from '@/lib/chromium/local'
import { callChromium } from '@/lib/chromium/remote'
import { assertPublicHost, assertPublicHttpsUrl, isPublicIp, UrlGuardError, type PublicTarget } from './url-guard'

/**
 * Snímek živé verze webu (KP23, R-162, D-K24): počítač 1440 × 900 a telefon
 * 390 × 844 ve stávajícím Chromiu (na Vercelu `app/api/interni/chromium`).
 *
 * Ochrana před SSRF (DECISIONS #070):
 *   - adresa projde `assertPublicHttpsUrl` (https, veřejná IP po DNS),
 *   - hlavní hostitel je v Chromiu připnutý na ověřenou IP (`--host-resolver-rules`),
 *     takže ho nejde přesměrovat druhým překladem DNS,
 *   - každý požadavek stránky, i po přesměrování, se kontroluje znovu (https,
 *     veřejná adresa); ostatní se zahodí,
 *   - po každé odpovědi se ověří skutečná IP spojení; soukromá = snímek se zahodí,
 *   - žádné cookies ani přihlášení (nový anonymní kontext), žádná vyskakovací okna,
 *   - strop 15 s na načtení a strop velikosti výsledku.
 */

export class SnapshotError extends Error {
  constructor(
    readonly code: 'guard' | 'http' | 'timeout' | 'size' | 'browser' | 'blocked',
    message: string,
    readonly detail?: string,
  ) {
    super(message)
    this.name = 'SnapshotError'
  }
}

export type SnapshotShot = {
  kind: 'snimek_pc' | 'snimek_tel'
  bytes: Buffer
  mime: 'image/webp'
  width: number
  height: number
}

/** Co smí Chromium otevřít. Výchozí je přísná kontrola; test a místní zkouška ji nahradí. */
export interface SnapshotGuard {
  /** Ověří zadanou adresu a vrátí hlavního hostitele s jeho veřejnými IP. */
  target(raw: string): Promise<PublicTarget>
  /** Smí stránka načíst tenhle požadavek? */
  allowRequest(url: URL): Promise<boolean>
  /** Je IP skutečného spojení v pořádku? */
  allowRemoteIp(ip: string): boolean
}

export const strictGuard: SnapshotGuard = {
  target: (raw) => assertPublicHttpsUrl(raw),
  async allowRequest(url) {
    if (url.protocol === 'data:' || url.protocol === 'blob:' || url.protocol === 'about:') return true
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false
    try {
      await assertPublicHost(url.hostname)
      return true
    } catch {
      return false
    }
  },
  allowRemoteIp: isPublicIp,
}

const VIEWPORTS = [
  { kind: 'snimek_pc' as const, width: 1440, height: 900, scale: 1, mobile: false, quality: 80 },
  { kind: 'snimek_tel' as const, width: 390, height: 844, scale: 2, mobile: true, quality: 78 },
]

const NAV_TIMEOUT_MS = 15_000
/** Po načtení chvíli počkat na obrázky a písma, ať snímek není poloprázdný. */
const SETTLE_MS = 1500
/** Dva snímky v base64 se musí vejít do 4,5 MB, kolik smí vrátit funkce na Vercelu. */
export const SNAPSHOT_MAX_BYTES = 1_600_000
const PHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'

export interface SnapshotOptions {
  guard?: SnapshotGuard
  /** Jen pro testy a místní zkoušku: vlastní cesta ke Chromiu. */
  executablePath?: string
  /** Spouštěč v `app/api/interni/chromium`; bez něj se na Vercelu volá tahle funkce. */
  launch?: LaunchBrowser
}

type RemoteShots = {
  shots?: (Omit<SnapshotShot, 'bytes'> & { bytes: string })[]
  snapshotError?: { code: SnapshotError['code']; message: string; detail?: string }
}

async function remoteSnapshots(url: string): Promise<SnapshotShot[]> {
  const res = await callChromium({ kind: 'snapshot', url })
  const body = (await res.json().catch(() => ({}))) as RemoteShots
  if (body.snapshotError) throw new SnapshotError(body.snapshotError.code, body.snapshotError.message, body.snapshotError.detail)
  if (!res.ok || !body.shots) throw new SnapshotError('browser', 'Web se nepodařilo otevřít.')
  return body.shots.map((s) => ({ ...s, bytes: Buffer.from(s.bytes, 'base64') }))
}

/** Vyfotí adresu v obou šířkách. Volající drží semafor (`runInChromiumSlot`) a limit na zakázku. */
export async function takeSnapshots(rawUrl: string, options: SnapshotOptions = {}): Promise<SnapshotShot[]> {
  if (process.env.VERCEL && !options.launch && !options.executablePath) return remoteSnapshots(rawUrl)
  const guard = options.guard ?? strictGuard
  let target: PublicTarget
  try {
    target = await guard.target(rawUrl)
  } catch (err) {
    if (err instanceof UrlGuardError) throw new SnapshotError('guard', err.message, err.code)
    throw err
  }

  const pin = target.addresses.find((a) => !a.includes(':')) ?? target.addresses[0]
  const args = [
    '--block-new-web-contents',
    '--disable-extensions',
    '--mute-audio',
    // Hlavní hostitel míří jen na ověřenou IP — žádný druhý překlad DNS (rebinding).
    ...(pin && target.hostname !== pin ? [`--host-resolver-rules=MAP ${target.hostname} ${pin.includes(':') ? `[${pin}]` : pin}`] : []),
  ]
  const browser = await (options.launch ? options.launch(args) : launchLocal(args, options.executablePath))

  try {
    return await Promise.all(VIEWPORTS.map((vp) => shoot(browser, target, vp, guard)))
  } finally {
    await browser.close().catch(() => {})
  }
}

type Browser = Awaited<ReturnType<(typeof import('puppeteer-core'))['default']['launch']>>

async function shoot(browser: Browser, target: PublicTarget, vp: (typeof VIEWPORTS)[number], guard: SnapshotGuard): Promise<SnapshotShot> {
  // Nový anonymní kontext: žádné cookies, žádné uložené přihlášení.
  const context = await browser.createBrowserContext()
  try {
    const page = await context.newPage()
    let violation: string | null = null
    const hostCache = new Map<string, boolean>()

    await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: vp.scale, isMobile: vp.mobile, hasTouch: vp.mobile })
    if (vp.mobile) await page.setUserAgent(PHONE_UA)
    await page.setCacheEnabled(false)
    await page.evaluateOnNewDocument(() => {
      window.open = () => null
    })
    page.on('dialog', (d) => void d.dismiss().catch(() => {}))

    await page.setRequestInterception(true)
    page.on('request', (req) => {
      void (async () => {
        try {
          if (req.isInterceptResolutionHandled()) return
          const resourceType = req.resourceType()
          // Video a zvuk nepotřebujeme a mohou být obrovské.
          if (resourceType === 'media' || resourceType === 'websocket' || resourceType === 'eventsource') return void (await req.abort('blockedbyclient'))
          const url = new URL(req.url())
          const key = `${url.protocol}//${url.host}`
          let allowed = hostCache.get(key)
          if (allowed === undefined) {
            allowed = await guard.allowRequest(url)
            hostCache.set(key, allowed)
          }
          if (!allowed) {
            if (req.isNavigationRequest()) violation = 'Stránka přesměrovala na adresu, kterou nesmíme otevřít.'
            return void (await req.abort('blockedbyclient'))
          }
          await req.continue()
        } catch {
          await req.abort('failed').catch(() => {})
        }
      })()
    })
    page.on('response', (res) => {
      const ip = res.remoteAddress().ip
      if (ip && !guard.allowRemoteIp(ip.replace(/^\[|\]$/g, ''))) violation = 'Spojení vedlo na adresu uvnitř sítě.'
    })

    let status = 0
    try {
      const res = await page.goto(target.url.toString(), { waitUntil: 'load', timeout: NAV_TIMEOUT_MS })
      status = res?.status() ?? 0
    } catch (err) {
      if (violation) throw new SnapshotError('blocked', violation)
      const timeout = err instanceof Error && /timeout/i.test(err.message)
      throw new SnapshotError(timeout ? 'timeout' : 'browser', timeout ? 'Web se nenačetl do 15 sekund.' : 'Web se nepodařilo otevřít.')
    }
    if (violation) throw new SnapshotError('blocked', violation)
    if (status >= 400) throw new SnapshotError('http', `Web odpověděl chybou ${status}.`, String(status))

    await new Promise((r) => setTimeout(r, SETTLE_MS))
    if (violation) throw new SnapshotError('blocked', violation)

    let bytes = Buffer.from(await page.screenshot({ type: 'webp', quality: vp.quality }))
    if (bytes.length > SNAPSHOT_MAX_BYTES) bytes = Buffer.from(await page.screenshot({ type: 'webp', quality: 45 }))
    if (bytes.length > SNAPSHOT_MAX_BYTES) throw new SnapshotError('size', 'Snímek je moc velký.')
    if (violation) throw new SnapshotError('blocked', violation)
    return { kind: vp.kind, bytes, mime: 'image/webp', width: vp.width * vp.scale, height: vp.height * vp.scale }
  } finally {
    await context.close().catch(() => {})
  }
}
