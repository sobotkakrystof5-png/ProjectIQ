import { TeamPasswordForm, TeamTotpSetupForm } from '@/components/team/auth-forms'
import { TeamPhotoForm, TeamProfileForm } from '@/components/team/profile-forms'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requireTeam } from '@/lib/team/context'
import { TEAM_PROFILE_PATH } from '@/lib/team/paths'
import { loadTeamProfile } from '@/lib/team/projects'
import { teamGoogleStatus } from '@/lib/team/google'
import { GoogleDisconnectButton } from '@/components/team/meetings'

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

const GOOGLE_RESULT: Record<string, { text: string; ok: boolean }> = {
  propojeno: { text: 'Google účet je propojený. Schůzky teď zakládáte v Kalendáři.', ok: true },
  zamitnuto: { text: 'Propojení jste v Googlu zrušili. Zkuste to znovu, až budete chtít.', ok: false },
  neplatne: { text: 'Propojení vypršelo. Zkuste to prosím znovu.', ok: false },
  chyba: { text: 'Propojení se nepovedlo. Přihlaste se k Googlu účtem @vizeon.cz a povolte kalendář.', ok: false },
  'chybi-nastaveni': { text: 'Google teď propojit nejde. Dejte prosím vědět Kryštofovi.', ok: false },
}

export default async function TeamProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireTeam(TEAM_PROFILE_PATH)
  const sp = await searchParams
  const result = GOOGLE_RESULT[String(Array.isArray(sp.google) ? sp.google[0] : sp.google ?? '')]
  const [profile, google] = await Promise.all([loadTeamProfile(ctx.memberId), teamGoogleStatus(ctx.memberId)])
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
            title="Google účet"
            description="Ze svého účtu @vizeon.cz zakládáte schůzky s klienty a odkaz na Google Meet. Kryštof je uvidí ve svém kalendáři."
          >
            {result && (
              <p role="status" className={`mb-3 text-sm ${result.ok ? 'text-ink' : 'text-danger'}`}>
                {result.text}
              </p>
            )}
            {!google.configured ? (
              <p className="text-sm text-quiet">Propojení s Googlem teď není nastavené. Dejte vědět Kryštofovi.</p>
            ) : google.connected ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink">
                  Propojeno{google.email ? <> jako <span className="font-medium">{google.email}</span></> : null}.
                </p>
                <GoogleDisconnectButton />
              </div>
            ) : (
              <a
                href="/api/tym/google/connect"
                className="inline-flex min-h-11 items-center rounded-chip bg-navy-700 px-5 text-[15px] font-semibold text-white hover:bg-navy-800"
              >
                Propojit Google účet
              </a>
            )}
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
