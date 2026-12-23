'use client'

import { ErrorScreen } from '@/components/ws/error-screen'
import { TEAM_HOME_PATH } from '@/lib/team/paths'

// Prostor Tým (R-214): zpět na přehled.
export default function TeamError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="min-h-screen bg-ground">
      <ErrorScreen
        description="Když to nepomůže, napište Kryštofovi."
        retry={retry}
        home={{ href: TEAM_HOME_PATH, label: 'Zpět na přehled' }}
        className="pt-16"
      />
    </div>
  )
}
