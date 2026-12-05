'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { ColdLeadFields, EMPTY_COLD_FORM, type ColdLeadForm } from '@/components/admin/cold/lead-fields'
import { createColdLeadAction, undoCreateColdLeadAction } from '@/app/cold-calling-actions'

/** Ruční přidání jedné firmy do cold callingu, bez importu seznamu. Firma jde rovnou do fronty. */
export function AddColdFirm({ variant = 'primary' }: { variant?: 'primary' | 'outline' }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<ColdLeadForm>(EMPTY_COLD_FORM)
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const res = await createColdLeadAction(form)
    setSaving(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    setOpen(false)
    setForm(EMPTY_COLD_FORM)
    router.refresh()
    toast.success(`${res.company} je ve frontě k volání`, {
      duration: 10_000,
      undo: async () => {
        const back = await undoCreateColdLeadAction(res.id)
        if (!back.ok) {
          toast.error(back.error)
          return
        }
        router.refresh()
      },
    })
  }

  return (
    <>
      <Button type="button" variant={variant} onClick={() => setOpen(true)}>
        <Plus size={16} strokeWidth={1.5} aria-hidden />
        Přidat firmu
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="overflow-y-auto sm:max-w-[480px]">
          <SheetHeader>
            <SheetTitle>Přidat firmu</SheetTitle>
            <SheetDescription>Stačí název a telefon. Ostatní doplníte kdykoli později.</SheetDescription>
          </SheetHeader>
          <form onSubmit={save} className="mt-6 flex flex-col gap-4">
            <ColdLeadFields idPrefix="cold-new" form={form} setForm={setForm} autoFocus />
            <div>
              <Button type="submit" disabled={saving}>
                {saving ? 'Přidávám…' : 'Přidat firmu'}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </>
  )
}
