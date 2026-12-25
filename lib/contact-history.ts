import { contactFullName, rupees, visitTotals, type Bill, type Refund } from './demo';
import { bookingTotals } from '../modules/room-booking/booking-calculations';

export const historyStart = '[Sweet Rascal visit history v1]';
export const historyEnd = '[/Sweet Rascal visit history]';
const datesStart = '[Sweet Rascal visit dates]';
const datesEnd = '[/Sweet Rascal visit dates]';
export const googleContactBytes = 128 * 1024;
export type ContactVisit = { id: string; issuedDate: string; sort: string; dates: string[]; detail: string; manualNote?: string; manualAt?: string };
const clean = (value: unknown) => typeof value === 'string' ? value.trim().replace(/\r\n/g, '\n') : '';
const oneLine = (value: unknown) => clean(value).replace(/[\r\n]+/g, ' ');
const dayLabel = (value: string) => /^\d{4}-\d{2}-\d{2}/.test(value)
  ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value.slice(0, 10) + 'T12:00:00+05:30')) : value;

export function contactVisit(bill: Bill, refunds: Refund[] = [], manual: { text?: string | null; at?: string | null } = {}): ContactVisit {
  const o = bill.order, room = bill.roomBooking, food = bill.roomFood;
  const service = room ? 'Room stay' : food ? 'Room food' : 'Dining';
  const start = room?.checkIn ?? (food?.groups.map(g => g.date + 'T' + g.time).sort()[0]) ?? o.date + 'T' + (o.time || bill.time);
  const dates = room ? [`${dayLabel(room.checkIn)} – ${dayLabel(room.checkOut)} — ${service}`]
    : [...new Set(food ? food.groups.map(g => g.date) : [o.date])].sort().map(d => `${dayLabel(d)} — ${service}`);
  const manualNote = clean(manual.text), manualAt = clean(manual.at);
  const addManual = () => { if (manualNote) lines.push('', `Contact note${manualAt ? ' (added ' + dayLabel(manualAt) + ')' : ''}:`, manualNote); };
  const lines = [`${dayLabel(start)}${start.slice(11, 16) ? ', ' + start.slice(11, 16) : ''} | ${service}`, `Bill: ${bill.id}`];
  const add = (label: string, value: unknown) => { const text = oneLine(value); if (text) lines.push(`${label}: ${text}`); };
  if (room) {
    const t = bookingTotals(room.invoice?.booking ?? room);
    add('Room', room.roomName); add('Stay', `${dayLabel(room.checkIn)} ${room.checkIn.slice(11, 16)} – ${dayLabel(room.checkOut)} ${room.checkOut.slice(11, 16)}`);
    lines.push(`Days: ${t.count} | Rate/day: ${rupees(room.rate, true)}`);
    if (room.guestCount) lines.push(`Guests: ${room.guestCount}`);
    add('Address', room.guestAddress); addManual();
    for (const extra of room.extraItems ?? []) { lines.push(`Extra: ${oneLine(extra.name)} — ${rupees(extra.amount, true)}`); add('Extra note', extra.note); }
    if (room.extraCharge && !room.extraItems?.length) lines.push(`Extra: ${rupees(room.extraCharge, true)}`);
    if (room.discount) lines.push(`Discount: ${rupees(room.discount, true)}`);
    lines.push(`GST: ${rupees(t.cgst + t.sgst, true)}`, `Total: ${rupees(t.total, true)}`);
    if (t.advance) lines.push(`Advance: ${rupees(t.advance, true)}`);
    if (t.roomPayment) lines.push(`Room payment: ${rupees(t.roomPayment, true)}`);
    add('Stay note', room.notes);
  } else {
    if (o.covers) lines.push(`Guests: ${o.covers}${o.extraCovers ? ' | Extra guests: ' + o.extraCovers : ''}`);
    add('Table', bill.tableName); add('Room', food?.room);
    for (const [label, value] of [['Host', o.host], ['Referred by', o.referral], ['Pet', o.pet], ['Breed', o.breed], ['From', o.hometown], ['Staying at', o.stay], ['Origin', o.nativity], ['Relationship', o.relationship]] as const) {
      if (value !== 'Unspecified') add(label, value);
    }
    addManual();
    lines.push('', 'Food:');
    const groups = food?.groups ?? [{ date: o.date, time: o.time, session: o.session, items: o.items }];
    for (const group of groups) {
      if (food) lines.push(`${dayLabel(group.date)} ${group.time} | ${group.session}`);
      for (const item of group.items) { lines.push(`${item.quantity} × ${oneLine(item.name)} — ${rupees(item.quantity * item.price, true)}`); add('Dish note', item.note); }
    }
    const t = visitTotals(o, bill.taxRate);
    if (t.saving) lines.push(`Discount: ${rupees(t.saving, true)}`);
    lines.push('', `GST: ${rupees(t.tax * 2, true)}`, `Total: ${rupees(t.total + (o.tip ?? 0), true)}`);
    add('Visit note', o.notes);
  }
  const methods = new Map<string, number>();
  for (const p of [...(o.advance ? [o.advance] : []), ...bill.payments]) methods.set(p.method, (methods.get(p.method) ?? 0) + p.amount);
  if (methods.size) lines.push('Paid: ' + [...methods].map(([method, amount]) => `${method} ${rupees(amount, true)}`).join(' | '));
  const returned = refunds.reduce((sum, r) => sum + r.amount, 0);
  if (returned) lines.push(`Refunded: ${rupees(returned, true)}`);
  if (refunds.some(r => r.cancelled)) lines.push('Status: Cancelled');
  if (bill.voided) lines.push('Status: Voided');
  if (bill.correctionVersion) lines.push(`Corrected: version ${bill.correctionVersion}`);
  return { id: bill.id, issuedDate: bill.date, sort: start, dates, detail: lines.join('\n'), manualNote, manualAt };
}

