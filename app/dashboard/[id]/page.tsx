import { requireAdminPage } from '@/lib/auth'
import { ProjectDetailView } from '@/components/admin/project-detail-view'

interface PageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{ zalozka?: string }>
}

// Snímek živé verze (KP23) se dělá ze server action na téhle stránce: Chromium + dvě načtení webu.
export const maxDuration = 60

// Detail zakázky VIZEON (KP02): záložky Přehled · Aktivita · Požadavky · Zprávy · Fakturace.
export default async function ProjectDetailPage(props: PageProps) {
  await requireAdminPage()
  const [{ id }, { zalozka }] = await Promise.all([props.params, props.searchParams])
  return <ProjectDetailView projectId={id} tabParam={zalozka} />
}
