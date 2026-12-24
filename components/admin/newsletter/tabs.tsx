import { PillNav } from '@/components/ws/app/toolbar'

const PATH = '/dashboard/newsletter'
const TABS = [
  { key: 'odberatele', label: 'Odběratelé', href: PATH },
  { key: 'rozesilky', label: 'Rozesílky', href: `${PATH}/rozesilky` },
  { key: 'ecomail', label: 'Ecomail', href: `${PATH}/ecomail` },
] as const

/** Části Newsletteru (R-217): lidé, co se poslalo, a spojení s Ecomailem. */
export function NewsletterTabs({ active }: { active: (typeof TABS)[number]['key'] }) {
  return <PillNav label="Části Newsletteru" items={TABS.map((t) => ({ ...t, active: t.key === active }))} />
}
