# Invoice review and test report

Reviewed on 1 December 2026. Changes are local and require deployment for the live website.

## What changed

- Clearer body text, field labels and bill number. The red branding and two-heart logo remain.
- Corrected bills identify their correction version.
- Payments are grouped by Cash, UPI and Card. Money returned during a correction is shown separately, so the net amount paid can be understood.
- For the reviewed bill, UPI received is ₹125.50 and Cash received is ₹300.00. After ₹100.00 returned, the net amount paid is ₹325.50.
- The refund panel now says Payments received, including additional correction payments, instead of calling the entire amount the original payment.
- Mobile dishes use readable stacked rows with quantity, unit price and amount labels. Downloaded PDFs retain the A4 table layout.
- PDF images render at approximately 288 dpi. Monochrome output is fully grayscale.
- Totals, payment details and the relationship/rating section align with the bottom of the final PDF page. Continuation pages show the bill reference, guest, table and repeated dish headers.
- PDF errors now explain oversized sections without suggesting Print A4 as an alternative to the same PDF generator.
- The correction API also rejects served quantities larger than ordered quantities.

## Automated checks that passed

### Invoice and responsive layout

- Generated PDFs with 2, 4, 30, 65 and 150 dishes.
- The examples produced 1, 1, 2, 3 and 7 pages respectively. The 150-dish example includes a long guest name, dish name and approximately 2,000 characters of dish notes.
- Every PDF page uses A4 portrait dimensions and includes the correct page number.
- Dish rows are neither lost nor duplicated across pages.
- Exactly one closing section appears, on the final page, aligned with the designated bottom boundary.
- Measured dish cells, totals and payment rows stay within their containers.
- Colour and monochrome copies render successfully. Monochrome pixels are grayscale.
- Mobile and desktop downloads render identically when using the same ink setting.
- Invoice screens fit 320, 390, 768 and 1920 pixel viewport widths without page or cell overflow.
- All generated PDF pages were rendered for visual review.
- The exact localhost bill SR2627/000004 loaded and downloaded through the authenticated UI. Its reviewed PDF has one page. No restaurant bill or payment records were edited during this review.

### Orders, checkout and access

- An empty database shows no invented food, tables or sales. Explicit seeding is repeatable.
- Staff can add dishes in existing categories but cannot modify existing dishes or categories.
- Retrying new-order creation preserves one order number.
- Two requests cannot occupy the same table. Stale order saves are rejected.
- Custom dishes, dish notes, served quantities and table moves save correctly.
- Sold-out additions are rejected. Changed prices require a reason.
- GST changes apply to new orders while existing orders retain their recorded GST rate.
- Discounts above the staff limit require Owner approval.
- Split Cash, UPI and Card payments settle the bill. Duplicate issue requests preserve one invoice.
- New tip inputs are ignored by the server.
- Refunds are Owner-only, cannot exceed the remaining paid balance, and are safe to retry.
- Departure releases the table and retains the order history. Parcel creation is rejected under the current dine-in-only rules.

### Owner corrections

- Staff and unauthenticated correction requests are rejected.
- Empty dishes, duplicate rows, invalid quantities, negative prices, invalid phone values and excessive served quantities are rejected.
- A stale refund balance or an incorrect settlement difference is rejected without changing the invoice or refunds.
- Correcting after a previous refund uses the retained net payment.
- Reductions create the expected refund. Increases record the expected extra collection.
- Concurrent retries using the same correction ID do not record duplicate money movements.
- Outdated correction versions are rejected.
- The original invoice remains unchanged and viewable.
- A correction saves through the mobile form.
- Cached development models accept new correction fields while preserving String bill IDs. The regression check also repairs the previously cached incorrect ID type.

### Reports and history

- Overview reconciles with sales/refund report totals after corrections and subsequent refunds.
- Sorting, pagination, changed filters, date validation, service/payment filters and refund statuses passed.
- CSV exports include all matching pages and protect against spreadsheet formulas in user-entered values.
- Date history queries use an index. Activity/payment date indexes are installed.
- Responsive history pages, retry states and delayed/stale response handling passed without browser errors.
- The production build and TypeScript checks passed.

## Manual checks at the restaurant

1. Print the reviewed bill on the actual restaurant printer. Choose A4 portrait, one page per sheet, and Actual size or Fit to printable area if the driver requests scaling. Confirm the last relationship/rating row stays on the same page.
2. Print one colour and one black-and-white copy. Check small text, ticks, rupee symbols and the logo.
3. Print a long bill. Check repeated column headings, sequential dish numbers and totals only on the final page.
4. On a phone and tablet, open a bill, change the ink mode, download it and open the PDF. Check the share link opens the intended WhatsApp chat, then attach the PDF manually.
5. Use a test order to add a custom dish, change its price with a reason, add a note, move the table, mark food served and settle with split payments.
6. As Owner, correct a test bill with a refund, then another with an extra collection. Check the invoice, correction history, refunds and report totals after refreshing.
7. Repeat a save after a slow connection. Confirm only one correction/payment exists. Do not physically collect the same extra amount again when retrying a recorded payment.
8. Sign in as Staff and confirm Owner corrections and sales reports are unavailable.
9. Open the same order on two devices. Save on one and confirm the other must refresh before saving an outdated change.
10. Confirm departure, then verify the table can accept the next party.

## Limits of this review

These checks cover the scenarios listed above, rather than proving that every possible application state is error-free. The physical printer, the deployed website, Google Contacts synchronization and offline operation were not tested here. Extremely long notes can move an entire dish row to the following page to keep that row intact. A section that cannot fit even on an empty page produces an error instead of silently clipping content. Original issued copies remain separate from later refund activity.
