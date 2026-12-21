'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'

/**
 * Nahrát hotovou smlouvu (R-205, SM05): PDF, Word, text, Markdown nebo fotka.
 * Originál se uloží, text se přečte a údaje (klient, platnost) navrhne AI.
 */
export function ImportContractButton({ contactId, projectId }: { contactId?: string | null; projectId?: string | null }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [signed, setSigned] = useState(true)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!file) return
    if (file.size > 4 * 1024 * 1024) {
      toast.error('Soubor je větší než 4 MB. Zmenšete ho, nebo nahrajte PDF.')
      return
    }
    setBusy(true)
    const form = new FormData()
    form.set('file', file)
    form.set('podepsana', signed ? '1' : '0')
    if (contactId) form.set('kontakt', contactId)
    if (projectId) form.set('zakazka', projectId)
    try {
      const res = await fetch('/api/contracts/import', { method: 'POST', body: form })
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string; read?: string; note?: string | null }
      if (!res.ok || !data.id) {
        toast.error(data.error ?? 'Smlouvu se nepodařilo nahrát.')
        return
      }
      const readText =
        data.read === 'ai' ? 'Údaje navrhla AI, zkontrolujte je.' : data.read === 'text' ? 'Text je načtený, údaje doplňte.' : 'Text jsem nepřečetl, originál je uložený.'
      toast.success('Smlouva je nahraná.', { description: data.note ? `${readText} ${data.note}` : readText, duration: 8000 })
      setOpen(false)
      router.push(`/dashboard/smlouvy/${data.id}`)
    } catch {
      toast.error('Spojení se přerušilo. Zkuste to znovu.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Upload size={16} strokeWidth={1.5} aria-hidden />
        Nahrát smlouvu
      </Button>
      {open && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Nahrát hotovou smlouvu</DialogTitle>
              <DialogDescription>PDF, Word, text nebo fotka do 4 MB. Originál zůstane uložený, text a údaje přečtu a vy je zkontrolujete.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="contract-import-file" className="text-sm font-medium text-ink">
                Soubor
              </label>
              <input
                id="contract-import-file"
                type="file"
                accept=".pdf,.docx,.txt,.md,.markdown,image/jpeg,image/png,image/webp,application/pdf"
                className="min-h-11 text-sm text-ink file:mr-3 file:min-h-11 file:rounded-full file:border file:border-navy-200 file:bg-surface file:px-4 file:text-sm file:font-medium file:text-ink"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-navy-700" checked={signed} onChange={(e) => setSigned(e.target.checked)} />
              <span>
                Smlouva už je podepsaná
                <span className="block text-quiet">Jinak se nahraje jako koncept k úpravě a podpisu.</span>
              </span>
            </label>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Zrušit
              </Button>
              <Button onClick={() => void submit()} disabled={!file || busy}>
                {busy ? 'Nahrávám a čtu…' : 'Nahrát'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
