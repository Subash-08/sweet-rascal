import 'server-only';
import type { jsPDF } from 'jspdf';
import { dailyHeadline, type DailyReportResponse } from '../history';

export function drawDailyCover(pdf: jsPDF, day: string, data: DailyReportResponse, to = day) {
  const ink = '#2b211f', muted = '#74645f', accent = '#8b261e';
  const money = (paise: number) => 'INR ' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const top = data.dishes.slice(0, 5);
  function text(label: string, x: number, y: number, size = 10, options?: { bold?: boolean; color?: string; right?: boolean }) {
    pdf.setFont('helvetica', options?.bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(options?.color ?? ink);
    pdf.text(label, x, y, { align: options?.right ? 'right' : 'left' });
  }
  function card(x: number, y: number, width: number, height: number, fill = '#ffffff') {
    pdf.setFillColor(fill);
    pdf.setDrawColor(fill === accent ? fill : '#e7d9d4');
    pdf.roundedRect(x, y, width, height, 3, 3, 'FD');
  }
  function bar(x: number, y: number, width: number, fill: string) {
    if (width <= 0) return;
    pdf.setFillColor(fill);
    pdf.rect(x, y, width, 2.8, 'F');
  }
  function dishName(value: string, width: number) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    const lines: string[] = pdf.splitTextToSize(value, width);
    return lines.length === 1 ? value : lines[0].slice(0, -1) + '…';
  }

  pdf.setFillColor('#faf6f3');
  pdf.rect(0, 0, 297, 210, 'F');
  text('SWEET RASCAL', 12, 16, 10, { bold: true, color: accent });
  text('Daily Sales Dashboard', 12, 27, 24, { bold: true });
  text((to === day ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long' }).format(new Date(day + 'T12:00:00Z')) : day + ' to ' + to) + '  |  IST', 12, 34, 10, { color: muted });
  dailyHeadline(data).forEach(({ label, value, currency, detail }, index) => {
    const x = 12 + index * 69, color = index === 0 ? '#ffffff' : ink;
    card(x, 41, 66, 31, index === 0 ? accent : '#ffffff');
    text(label.toUpperCase(), x + 5, 49, 9, { bold: true, color });
    text(currency ? money(value) : value.toLocaleString('en-IN'), x + 5, 59, 17, { bold: true, color });
    text(detail, x + 5, 66, 8, { color: index ? muted : '#ffebe4' });
  });
  card(12, 79, 135, 61);
  card(150, 79, 135, 61);
  text('Top selling menu items', 17, 88, 13, { bold: true });
  text(top[0] ? 'Best seller: ' + dishName(top[0].name, 105) : 'No dishes sold in this period.', 17, 94, 8, { color: muted });
  top.forEach((dish, index) => {
    const y = 101 + index * 8;
    text(`${index + 1}. ${dishName(dish.name, 44)}`, 17, y, 9, { bold: true });
    bar(66, y - 2.4, 28, '#f3e6e0');
    bar(66, y - 2.4, 28 * dish.quantity / top[0].quantity, accent);
    text(`${dish.quantity} sold  |  ${money(dish.subtotal)}`, 142, y, 8, { right: true });
  });
  text('Payment collection', 155, 88, 13, { bold: true });
  text('By payment date, after payment reversals', 155, 94, 8, { color: muted });
  const paymentRows = data.paymentCollection.length > 4 ? [...data.paymentCollection.slice(0, 3),
    { method: 'Other methods', amount: data.paymentCollection.slice(3).reduce((sum, row) => sum + row.amount, 0) }] : data.paymentCollection;
  const colors = ['#a44c13', '#227465', '#566682', '#836c47'];
  const total = data.payments.summary.amount;
  let offset = 0;
  bar(155, 98, 125, '#f3e6e0');
  paymentRows.forEach(({ method, amount }, index) => {
    const y = 106 + index * 5.7;
    if (total > 0 && paymentRows.every(entry => entry.amount >= 0)) {
      const width = 125 * amount / total;
      bar(155 + offset, 98, width, colors[index]);
      offset += width;
    }
    bar(155, y - 2.3, 2.7, colors[index]);
    text(method, 160, y);
    text(money(amount), 280, y, 10, { bold: true, right: true });
  });
  text('TOTAL COLLECTION', 155, 135, 9, { bold: true, color: muted });
  text(money(total), 280, 135, 13, { bold: true, color: accent, right: true });

  card(12, 147, 273, 47);
  text('Dish sales', 17, 156, 13, { bold: true });
  text('Before discounts and GST', 17, 162, 8, { color: muted });
  text('Date', 17, 169, 9, { bold: true });
  text('Dish', 63, 169, 9, { bold: true });
  text('Quantity sold', 208, 169, 9, { bold: true, right: true });
  text('Dish sales', 280, 169, 9, { bold: true, right: true });
  top.slice(0, 3).forEach((dish, index) => {
    const y = 176 + index * 6;
    text(day === to ? day : 'Period total', 17, y);
    text(dishName(dish.name, 110), 63, y);
    text(String(dish.quantity), 208, y, 10, { right: true });
    text(money(dish.subtotal), 280, y, 10, { right: true });
  });
}
