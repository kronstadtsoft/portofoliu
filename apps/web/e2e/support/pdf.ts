const OBJECTS = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> >>',
] as const

export function tinyPdf(marker: string): Buffer {
  let pdf = `%PDF-1.4\n%${marker}\n`
  const offsets: number[] = []
  for (const [index, body] of OBJECTS.entries()) {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  }
  const startxref = pdf.length
  pdf += `xref\n0 ${OBJECTS.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${OBJECTS.length + 1} /Root 1 0 R >>\n`
  pdf += `startxref\n${startxref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}
