import { requireAdminPage } from '@/lib/auth'
import { WaveForm } from '@/components/admin/mailing/wave-form'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { getWave, segmentCounts } from '@/lib/admin/mailing/store'
import { publicToken } from '@/lib/public-token'

/** Výchozí text první vlny. Kryštof ho před odesláním upraví. */
const FIRST_BODY = `Dobrý den,

po telefonu jste měli zájem o ukázku nového webu. Pro firmu {firma} ji najdete tady:
{ukazka}

Co byste na ní změnili? Stačí odpovědět na tento e-mail, nebo mi napište, kdy vám můžu zavolat.

Kryštof Sobotka
VIZEON`

export const dynamic = 'force-dynamic'

export default async function NewWavePage(props: { searchParams: Promise<{ po?: string | string[] }> }) {
  await requireAdminPage()
  const parentId = publicToken((await props.searchParams).po)
  const [parent, counts] = await Promise.all([parentId ? getWave(parentId) : null, segmentCounts()])
  return (
    <PageShell>
      <PageHeader title={parent ? 'Navazující vlna' : 'Nová vlna'} />
      <WaveForm
        id={null}
        counts={counts}
        parentName={parent?.name ?? null}
        draft={{ name: parent ? '' : 'Ukázka webu, první e-mail', subject: parent ? parent.subject : 'Ukázka webu pro {firma}', body: parent ? '' : FIRST_BODY, segments: parent ? [] : ['ukazka'], parentId: parent?.id ?? null, dailyLimit: parent?.dailyLimit ?? 40 }}
      />
    </PageShell>
  )
}
