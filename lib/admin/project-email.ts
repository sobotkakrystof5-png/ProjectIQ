import 'server-only'
import { sendBrandedEmail, type EmailCta } from '@/lib/email'
import { STATUS_LABELS, type ProjectStatus } from '@/lib/types'
import { getPublicUrl } from '@/lib/utils'

/**
 * Zpráva klientovi o změně zakázky („Váš projekt byl založen / aktualizován").
 * Dřív žila v `app/actions.ts`; od Z6 ji posílá i fronta odložených zpráv
 * (`lib/admin/deferred-jobs.ts`), proto je tady.
 */

export type ProjectChangeMail = {
  client_name: string
  client_email: string | null
  status: ProjectStatus
  progress: number
  project_url: string | null
  public_token: string
}

/** Pošle zprávu. `true` = odešla, `false` = bez e-mailu nebo neodešla. */
export async function sendProjectChangeEmail(
  project: ProjectChangeMail,
  changeType: 'created' | 'updated',
): Promise<boolean> {
  if (!project.client_email) return false
  const ctas: EmailCta[] = []
  if (project.project_url) ctas.push({ label: 'Zobrazit živou verzi', href: project.project_url })
  ctas.push({ label: 'Otevřít přehled projektu', href: getPublicUrl(project.public_token), primary: false })
  return sendBrandedEmail({
    to: project.client_email,
    subject: changeType === 'created' ? 'Váš projekt byl založen – ZakazIQ' : 'Aktualizace vašeho projektu – ZakazIQ',
    heading: changeType === 'created' ? 'Váš projekt byl založen' : 'Váš projekt byl aktualizován',
    intro: `Dobrý den, ${project.client_name}, právě jsme aktualizovali stav vašeho projektu.`,
    fields: [
      { label: 'Stav', value: STATUS_LABELS[project.status] },
      { label: 'Postup', value: `${project.progress}%` },
    ],
    ctas,
  })
}
