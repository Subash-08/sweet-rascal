import type { InvoiceBusiness } from './booking-types';

export const roomBookingGstin = '33ABBPV9349P1ZT';

export function roomBookingInvoiceBusiness(settings: InvoiceBusiness): InvoiceBusiness {
  return {
    name: 'Regent Hill Side Villa and Resort',
    gstin: roomBookingGstin,
    address: settings.address,
    phone: settings.phone,
    footer: settings.footer,
  };
}
