'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Eraser, Upload } from 'lucide-react'
import { saveSignatureAction, undoSignatureSaveAction } from '@/app/contract-sign-actions'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'

/**
 * Podpis pro smlouvy (R-205, D-SM6): nahrát SVG, nebo se podepsat myší či
 * prstem. Server SVG přestaví jen z čar (`sanitizeSignature`) a uloží do DB,
 * nikdy na veřejnou adresu. Náhled jde přes <img> s data: adresou, takže
 * případný skript v souboru se nespustí ani v prohlížeči.
 */

const W = 600
const H = 200

function toDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`
}

export function SignatureCard({ current }: { current: { svg: string; createdAt: string } | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [strokes, setStrokes] = useState<string[]>([])
  const drawing = useRef<string | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const point = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * W
    const y = ((e.clientY - r.top) / r.height) * H
    return `${x.toFixed(1)} ${y.toFixed(1)}`
  }

  const save = (svg: string) =>
    start(async () => {
      const res = await saveSignatureAction(svg)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setStrokes([])
      toast.success('Podpis uložený. Použije se u dalších podpisů smluv.', {
        undo: () => {
          void undoSignatureSaveAction(res.id, res.previousId).then(() => router.refresh())
        },
      })
      router.refresh()
    })

  const saveDrawn = () => {
    const paths = strokes.map((d) => `<path d="${d}" fill="none" stroke="#0c1a36" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
    save(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${paths}</svg>`)
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 200_000) {
      toast.error('Soubor podpisu je moc velký (nejvýš 200 kB).')
      return
    }
    save(await file.text())
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <Card id="podpis">
      <CardHead
        title="Podpis na smlouvy"
        hint="Dává se do PDF podepsané smlouvy spolu s datem, časem a otiskem obsahu. Podepisujete vždy až výslovným kliknutím u smlouvy."
      />
      {current ? (
        <div className="mb-4 flex flex-col gap-1.5">
          <p className="text-sm text-quiet">Teď platný podpis:</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={toDataUrl(current.svg)} alt="Váš uložený podpis" className="h-20 w-auto max-w-full self-start rounded-tiny border border-navy-100 bg-surface p-2" />
        </div>
      ) : (
        <p className="mb-4 text-sm text-quiet">Zatím žádný. Bez podpisu smlouvu podepsat nejde.</p>
      )}

      <p className="mb-2 text-sm font-medium text-ink">{current ? 'Nový podpis' : 'Podepište se'} myší nebo prstem</p>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Plocha pro podpis"
        className="h-40 w-full touch-none rounded-chip border border-dashed border-navy-200 bg-navy-50"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drawing.current = `M${point(e)}`
          setStrokes((s) => [...s, drawing.current!])
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return
          drawing.current += ` L${point(e)}`
          const d = drawing.current
          setStrokes((s) => [...s.slice(0, -1), d])
        }}
        onPointerUp={() => {
          drawing.current = null
        }}
        onPointerCancel={() => {
          drawing.current = null
        }}
      >
        {strokes.map((d, i) => (
          <path key={i} d={d} fill="none" className="stroke-navy-950" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={saveDrawn} disabled={pending || strokes.length === 0}>
          Uložit podpis
        </Button>
        <Button variant="ghost" onClick={() => setStrokes([])} disabled={strokes.length === 0}>
          <Eraser size={16} strokeWidth={1.5} aria-hidden />
          Smazat plochu
        </Button>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-medium text-navy-700 hover:bg-navy-50">
          <Upload size={16} strokeWidth={1.5} aria-hidden />
          Nahrát SVG
          <input ref={fileRef} type="file" accept=".svg,image/svg+xml" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
      </div>
    </Card>
  )
}
