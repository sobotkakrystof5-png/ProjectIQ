import { TeamPasswordForm, TeamTotpSetupForm } from '@/components/team/auth-forms'
import { TeamPhotoForm, TeamProfileForm } from '@/components/team/profile-forms'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requireTeam } from '@/lib/team/context'
import { TEAM_PROFILE_PATH } from '@/lib/team/paths'
import { loadTeamProfile } from '@/lib/team/projects'

export const metadata = { title: 'Profil' }

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-box border border-navy-100 bg-surface p-4 md:p-6" aria-label={title}>
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {description && <p className="mt-1 text-sm text-quiet">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export default async function TeamProfilePage() {
  const ctx = await requireTeam(TEAM_PROFILE_PATH)
  const profile = await loadTeamProfile(ctx.memberId)
  const supabase = await createSupabaseServerClient()
  const { data } = await supabase.auth.mfa.listFactors()
  const factor = data?.totp?.[0]

  return (
    <TeamShell ctx={ctx} section="profil">
      <TeamPageHeader title="Profil" eyebrow={ctx.email} />
      <TeamContent>
        <div className="grid max-w-3xl gap-4">
          <Card title="Vy">
            <div className="space-y-6">
              <TeamPhotoForm hasPhoto={profile?.hasPhoto ?? false} />
              <TeamProfileForm name={ctx.name} chatName={profile?.chatName ?? null} phone={profile?.phone ?? null} />
            </div>
          </Card>
          <Card title="Heslo" description="Aspoň 12 znaků. Po změně se přihlašujete novým heslem.">
            <TeamPasswordForm card={false} afterSave={null} />
          </Card>
          <Card
            title="Ověřovací aplikace"
            description={
              factor
                ? 'Zapnutá. Při přihlášení opisujete kód z telefonu. Nový telefon? Vyměňte ho tady, starý pak přestane platit.'
                : 'Bez ní se do týmu přihlásit nejde.'
            }
          >
            <TeamTotpSetupForm next={TEAM_PROFILE_PATH} mode="swap" />
          </Card>
        </div>
      </TeamContent>
    </TeamShell>
  )
}
