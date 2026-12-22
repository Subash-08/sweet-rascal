import { jsPDF } from 'jspdf';
import { getFontEmbedCSS, toCanvas } from 'html-to-image';

type InvoiceOutput = 'download' | 'print-both' | 'print-front' | { backCopies: number };

/** Lay out the invoice or guest letter at paper width before rendering the A4 pages. */
export async function downloadInvoicePdf(source: HTMLElement, billId: string, output: InvoiceOutput = 'download') {
  const roomBooking = source.dataset.invoiceKind === 'room-booking';
  const invoiceBrand = roomBooking ? source.dataset.invoiceBrand || 'Regent Hill Side Villa and Resort' : 'Sweet Rascal';
  const closingSelector = roomBooking ? '[data-invoice-closing]' : '.sr-invoice-closing';
  const backCopies = typeof output === 'object' ? output.backCopies : 0;
  if (typeof output === 'object' && (!Number.isInteger(backCopies) || backCopies < 1 || backCopies > 100)) {
    throw new Error('Enter a whole number from 1 to 100.');
  }
  const frame = document.createElement('iframe');
  frame.title = 'Preparing invoice PDF';
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', left: '-10000px', top: '0', width: '1000px', height: '1200px', border: '0' });
  document.body.append(frame);
  try {
    const doc = frame.contentDocument;
    if (!doc) throw new Error('Could not prepare the invoice.');
    doc.documentElement.className = document.documentElement.className;
    doc.body.className = document.body.className;
    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'));
    const ready = styles.map(style => {
      const clone = style.cloneNode(true) as HTMLElement;
      const loaded = clone.tagName === 'LINK' ? new Promise<void>((resolve, reject) => {
        clone.onload = () => resolve();
        clone.onerror = () => reject(new Error('Invoice styles could not load. Try again.'));
      }) : Promise.resolve();
      doc.head.append(clone);
      return loaded;
    });
    await Promise.all(ready);
    const paperStyle = doc.createElement('style');
    paperStyle.textContent = `
      html, body { margin: 0; padding: 0; background: white; }
      .pdf-page.sr-invoice-sheet { width: 710px; height: 980px; margin: 0 0 20px; padding: 0; border: 0; border-radius: 0; box-shadow: none; font-size: 9pt; line-height: 1.25; overflow: visible; }
      .pdf-page .sr-invoice-mark { font-size: 18pt; }
      .pdf-page .sr-invoice-head { gap: 7px; margin-bottom: 8px; }
      .pdf-page .sr-invoice-visit { gap: 9px; margin-bottom: 9px; }
      .pdf-page .sr-invoice-field { padding: 3px 1px; }
      .pdf-page .sr-invoice-items :is(th, td) { padding: 4px 6px; }
      .pdf-page .sr-invoice-items tbody td { height: auto; }
      .pdf-page .sr-invoice-choices { padding: 4px 6px; gap: 4px 9px; }
      .pdf-page .sr-invoice-reverse { margin: 0; border: 0; }
      .pdf-page .sr-invoice-print-ref { display: none; }
      .pdf-page[data-invoice-kind="room-booking"] { display: block; width: 710px; height: 980px; min-height: 0; margin: 0 0 20px; padding: 0; border: 0; border-radius: 0; box-shadow: none; font-size: 9pt; line-height: 1.25; overflow: visible; }
      .pdf-page[data-invoice-kind="room-booking"] header h2 { font-size: 18pt; }
      .pdf-page[data-invoice-kind="room-booking"] table { min-height: 0; }
      .pdf-page[data-invoice-kind="room-booking"] :is(th, td) { padding: 4px 6px; }
      .pdf-page[data-invoice-kind="room-booking"] [data-invoice-writing-space] td { padding: 0; }
      .pdf-continuation { display: flex; justify-content: space-between; gap: 12px; padding: 0 0 10px; color: var(--sr-red); font-weight: 700; }
    `;
    doc.head.append(paperStyle);
    const measuring = source.cloneNode(true) as HTMLElement;
    measuring.classList.add('pdf-page');
    doc.body.append(measuring);
    await doc.fonts.ready;
    const fontEmbedCSS = await getFontEmbedCSS(measuring);
    const closingHeight = measuring.querySelector(closingSelector)?.getBoundingClientRect().height ?? 0;
    const tableFooterHeight = roomBooking ? measuring.querySelector('tfoot')?.getBoundingClientRect().height ?? 0 : 0;
    measuring.remove();

    const pages: HTMLElement[] = [];
    const height = 980;
    let page: HTMLElement;
    let table: HTMLTableElement | undefined;
    function newPage(continuation = true) {
      page = source.cloneNode(false) as HTMLElement;
      page.classList.add('pdf-page');
      if (pages.length && continuation) {
        const heading = doc!.createElement('div');
        heading.className = 'pdf-continuation';
        const brand = source.querySelector('.sr-invoice-mark')?.getAttribute('aria-label') ?? source.querySelector('header h2')?.textContent?.trim() ?? 'Sweet Rascal';
        const label = doc!.createElement('span');
        label.textContent = brand;
        const reference = doc!.createElement('span');
        reference.textContent = 'Bill ' + billId + ' · Continued';
        heading.append(label, reference);
        page.append(heading);
        const context = doc!.createElement('p');
        context.className = 'pdf-continuation-context';
        const values = Array.from(source.querySelectorAll(roomBooking ? '[data-invoice-meta] dl > div' : '.sr-invoice-field')).filter(field =>
          ['guest name', roomBooking || source.querySelector('.sr-invoice-room-note') ? 'room' : 'name of table'].includes(field.querySelector('dt')?.textContent?.toLowerCase() ?? ''));
        context.textContent = values.map(field => `${field.querySelector('dt')?.textContent}: ${field.querySelector('dd')?.textContent}`).join(' · ');
        page.append(context);
      }
      doc!.body.append(page);
      pages.push(page);
      table = undefined;
    }
    function fits(extraHeight = 0) {
      const last = page.lastElementChild;
      return !last || last.getBoundingClientRect().bottom - page.getBoundingClientRect().top + extraHeight <= height;
    }
    function appendBlock(element: Element) {
      const clone = element.cloneNode(true);
      page.append(clone);
      if (!fits()) {
        clone.parentNode?.removeChild(clone);
        newPage();
        page.append(clone);
        if (!fits()) throw new Error('A bill section is too long to fit on A4. Shorten the guest details or footer and try again.');
      }
    }
    const reverse = source.querySelector('.sr-invoice-reverse');
    if (backCopies && !reverse) throw new Error('Could not find the back-side letter.');
    if (!backCopies) newPage();
    for (const section of Array.from(source.children)) {
      if (backCopies || section === reverse) continue;
      if (section.tagName !== 'TABLE') { appendBlock(section); continue; }
      const original = section as HTMLTableElement;
      function newTable() {
        table = original.cloneNode(false) as HTMLTableElement;
        for (const part of Array.from(original.children)) if (part.tagName !== 'TBODY' && !(roomBooking && part.tagName === 'TFOOT')) table.append(part.cloneNode(true));
        table.append(doc!.createElement('tbody'));
        page.append(table);
      }
      newTable();
      const rows = Array.from(original.tBodies[0].rows).filter(row => !roomBooking || !row.hasAttribute('data-invoice-writing-space'));
      let mealHeading: HTMLTableRowElement | undefined;
      for (let index = 0; index < rows.length; index++) {
        if (rows[index].classList.contains('sr-invoice-meal-heading')) mealHeading = rows[index];
        const batch = [rows[index]];
        // A meal heading travels with its first dish, and a subtotal with its last dish.
        if (rows[index].classList.contains('sr-invoice-meal-heading') && rows[index + 1]) batch.push(rows[++index]);
        if (rows[index + 1]?.classList.contains('sr-invoice-meal-subtotal')) batch.push(rows[++index]);
        const clones = batch.map(row => row.cloneNode(true));
        table!.tBodies[0].append(...clones);
        // Keep the last dish (and any meal subtotal) with the settlement when they fit together.
        if (!fits(index === rows.length - 1 ? closingHeight + tableFooterHeight : 0)) {
          clones.forEach(clone => clone.parentNode?.removeChild(clone));
          if (!table!.tBodies[0].rows.length) table!.remove();
          newPage();
          newTable();
          if (mealHeading && !batch[0].classList.contains('sr-invoice-meal-heading')) {
            const continued = mealHeading.cloneNode(true) as HTMLTableRowElement;
            continued.cells[0].append(' · Continued');
            table!.tBodies[0].append(continued);
          }
          table!.tBodies[0].append(...clones);
          if (!fits()) throw new Error('An item description is too long to fit on A4. Shorten it and try again.');
        }
        if (batch.some(row => row.classList.contains('sr-invoice-meal-subtotal'))) mealHeading = undefined;
      }
      if (roomBooking && original.tFoot) {
        if (!fits(tableFooterHeight + closingHeight)) {
          newPage();
          newTable();
        }
        table!.append(original.tFoot.cloneNode(true));
      }
    }
    // Add ruled boxes only after pagination, using space already reserved above the closing block.
    const lastPage = pages.at(-1);
    const closing = lastPage?.querySelector<HTMLElement>(closingSelector);
    if (lastPage && closing) {
      const bottomSpace = height - (closing.getBoundingClientRect().bottom - lastPage.getBoundingClientRect().top);
      const lastTable = lastPage.querySelector<HTMLTableElement>(roomBooking ? 'table' : '.sr-invoice-items');
      if (lastTable && bottomSpace >= 24) {
        if (roomBooking) {
          const blank = source.querySelector<HTMLTableRowElement>('[data-invoice-writing-space]')?.cloneNode(true) as HTMLTableRowElement | undefined;
          if (blank) {
            blank.style.height = Math.floor(bottomSpace - 1) + 'px';
            lastTable.tBodies[0].append(blank);
          }
        } else {
          const blankRowCount = Math.floor(bottomSpace / 24);
          const rowHeight = bottomSpace / blankRowCount;
          const blanks = lastTable.createTBody();
          blanks.className = 'sr-invoice-blank-rows';
          blanks.setAttribute('aria-hidden', 'true');
          for (let index = 0; index < blankRowCount; index++) {
            const row = blanks.insertRow();
            row.style.height = Math.floor((index + 1) * rowHeight) - Math.floor(index * rowHeight) + 'px';
            for (let column = 0; column < 5; column++) row.insertCell();
          }
        }
      }
      if (!lastTable) {
        closing.style.marginTop = Math.max(0, bottomSpace) + 'px';
        closing.classList.add('sr-invoice-closing-detached');
      }
    }
    const moveTurnOver = output === 'print-front' && pages.length > 1;
    const turnover = moveTurnOver ? closing?.querySelector('.sr-invoice-turn-over') : undefined;
    const turnoverText = turnover?.textContent?.trim();
    turnover?.remove();
    if (reverse && output !== 'print-front') {
      newPage(false);
      page!.append(reverse.cloneNode(true));
      if (!fits()) throw new Error('The reverse side does not fit on one A4 page.');
    }
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    pdf.setProperties({ title: backCopies ? 'Sweet Rascal guest letter' : invoiceBrand + ' bill ' + billId });
    for (const [index, paper] of pages.entries()) {
      if (index) pdf.addPage('a4', 'portrait');
      const canvas = await toCanvas(paper, { pixelRatio: 3, backgroundColor: '#ffffff', fontEmbedCSS, width: 710, height });
      const imageAlias = backCopies ? 'guest-letter' : undefined;
      pdf.addImage(canvas, 'PNG', 11, 10, 188, height * 188 / 710, imageAlias);
      if (index === 0 && turnoverText) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(14);
        pdf.text(turnoverText, 105, 278, { align: 'center' });
      }
      for (let copy = 1; copy < backCopies; copy++) {
        pdf.addPage('a4', 'portrait');
        pdf.addImage(canvas, 'PNG', 11, 10, 188, height * 188 / 710, imageAlias);
      }
      canvas.width = 0;
      canvas.height = 0;
    }
    if (output !== 'download') {
      const url = URL.createObjectURL(pdf.output('blob'));
      const printable = document.createElement('iframe');
      printable.title = backCopies ? 'Print A4 guest letter' : 'Print A4 invoice';
      Object.assign(printable.style, { position: 'fixed', width: '1px', height: '1px', bottom: '0', border: '0' });
      printable.onload = () => { printable.contentWindow?.focus(); printable.contentWindow?.print(); };
      printable.src = url;
      document.body.append(printable);
      window.setTimeout(() => { printable.remove(); URL.revokeObjectURL(url); }, 300_000);
    } else await pdf.save(invoiceBrand.replace(/[^a-z0-9_-]+/gi, '-') + '-' + billId.replace(/[^a-z0-9_-]/gi, '-') + '.pdf', { returnPromise: true });
  } finally { frame.remove(); }
}
