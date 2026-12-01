# Dine-in workflow and A4 invoice checks

New orders use dine-in service. The service-type selector, parcel entry actions, guest-type field and advance-entry form have been removed. Existing saved parcel and advance records retain their historical values. New parcel orders and new or changed advances are rejected by the server.

New orders fill visit date and appointment time from restaurant time in Asia/Kolkata. Staff can adjust these when recording a phone booking. Invoice appointment details appear for walk-ins too.

The invoice uses the Sweet, two hearts, Rascal wordmark. Order type, guest type, advance and balance-after-advance rows are removed. Paid combines the recorded payments for the visit, including historical advances. Real invoices show Paid, Payment pending or Voided.

## Paper layout

- A4 portrait with 10 mm top, 11 mm left/right and 17 mm bottom margins.
- First page contains branding, guest and visit details, then the dish table.
- Browser print repeats the bill reference and dish headings on continuation pages. Downloaded PDFs add a continuation heading with guest and table context.
- Each dish row stays together. Totals, payment details, relationship and guest rating form one closing section that moves together if the remaining space is too short.
- Every page has a page number. Very long bills use as many pages as necessary.

## Manual checks

1. On Tables, Orders and Billing desk, verify there is no New parcel action. Start a dine-in order, select a table and confirm the current visit date and appointment time are already filled.
2. Open Guest & visit. Confirm guest type and advance input are absent. Save and reopen the order, then verify its appointment time stays saved.
3. Settle the bill at checkout. Open the invoice and confirm Order type, Guest type, Advance and Balance after advance are absent. Compare Grand total and Paid with checkout.
4. Print a short bill in A4 portrait at 100% or Actual size using the page margins. Disable browser-added headers and footers if they appear alongside the app's page numbering. Verify that the relationship and rating rows fit on the same page.
5. Download the same bill and compare its content with print. Test colour and black and white from both a desktop and phone.
6. Test a bill with about 30 dishes and a longer bill with long dish names and notes. Check repeated bill references and table headings, complete rows and page numbers. Check that the final settlement and relationship/rating sections stay together.
7. Inspect a historical bill that had an advance. Its paid total must still reflect all the money recorded. These records are kept for payment accuracy.

Browser PDF checks verify layout in Chrome. The restaurant's printer, driver margins and paper feed still need an actual print test.
