export const invoiceBusinesses = ['sweet-rascal', 'rhs'] as const;
export type InvoiceBusinessKey = typeof invoiceBusinesses[number];

export function invoiceSeries(business: InvoiceBusinessKey, date: string) {
  const year = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return (business === 'rhs' ? 'RHS' : 'SR') + String(year).slice(-2) + String(year + 1).slice(-2);
}

export function invoiceNumber(series: string, sequence: number) {
  return series + '/' + String(sequence).padStart(6, '0');
}

export type InvoiceSequence = {
  business: InvoiceBusinessKey;
  series: string;
  next: number;
  lastUsed: number;
};
