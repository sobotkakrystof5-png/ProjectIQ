'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, FileSpreadsheet, FolderArchive, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatMoney } from '@/lib/money-currency'

/**
 * Export nákladů za rok (R-202, NA02): přehled v CSV pro účetní a doklady
 * v ZIP. ZIP jde po částech do 4 MB, protože víc server najednou nepošle.
 */

type Summary = {
  ready: boolean
  year: number
  years: number[]
  rows: number
  totals: { currency: string; amount: number }[]
  docs: number
  parts: { index: number; docs: number; bytes: number }[]
}

const selectClass =
  'h-11 w-full rounded-chip border border-input bg-surface px-3.5 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

function mb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toLocaleString('cs-CZ', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`
}

function docsLabel(n: number): string {
  if (n === 1) return '1 doklad'
  if (n >= 2 && n <= 4) return `${n} doklady`
  return `${n} dokladů`
}

export function CostsExportButton() {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState<number | null>(null)
  const [data, setData] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (wanted: number | null) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/costs/export?co=prehled${wanted ? `&rok=${wanted}` : ''}`, { cache: 'no-store' })
      const json = (await res.json()) as Summary & { success: boolean; error?: string }
      if (!res.ok || !json.success) throw new Error(json.error ?? 'Přehled se nepodařilo načíst.')
      setData(json)
      setYear(json.year)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Přehled se nepodařilo načíst.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) void load(year)
    // Při otevření; změnu roku načte výběr sám.
  }, [open, load]) // eslint-disable-line react-hooks/exhaustive-deps

  const years = data ? [...new Set([...data.years, data.year])].sort((a, b) => b - a) : []
  const base = data ? `/api/costs/export?rok=${data.year}` : ''

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Download size={16} strokeWidth={1.5} aria-hidden="true" />
        Export za rok
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Export nákladů za rok</DialogTitle>
            <DialogDescription>Přehled výdajů pro účetní a doklady k nim.</DialogDescription>
          </DialogHeader>

          {years.length > 0 && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">Rok</span>
              <select
                className={selectClass}
                value={year ?? ''}
                disabled={loading}
                onChange={(e) => {
                  const next = Number(e.target.value)
                  setYear(next)
                  void load(next)
                }}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
          )}

          {loading && !data && (
            <p className="flex items-center gap-2 text-sm text-quiet">
              <Loader2 size={16} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Načítám…
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}

          {data && !data.ready && <p className="text-sm text-quiet">Export půjde po nasazení databázové změny (migrace 179).</p>}

          {data?.ready && (
            <div className={loading ? 'flex flex-col gap-4 opacity-60' : 'flex flex-col gap-4'} aria-busy={loading}>
              <section className="rounded-box border border-navy-100 bg-surface px-4 py-3">
                <p className="text-sm font-medium text-ink">Přehled výdajů</p>
                {data.rows === 0 ? (
                  <p className="mt-1 text-sm text-quiet">V roce {data.year} žádný výdaj z nákladů není.</p>
                ) : (
                  <p className="mt-1 text-sm text-quiet">
                    {data.rows} {data.rows === 1 ? 'řádek' : data.rows <= 4 ? 'řádky' : 'řádků'}, celkem{' '}
                    {data.totals.map((t) => formatMoney(t.amount, t.currency)).join(' a ')}
                  </p>
                )}
                <Button asChild variant="outline" className="mt-3 w-full sm:w-auto">
                  <a href={`${base}&co=csv`} download>
                    <FileSpreadsheet size={16} strokeWidth={1.5} aria-hidden="true" />
                    Stáhnout přehled (CSV)
                  </a>
                </Button>
              </section>

              <section className="rounded-box border border-navy-100 bg-surface px-4 py-3">
                <p className="text-sm font-medium text-ink">Doklady</p>
                {data.docs === 0 ? (
                  <p className="mt-1 text-sm text-quiet">K roku {data.year} není uložený žádný doklad.</p>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-quiet">
                      {docsLabel(data.docs)}
                      {data.parts.length > 1 ? `, stahují se po částech (${data.parts.length})` : ''}.
                    </p>
                    <ul className="mt-3 flex flex-col gap-2">
                      {data.parts.map((part) => (
                        <li key={part.index}>
                          <Button asChild variant="outline" className="w-full justify-start">
                            <a href={`${base}&co=doklady&cast=${part.index}`} download>
                              <FolderArchive size={16} strokeWidth={1.5} aria-hidden="true" />
                              {data.parts.length > 1 ? `Část ${part.index}: ` : 'Stáhnout doklady: '}
                              {docsLabel(part.docs)}, {mb(part.bytes)}
                            </a>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
