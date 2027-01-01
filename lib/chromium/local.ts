import 'server-only'

/** Chromium z počítače vývojáře. Na Vercelu ho nahrazuje `app/api/interni/chromium`. */
export async function launchLocal(args: string[] = [], executablePath?: string) {
  const puppeteer = (await import('puppeteer-core')).default
  return puppeteer.launch({
    executablePath: executablePath ?? process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args,
    headless: true,
  })
}

export type LaunchBrowser = (args?: string[]) => ReturnType<typeof launchLocal>
