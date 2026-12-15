import 'server-only';
import { jsPDF } from 'jspdf';
import { ApiError } from './auth';

export async function reportPdf(filename: string, title: string, dates: string, headers: string[],
  rows: AsyncIterable<(string | number | boolean | null | undefined)[]>, signal: AbortSignal, cover?: (pdf: jsPDF) => void) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true });
  const margin = 11, lineHeight = 4.5, pageBottom = 195;
  const available = pdf.internal.pageSize.getWidth() - margin * 2;
  const widths = headers.map(header => Math.max(12, header.length));
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  const columns = widths.map(width => available * width / totalWidth);
  let y = 0;
  function draw(cells: string[][], height: number, heading = false) {
    if (heading) {
      pdf.setFillColor(245, 234, 229);
      pdf.rect(margin, y, available, height, 'F');
    }
    pdf.setTextColor(38, 30, 28);
    pdf.setFont('helvetica', heading ? 'bold' : 'normal');
    let x = margin;
    cells.forEach((lines, index) => {
      if (lines.length) pdf.text(lines, x + 1.5, y + 4, { lineHeightFactor: 1.4 });
      x += columns[index];
    });
    y += height;
    pdf.setDrawColor(224, 216, 212);
    pdf.line(margin, y, margin + available, y);
  }
  function startPage() {
    pdf.setTextColor(120, 37, 29);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.text(title, margin, 14);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.text(dates, margin, 20);
    y = 25;
    pdf.setFontSize(8.5);
    pdf.setFont('helvetica', 'bold');
    const wrapped = headers.map((header, index) => pdf.splitTextToSize(header, columns[index] - 3) as string[]);
    draw(wrapped, Math.max(...wrapped.map(lines => lines.length)) * lineHeight + 2, true);
  }
  if (cover) { cover(pdf); pdf.addPage(); }
  startPage();
  for await (const record of rows) {
    if (signal.aborted) throw new ApiError(499, 'Download cancelled.');
    pdf.setFont('helvetica', 'normal');
    const cells = columns.map((width, index) => pdf.splitTextToSize(String(record[index] ?? ''), width - 3) as string[]);
    let remaining = Math.max(...cells.map(lines => lines.length), 1);
    let offset = 0;
    if (y + (remaining * lineHeight + 2) > pageBottom && y > 46) { pdf.addPage(); startPage(); }
    while (remaining) {
      const count = Math.min(remaining, Math.floor((pageBottom - y - 2) / lineHeight));
      if (count > 0) {
        draw(cells.map(lines => lines.slice(offset, offset + count)), count * lineHeight + 2);
        remaining -= count;
        offset += count;
      }
      if (remaining) { pdf.addPage(); startPage(); }
    }
  }
  for (let page = 1; page <= pdf.getNumberOfPages(); page++) {
    pdf.setPage(page);
    pdf.setFontSize(8);
    pdf.text(`Page ${page} of ${pdf.getNumberOfPages()}`, margin + available, 202, { align: 'right' });
  }
  return new Response(pdf.output('arraybuffer'), { headers: { 'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${filename}.pdf"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