/** Only recognise a managed section when it matches the previously saved copy exactly. */
export function manualGoogleNote(current: string, previous?: string): string {
  if (!previous?.includes(historyStart)) return current;
  let manual = current;
  for (const [startMarker, endMarker] of [[datesStart, datesEnd], [historyStart, historyEnd]]) {
    if (!previous.includes(startMarker)) continue;
    const start = previous.indexOf(startMarker), end = previous.lastIndexOf(endMarker);
    if (end < start) throw new Error('The saved visit summary needs review.');
    const managed = previous.slice(start, end + endMarker.length);
    if (manual.split(managed).length !== 2) throw new Error('Visit history was edited in Google. Review the Google note before syncing; no text was removed.');
    manual = manual.replace(managed, '');
  }
  return manual.trim();
}

export function composeContactNote(name: string, manual: string, visits: ContactVisit[], budget: number) {
  const sorted = [...visits].sort((a, b) => a.sort.localeCompare(b.sort) || a.id.localeCompare(b.id));
  if (!sorted.length) {
    if (new TextEncoder().encode(JSON.stringify(manual)).length > budget) throw new Error('Manual notes exceed Google contact space. They remain saved in CRM; shorten them before syncing.');
    return { note: manual, omitted: 0 };
  }
  if ([historyStart, historyEnd, datesStart, datesEnd].some(marker => manual.includes(marker))) {
    throw new Error('The manual note contains a copied generated history section. Review it before syncing; the original text remains saved in CRM.');
  }
  const dates = [...new Set(sorted.flatMap(v => v.dates))];
  const protectedDates = [datesStart, `Customer: ${oneLine(name)}`, '', 'Visit dates:', ...dates].join('\n');
  const escapedBytes = (text: string) => new TextEncoder().encode(JSON.stringify(text)).length - 2;
  const blocks = sorted.map(v => '----------\n' + v.detail);
  const sizes = blocks.map(escapedBytes);
  let detailBytes = sizes.reduce((sum, size) => sum + size, 0);
  const seen = new Set([manual.trim()]);
  const archived: string[] = [];
  // Linear scan: do not repeatedly render the entire history while discarding older entries.
  for (let omit = 0; omit <= sorted.length; omit++) {
    const prefix = [protectedDates, ...(archived.length ? ['', 'Preserved manual entries:', ...archived] : []), datesEnd, '', manual.trim(), '', historyStart].join('\n');
    const heading = prefix + '\n\n' + (omit ? `${omit} older visit detail(s) available in CRM.\n\n` : '') + 'Visit details:\n';
    const ending = '\n' + historyEnd;
    const count = sorted.length - omit;
    const bytes = 2 + escapedBytes(heading) + detailBytes + Math.max(0, count - 1) * escapedBytes('\n\n') + escapedBytes(ending);
    if (bytes <= budget) return { note: heading + blocks.slice(omit).join('\n\n') + ending, omitted: omit };
    detailBytes -= sizes[omit] ?? 0;
    const removed = sorted[omit];
    const oldManual = removed?.manualNote?.trim();
    if (oldManual && !seen.has(oldManual)) {
      archived.push(`${dayLabel(removed.manualAt || removed.sort)} | Bill: ${removed.id}\n${removed.manualNote}`);
      seen.add(oldManual);
    }
  }
  throw new Error('All visit dates and manual notes exceed Google contact space. They remain saved in CRM. Sync paused; protected text was not deleted.');
}
