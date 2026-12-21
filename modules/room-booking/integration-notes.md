# Room booking integration

The room booking page uses the same authenticated workspace and customer editor as food billing. Accommodation has independent MongoDB room, reservation and command records. The five configured rooms and daily rates are the initial defaults. Changes to room settings are persisted.

## Billing rules

- One room per reservation, editable check-in and check-out and nightly rates.
- Room rates and extra charges use the agreed 5% combined GST in the accommodation calculation. Confirm production tax treatment and business particulars with the accountant.
- Advance and checkout payments use Cash and UPI. Reversals and returns preserve the payment history.
- Issued room invoices receive the shared sequential bill number and a business settings snapshot.
- Food orders and accommodation have distinct service types. Accommodation appears in shared Bills, Payments, GST, Sales, Reports, Overview, Customer history and Activity.

## Testing

- Without a configured MongoDB connection, the room booking page displays illustrative sample records.
- For connected demonstration records, initialize the isolated demo database with the existing demo seed and then run `npm run db:seed:room-booking`. The seed checks the demo database marker before creating fixtures.
- TypeScript, production webpack compilation, reservation and payment in-memory checks, connected UI simulation, and an A4 PDF sample have been checked.
- Validate the live MongoDB transaction and reports in the demonstration database before deployment.
