import { Fragment } from 'react'
import { cn } from '@/lib/ws/utils'
import { formatSignedAt, partyLines, type ContractDoc } from '@/lib/admin/contracts/document'
import { PLACEHOLDER } from '@/lib/admin/contracts/model'

/**
 * Náhled stránky smlouvy (R-205). Kreslí se z téhož `ContractDoc` jako PDF
 * a exporty, takže co je v náhledu, je v souboru. Žádné HTML z textu:
 * `[DOPLNIT]` se zvýrazní rozdělením řetězce, ne vložením značek.
 */

function Gaps({ text }: { text: string }) {
  const parts = text.split(PLACEHOLDER)
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <mark className="rounded-tiny border border-dashed border-signal-line bg-signal-bg px-1 font-num text-[0.85em] text-signal-ink">
              {PLACEHOLDER}
            </mark>
          )}
        </Fragment>
      ))}
    </>
  )
}

function Paragraphs({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)
  return (
    <>
      {blocks.map((b, i) => (
        <p key={i} className="mt-1.5 whitespace-pre-line break-words">
          <Gaps text={b} />
        </p>
      ))}
    </>
  )
}

export function ContractPreview({
  doc,
  draft,
  highlightKey,
  className,
}: {
  doc: ContractDoc
  draft?: boolean
  /** Článek, který se právě upravuje — v náhledu se jemně zvýrazní. */
  highlightKey?: string | null
  className?: string
}) {
  return (
    <div className={cn('rounded-box border border-navy-100 bg-surface px-5 py-6 text-[14px] leading-relaxed text-ink sm:px-8 sm:py-8', className)}>
      {draft && <p className="mb-3 font-num text-[11px] font-semibold uppercase tracking-[0.12em] text-signal-ink">Koncept, není podepsaný</p>}
      <header className="border-b-2 border-navy-100 pb-3">
        <h3 className="text-xl font-semibold tracking-tight">
          <Gaps text={doc.heading} />
        </h3>
        {doc.subheading && <p className="mt-1 text-sm text-quiet">{doc.subheading}</p>}
      </header>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {doc.parties.map(({ role, party }) => (
          <section key={role} className="min-w-0">
            <p className="font-num text-[11px] uppercase tracking-[0.1em] text-quiet">{role}</p>
            {partyLines(party).map((line, i) => (
              <p key={i} className={cn('break-words', i === 0 && 'font-semibold')}>
                <Gaps text={line} />
              </p>
            ))}
          </section>
        ))}
      </div>
      {doc.articles.map((a) => (
        <article
          key={a.key}
          className={cn('mt-4 rounded-chip transition-colors', highlightKey === a.key && '-mx-2 bg-navy-50 px-2 py-1')}
        >
          <h4 className="font-semibold">
            {a.number}. <Gaps text={a.title} />
          </h4>
          <Paragraphs text={a.body} />
        </article>
      ))}
      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        {doc.parties.map(({ role, party }) => (
          <section key={role} className="border-t border-ink pt-2">
            <p className="font-semibold">{party.name || role}</p>
            <p className="text-xs text-quiet">{role}</p>
          </section>
        ))}
      </div>
      {doc.signed && (
        <p className="mt-4 text-xs text-quiet">
          Elektronicky podepsáno {formatSignedAt(doc.signed.at)}. Otisk obsahu SHA-256:{' '}
          <span className="break-all font-num">{doc.signed.sha256}</span>
        </p>
      )}
    </div>
  )
}
