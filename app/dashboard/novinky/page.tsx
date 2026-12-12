import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { z } from 'zod'
import { getNewsItem, listNews } from '@/lib/ws/admin/news'
import { syncRepoNews } from '@/lib/novinky/sync'
import { wsFontVariables } from '@/lib/ws/fonts'
import { NewsEditor } from './editor'
import { NewsList } from './news-list'

// Novinky ZakazIQ pro klienty Workspace (S17). Admin layout ověřil NextAuth
// session, akce si ji ověřují znovu. Novinka se ukáže ve zvonku „Co je nového“
// po zveřejnění, e-mailem jen po výslovném „Poslat e-mailem všem“. Novinky ke
// změnám z Claude Code (novinky/*.md, R-195) se zapíšou a zveřejní samy po
// nasazení; tady se navíc dotáhnou hned při otevření stránky.

export const dynamic = 'force-dynamic'

export default async function NovinkyPage(props: { searchParams: Promise<{ upravit?: string }> }) {
  await requireAdminPage()
  const searchParams = await props.searchParams
  const editId = z.string().uuid().safeParse(searchParams.upravit)
  const sync = await syncRepoNews().catch((e) => {
    console.error('admin.novinky_sync', { error: e instanceof Error ? e.message : 'unknown' })
    return null
  })
  let failed = false
  const [items, editing] = await Promise.all([
    listNews().catch((e) => {
      failed = true
      console.error('admin.novinky', { error: e instanceof Error ? e.message : 'unknown' })
      return []
    }),
    editId.success ? getNewsItem(editId.data).catch(() => null) : Promise.resolve(null),
  ])

  return (
    <PageShell width="narrow">
      <PageHeader
        title="Novinky"
        subtitle="Co je nového v ZakazIQ pro klienty Workspace a klientského prostoru. Novinky ke změnám z Claude Code se zveřejní samy po nasazení. E-mail odejde jen po potvrzení."
        subtitleFont="sans"
      />

      <NewsEditor
        key={editing?.id ?? 'nova'}
        fontClassName={wsFontVariables}
        news={
          editing
            ? { id: editing.id, title: editing.title, body: editing.body, link: editing.link, tag: editing.tag, audience: editing.audience, emailed: editing.emailedAt !== null, imageDataUrl: editing.imageDataUrl }
            : null
        }
      />

      {sync && sync.errors.length > 0 && (
        <div role="alert" className="rounded-chip border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          <p className="font-medium">Některé novinky z Claude Code se nedají přečíst, klienti je neuvidí:</p>
          <ul className="mt-1 space-y-0.5">
            {sync.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-ink">Všechny novinky</h2>
        {failed ? (
          <div className="rounded-chip border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
            Novinky se nepodařilo načíst. Je aplikovaná migrace 083?
          </div>
        ) : (
          <NewsList
            items={items.map((n) => ({
              id: n.id,
              title: n.title,
              tag: n.tag,
              audience: n.audience,
              fromRepo: n.fromRepo,
              publishedAt: n.publishedAt?.toISOString() ?? null,
              emailedAt: n.emailedAt?.toISOString() ?? null,
              emailRecipients: n.emailRecipients,
            }))}
          />
        )}
      </div>
    </PageShell>
  )
}
