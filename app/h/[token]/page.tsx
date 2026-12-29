import { notFound } from 'next/navigation'
import { publicToken } from '@/lib/public-token'
import { loadSurveyPage } from '@/lib/admin/survey-answers'
import { isValidNps } from '@/lib/admin/survey-model'
import { SurveyForm } from '@/components/SurveyForm'
import { Arrow, VizeonPage, vizeonButton } from '@/components/vizeon/brand'
import { cn } from '@/lib/utils'

export const revalidate = 0

interface PageProps {
  params: Promise<{ token: string }>
  searchParams: Promise<{ znamka?: string | string[] }>
}

/** `?znamka=7` z odkazu v e-mailu; cokoli jiného se ignoruje. */
function scoreFromUrl(raw: string | string[] | undefined): number | null {
  if (typeof raw !== 'string' || !/^\d{1,2}$/.test(raw)) return null
  const n = Number(raw)
  return isValidNps(n) ? n : null
}

/**
 * Dotazník spokojenosti (R-119). Patří zakázce (migrace 106) a token se při
 * migraci přenesl z Dokončených, takže odkazy z dřív odeslaných e-mailů
 * fungují dál. Otevření stránky nic neukládá — známku z odkazu uloží až
 * formulář v prohlížeči.
 */
export default async function SurveyPage(props: PageProps) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams])
  // `survey_token` je uuid: neplatný tvar je 404, ne chyba dotazu.
  const token = publicToken(params.token)
  if (!token) notFound()
  const state = await loadSurveyPage(token)
  if (!state) notFound()

  const { project, answer, googleReviewUrl } = state
  const completed = answer?.completed_at != null
  const fromUrl = scoreFromUrl(searchParams.znamka)
  const initialScore = fromUrl ?? answer?.nps ?? null
  const promoter = answer?.nps != null && answer.nps >= 9

  return (
    <VizeonPage>
      <p className="text-[16px] font-semibold">Dotazník k zakázce</p>
      <h1 className="mt-2 font-vizeon text-[36px] font-medium leading-[1.05] tracking-[-0.01em] text-balance [overflow-wrap:anywhere] sm:text-[48px]">
        {project.title}
      </h1>
      {!completed && <p className="mt-4 text-[18px] leading-[1.6]">Zabere minutu. Povinná je jen první otázka.</p>}

      <div className="mt-8 rounded-vz-lg border border-vz-line bg-surface px-5 py-7 sm:px-9 sm:py-9">
        {completed ? (
          <div className="flex flex-col items-start gap-3">
            <h2 className="font-vizeon text-[28px] font-medium leading-tight">Dotazník už je odeslaný</h2>
            <p className="text-[17px] leading-[1.6]">Děkuji za vaše odpovědi i za spolupráci.</p>
            {googleReviewUrl && promoter && !answer?.google_review_clicked_at && (
              <a href={googleReviewUrl} target="_blank" rel="noopener noreferrer" className={cn(vizeonButton.cta, 'mt-3')}>
                Napsat recenzi na Googlu
                <Arrow />
              </a>
            )}
          </div>
        ) : (
          <SurveyForm
            token={token}
            initialScore={initialScore}
            saveInitialScore={fromUrl !== null && fromUrl !== answer?.nps}
            googleReviewUrl={googleReviewUrl}
          />
        )}
      </div>
    </VizeonPage>
  )
}
