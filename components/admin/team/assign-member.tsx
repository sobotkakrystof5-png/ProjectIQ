'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { assignProjectAction } from '@/app/team-actions'
import type { TeamStatus } from '@/lib/admin/team/model'

type Option = { id: string; name: string; status: TeamStatus }

/** Přidělit / přeřadit / odebrat zakázku. Platí hned (D-T11), Zpět vrátí předchozího. */
export function AssignMemberSelect({ projectId, currentId, options }: { projectId: string; currentId: string | null; options: Option[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [value, setValue] = useState(currentId ?? '')

  const assign = (memberId: string | null) =>
    startTransition(async () => {
      const res = await assignProjectAction({ projectId, memberId })
      if (!res.ok) {
        toast.error(res.error)
        setValue(currentId ?? '')
        return
      }
      if (!res.changed) return
      router.refresh()
      const who = options.find((o) => o.id === memberId)?.name
      toast.success(who ? `Zakázku má na starost ${who}` : 'Zakázku zase děláte sami', {
        description: res.previous ? 'Předchozí člověk ji už neuvidí.' : undefined,
        undo: async () => {
          const back = await assignProjectAction({ projectId, memberId: res.previous })
          if (!back.ok) toast.error(back.error)
          setValue(res.previous ?? '')
          router.refresh()
        },
      })
    })

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        assign(value || null)
      }}
    >
      <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium text-ink sm:max-w-xs">
        Kdo zakázku dělá
        <select className={inputClass} value={value} onChange={(e) => setValue(e.target.value)} disabled={pending}>
          <option value="">Nikdo z týmu (dělám sám)</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
              {o.status === 'invited' ? ' (pozvánku ještě nepřijal)' : ''}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" disabled={pending || value === (currentId ?? '')}>
        {currentId ? 'Přeřadit' : 'Přidělit'}
      </Button>
    </form>
  )
}
