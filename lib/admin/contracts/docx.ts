import 'server-only'
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import { formatSignedAt, partyLines, type ContractDoc } from './document'

/**
 * Export smlouvy do Wordu (R-205, D-SM10, závislost `docx`). Ze stejného
 * dokumentu jako PDF a Markdown. Podpis se do Wordu nevkládá: upravitelný
 * soubor s obrázkem podpisu by šel zneužít; podepsaná podoba je PDF.
 */

const text = (t: string, opts: { bold?: boolean; italics?: boolean; size?: number } = {}) =>
  new TextRun({ text: t, bold: opts.bold, italics: opts.italics, size: opts.size })

function bodyParagraphs(body: string): Paragraph[] {
  return body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        new Paragraph({
          spacing: { after: 120 },
          children: p.split('\n').flatMap((line, i) => (i === 0 ? [text(line)] : [new TextRun({ text: line, break: 1 })])),
        }),
    )
}

export async function contractDocx(doc: ContractDoc): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [text(doc.heading, { bold: true })] }),
  ]
  if (doc.subheading) children.push(new Paragraph({ children: [text(doc.subheading, { italics: true })] }))
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [text('Smluvní strany')] }))
  for (const { role, party } of doc.parties) {
    children.push(new Paragraph({ spacing: { before: 120 }, children: [text(role, { bold: true })] }))
    for (const line of partyLines(party)) children.push(new Paragraph({ children: [text(line)] }))
  }
  for (const a of doc.articles) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240 }, children: [text(`${a.number}. ${a.title}`)] }))
    children.push(...bodyParagraphs(a.body))
  }
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 360 }, children: [text('Podpisy')] }))
  for (const { role, party } of doc.parties) {
    children.push(new Paragraph({ spacing: { before: 480 }, children: [text('……………………………………')] }))
    children.push(new Paragraph({ children: [text(party.name || role, { bold: true }), text(` (${role})`)] }))
  }
  if (doc.signed) {
    children.push(
      new Paragraph({
        spacing: { before: 360 },
        alignment: AlignmentType.LEFT,
        children: [text(`Elektronicky podepsáno ${formatSignedAt(doc.signed.at)}. Otisk obsahu SHA-256: ${doc.signed.sha256}`, { size: 16 })],
      }),
    )
  }
  const file = new Document({
    creator: 'ZakazIQ',
    title: doc.heading,
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{ children }],
  })
  return Packer.toBuffer(file)
}
