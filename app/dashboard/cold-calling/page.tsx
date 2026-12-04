import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { EmptyState } from '@/components/ws/brand'
import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { Button } from '@/components/ui/button'
import { ImportWizard } from '@/components/admin/cold/import-wizard'
import { loadColdImports, type ColdListRow } from '@/lib/admin/cold/lists'
import { requireAdminPage } from '@/lib/auth'
import { formatDate } from '@/lib/utils'

export const metadata: Metadata = { title: 'Cold calling' }
export const dynamic = 'force-dynamic'

/**
 * Cold calling (R-179, plán docs/admin/COLDCALLING-PLAN.md). Od CC01 jen Importy:
 * nahrané seznamy a nový import (`?novy=1`). Přehled, Volat a Firmy přibydou
 * v CC02 a CC04; do té doby se neukazují (R-043, nehotové akce se neukazují).
 */

const PATH = '/dashboard/cold-calling'

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)

const columns: AdminColumn<ColdListRow>[] = [
  { key: 'name', header: 'Seznam', mobile: 'title', cell: (r) => <span className="font-semibold text-ink">{r.name}</span> },
  { key: 'industry', header: 'Obor', cell: (r) => r.defaultIndustry ?? <span className="text-quiet">podle sloupce</span> },
  { key: 'imported', header: 'Přidáno', align: 'right', cell: (r) => <span className="font-num">{r.importedCount}</span> },
  { key: 'untouched', header: 'Ještě nevoláno', align: 'right', cell: (r) => <span className="font-num">{r.untouched}</span> },
  { key: 'skipped', header: 'Přeskočeno', align: 'right', cell: (r) => <span className="font-num text-quiet">{r.skippedCount}</span> },
  { key: 'created', header: 'Nahráno', align: 'right', cell: (r) => <span className="font-num">{formatDate(r.createdAt)}</span> },
]

const UPLOAD_LINK = (
  <Button asChild>
    <Link href={`${PATH}?novy=1`}>Nahrát seznam</Link>
  </Button>
)

export default async function ColdCallingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  const params = await searchParams
  const data = await loadColdImports()
  const creating = one(params.novy) === '1'

  return (
    <PageShell width="table">
      <PageHeader
        title="Cold calling"
        subtitle="Seznamy firem k obvolání. Do Hovorů jde jen ten, kdo má zájem nebo domluvenou schůzku."
        subtitleFont="sans"
        action={data.available && !creating ? UPLOAD_LINK : undefined}
      />

      {!data.available ? (
        <EmptyState
          size="large"
          title="Cold calling čeká na nastavení"
          description="V databázi chybí tabulky cold callingu (migrace 165). Po jejím spuštění tu půjde nahrát první seznam."
        />
      ) : (
        <>
          {creating && (
            <Card>
              <CardHead title="Nový seznam" hint="Soubor CSV, nebo tabulka zkopírovaná z Excelu či Google Sheets. Před nahráním uvidíte, co přibude." />
              <div className="mt-5">
                <ImportWizard industries={data.industries} />
              </div>
              <div className="mt-4">
                <Link href={PATH} className="text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200">
                  Zrušit
                </Link>
              </div>
            </Card>
          )}

          {(data.lists.length > 0 || !creating) && (
            <DataTable
              rows={data.lists}
              columns={columns}
              rowKey={(r) => r.id}
              empty={{
                title: 'Nahrajte první seznam firem',
                description: 'Stačí CSV s hlavičkou, třeba: Firma; Telefon; E-mail; Web; Obor; Město. Telefon je povinný.',
                action: UPLOAD_LINK,
              }}
              toolbar={
                data.totalLeads > 0 ? (
                  <p className="text-sm text-quiet">
                    Celkem <span className="font-num text-ink">{data.totalLeads}</span> firem ve všech seznamech.
                  </p>
                ) : undefined
              }
            />
          )}
        </>
      )}
    </PageShell>
  )
}
