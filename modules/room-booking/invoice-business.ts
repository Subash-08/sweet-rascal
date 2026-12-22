import type { InvoiceBusiness } from './booking-types';

export function roomBookingInvoiceBusiness(settings: InvoiceBusiness): InvoiceBusiness {
  return {
    name: 'Regent Hill Side Villa and Resort',
    gstin: '33ABBPV9349P1ZT',
    address: settings.address,
    phone: settings.phone,
    footer: settings.footer,
  };
}
