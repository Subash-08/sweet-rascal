# Room guest food: UI review

## Database-backed workflow

Signed-in workspaces now save room food bills and meals in MongoDB. Use the **Open bills** and **Issued bills** views to work on accounts, and the **Room guest food** service filter in Bills, Payments, Reports and Activity. Customer history links to the issued food invoice. Each issued invoice counts once in sales. Payment entries retain their original dates and methods. The existing Owner correction and refund dialogs open from the issued invoice, with a meal selector for added dishes.

Room food and dine-in orders share table availability. **Finish dining** releases the table independently of settling the food bill. Concurrent edits require a refresh. Retried payments and issuance use the same submission ID.

To add samples to the existing demo database, run `npm run db:seed:room-food`. Sample Rose has breakfast, lunch and a partial payment. Sample Fern has a breakfast draft. Sample Canopy has a settled breakfast, lunch and dinner invoice. See [local demo configuration](billing-and-exports-checklist.md#full-demo-dataset) to open them on port 3001.

GST is saved per order or room food bill when first created. Enter half the total in Settings, such as 5 for a combined 10%. Stored invoices and already-open orders retain their rate.

The remaining sections describe the browser-only preview used for the original design review.

## Open the preview

Go to `/room-guest-food`, choose **Room guest food** in navigation, or use the room-food link on the Billing desk. The Take order chooser also links here.

This is an interactive UI preview. It uses sample accounts saved in this browser under a separate preview key. No room-food records, payments, customer contacts or sales are written to MongoDB or Google. The existing restaurant records and reports are not mixed with preview data. Reset clears only this preview.

## What is included

- Room name/number and guest name are required. Phone is optional. Guest count is the only other opening field.
- Existing customer-search and customer-editor components are reused with preview-only customers.
- Open and issued food-bill lists show room, guest, meal orders, payments, status and balance.
- Meals have a date, time, session, optional dining table, dishes, quantities, prices and notes.
- Add a custom dish, search/filter the menu, and see sold-out dishes. Changed dish prices require a reason.
- Save a draft, save a meal, or save and open settlement. Drafts do not contribute to totals.
- Mark food served. Finish dining to release the preview table while keeping the room food bill open.
- Record partial payments and split the remaining payment across Cash, UPI and Card.
- A running food bill can include meals from several dates. Repeated meals in the same session/date are grouped on the invoice.
- Issue an invoice only after full payment and after drafts are saved or removed. Confirm any outstanding food-served check.
- Start a new food bill for the same guest after an invoice is issued. The previous bill stays unchanged.
- Preview Payments, Customers, Activity and Owner-only Sales views demonstrate the linked information.
- Sales counts each issued invoice once. Search and issued-date filters apply to the sales CSV download.
- Mobile layouts have bottom navigation and a separate balance/Add meal/Settle action bar. Desktop uses a meal workspace and side summary.

## Invoice design

The invoice reuses the existing Sweet Rascal header, two-heart logo, red rules, typography, settlement block and footer. Room and meal dates are added above the dish table. Unneeded appointment/pet/location fields are omitted for the room-food copy.

Each group shows its date, meal session, dishes and subtotal. The final section shows the combined subtotal, CGST, SGST, payments received and total paid. Colour and black-and-white modes, PDF download, A4 printing and WhatsApp opening use the existing bill preview.

Continuation pages repeat the bill reference, room, guest and table columns. A meal heading stays with its first dish, and a meal subtotal stays with its last dish. When a meal crosses a page, its heading repeats with Continued. Closing totals appear once, at the bottom of the last page.

Invoice numbers begin with PREVIEW so that these samples can be distinguished from real invoices.

## Checks completed

- TypeScript and production build checks.
- Pure-model checks: drafts excluded, correct partial-payment balance, grouping repeated breakfasts, grouping multiple dates, unique dish references, invoice creation without changing the open account, and saved GST rates.
- Browser checks at 320, 390, 768, 1440 and 2560 pixels.
- Open/issued lists and all preview tabs fit desktop and mobile widths.
- Full guest selection, breakfast draft, saved breakfast, partial cash payment, lunch, table release, remaining UPI payment and invoice issuance.
- New food bill after issuance retains the guest and starts without previous dishes.
- Browser refresh retains preview records. Staff cannot see the Sales tab.
- Overpayments are rejected. Drafts block invoice issuance. Paid food bills cannot be removed.
- Reused customer creation and custom dish entry work inside the preview.
- One-page grouped invoice and a five-page invoice containing 108 dishes across three days were generated and visually reviewed.
- Existing restaurant invoice tests passed for 2, 4, 30, 65 and 150 dishes.
- The browser workflow made no server writes and reported no page errors.

## What to check before approving

1. Open Room Rose. Review the breakfast/lunch groups, partial payment and balance.
2. Open Room Fern. Its breakfast is a draft, so the amount due is zero until you save the meal.
3. Create a new food bill. Check that the four fields are sufficient and labels are clear.
4. Find a customer or use Add customer. Confirm that the name and phone populate correctly.
5. Add breakfast. Try dish search, quantity, notes, a changed price with a reason, and a custom dish.
6. Save a draft, leave the page, return and edit it. Save the meal and check the amount.
7. Record part of the amount, add lunch or dinner, and check the accumulated balance.
8. Choose a dining table, mark food served and finish dining. The food bill should remain open.
9. Try removing a meal whose removal would make the paid amount exceed the new total. The UI should stop the change.
10. Settle the remainder using different payment methods. Save/remove remaining drafts, confirm food service and issue the food bill.
11. Inspect the colour and black-and-white invoice. Download it and try an actual A4 print on your restaurant printer.
12. Start a new food bill for that guest. Confirm the previous meals and payments are not carried into the new bill.
13. Check customer history, payment entries, activity times and the single sales row for the issued bill inside this preview.
14. Check the main screens, forms and bottom actions on your phone, tablet and monitor.

## After UI approval

The next implementation connects accounts, meal orders, payment records, invoice numbering and invoice snapshots to MongoDB. It also connects room meals to the real dining-table occupancy rules and merges issued room invoices into the real Billing desk, Bills, Payments, Customers, Reports and Activity pages.

Server-side permissions, concurrent-device conflicts, idempotent payment/issuance requests, and Owner correction/refund handling for grouped room invoices must be implemented and tested at that stage. The current browser preview is not a substitute for those server checks, does not sync between devices and is not offline production billing. Room bookings and room charges remain in the manual register.
