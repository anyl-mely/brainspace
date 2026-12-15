// Small synthetic PDF with a real xref. null is an image-only page, '' is blank.
export function testPdf(pages: (string | null)[], encrypted = false) {
  const kids = pages.map((_, i) => 4 + i * 2 + ' 0 R')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + kids.join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const page of pages) {
    const content =
      page === null
        ? 'q 50 0 0 50 10 10 cm BI /W 1 /H 1 /CS /G /BPC 8 ID A EI Q'
        : page
          ? 'BT /F1 ' + (page.length > 80 ? '0.01' : '12') + ' Tf 20 50 Td (' + page + ') Tj ET'
          : ''
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
        (objects.length + 2) +
        ' 0 R >>',
      '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
    )
  }
  // Standard security handler with no matching empty password.
  if (encrypted)
    objects.push(
      '<< /Filter /Standard /V 1 /R 2 /O <' +
        '01'.repeat(32) +
        '> /U <' +
        '02'.repeat(32) +
        '> /P -4 >>',
    )
  let text = '%PDF-1.7\n'
  const refs = ['0000000000 65535 f \n']
  for (const [i, obj] of objects.entries()) {
    refs.push(String(text.length).padStart(10, '0') + ' 00000 n \n')
    text += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  }
  const protection = encrypted ? ' /Encrypt ' + objects.length + ' 0 R /ID [<1234><1234>]' : ''
  return Buffer.from(
    text +
      'xref\n0 ' +
      refs.length +
      '\n' +
      refs.join('') +
      'trailer\n<< /Size ' +
      refs.length +
      ' /Root 1 0 R' +
      protection +
      ' >>\nstartxref\n' +
      text.length +
      '\n%%EOF\n',
  )
}
