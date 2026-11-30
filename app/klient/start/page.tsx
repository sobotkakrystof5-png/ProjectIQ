import { redirect } from 'next/navigation'
import { hasChosenSpace, requireClient } from '@/lib/portal/context'
import { listClientThreads } from '@/lib/portal/chat'
import { PORTAL_HOME_PATH, PORTAL_SPACES_PATH } from '@/lib/portal/paths'

// Kam po přihlášení (KP16, R-123): když čeká nepřečtená zpráva, rovnou do
// toho chatu (vlákna jsou seřazená od poslední zprávy), jinak Přehled.
// Jen tady — položka Přehled v menu vede vždy na přehled.
// Člověk ve víc firmách bez vybrané firmy jde nejdřív na výběr (Z2).
export default async function KlientStartPage() {
  const ctx = await requireClient()
  // Kdo je ve víc firmách a ještě si žádnou nevybral, vybere si nejdřív (Z2).
  if (ctx.spaceCount > 1 && !(await hasChosenSpace())) redirect(PORTAL_SPACES_PATH)
  const threads = await listClientThreads(ctx.clientId).catch(() => [])
  const unread = threads.find((t) => t.unread > 0)
  redirect(unread ? `/klient/zpravy/${unread.projectId}` : PORTAL_HOME_PATH)
}
