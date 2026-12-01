# Owner bill corrections

Open an issued bill and select **Correct bill**. Edit the name or phone printed on that bill, dish names, quantities and prices. Add or remove dishes as needed. The form shows the corrected total and any extra payment or refund needed. Enter a reason and confirm the money movement before saving.

Changes to the name or phone on a bill apply only to that bill. The saved customer profile is edited separately. Table assignment, invoice date, GST rate and invoice numbering stay tied to the original service record.

### Price adjustment

Select **Price adjustment** inside Correct bill to reduce the subtotal by a fixed rupee amount or a percentage. The adjustment is applied before GST. For a ₹600 subtotal with 2.5% CGST and 2.5% SGST, the original total is ₹630. A 10% reduction produces a ₹567 total and, when the original ₹630 was fully paid, a ₹63 refund. An amount reduction of ₹50 produces a ₹577.50 total and a ₹52.50 refund.

The form shows the subtotal, reduction, GST, corrected total and required settlement. Use the correction reason field for the reason. Changes to the adjustment reset the money-returned/collected confirmation. **Remove adjustment** removes an existing reduction, with any resulting collection shown before saving. The original invoice and correction history remain available. Corrected invoices display the discount and adjusted GST, and reporting uses the existing correction/refund accounting.

Only the Owner can apply an issued-bill adjustment. Negative, zero, overly precise and excessive reductions are rejected. The corrected total must remain above zero; use the refund flow for a full refund. Requests without the new adjustment field retain existing adjustments for compatibility with older clients.

The original invoice is retained. Corrected copies use the existing bill number and a recorded correction version. **Correction history** lists each reason, actor and time. **View original invoice** opens the original copy.

The transaction saves the corrected copy, payment or refund, order event and audit entry together. Staff cannot call the correction endpoint. Stale correction versions and refund balances are rejected. Repeated submissions use the same request ID to prevent duplicate payments or refunds. Cancelled and voided bills cannot be corrected.

Sales reports keep gross sales and refunds separate. A lower corrected amount produces a linked refund. A higher amount records the additional collection. Overview uses the net amount after refunds. Tax adjustment documents required by the restaurant's accountant remain a separate launch requirement.

## A4 layout

The settlement, payment details, relationship and guest-rating sections sit at the bottom of the final PDF page. Dish rows remain above them. Long bills retain continuation headings and numbered pages. **Print A4** prints the same prepared PDF as **Download PDF**, so these actions use identical page layout. Browser keyboard printing can use a different HTML layout.

## Manual checks

1. As Owner, open a paid bill and change a guest spelling without changing its amount. Enter a reason and save. Check the correction history, then open the original.
2. Reduce a dish price. Confirm the displayed refund against the amount actually returned. Check Refund history and Reports.
3. Increase quantity or add a dish. Collect and confirm the extra amount, then check Payments and the corrected copy.
4. Correct a bill that was already partially refunded. Verify that the difference uses the net amount still retained.
5. Open the correction on two devices. Save on one, then verify the second must reopen the latest bill before saving.
6. Sign in as Staff and verify that Correct bill is absent. Check that the original invoice remains viewable after an Owner correction.
7. Download and print short and long bills. Check that the final settlement block sits above the page-number footer without overlapping dishes.

## Development save failure

Next.js can retain an older Mongoose model during hot reload. With strict schemas, saving newly added correction fields then fails even though other database operations work. Model registration now adds newly declared fields to the cached development schema. Production starts with the complete schema.

When selecting individual schema fields, automatic ID and timestamp generation must be disabled. Otherwise a selected field can bring in a default ObjectId and replace the String bill ID. Registration now preserves those fields and repairs the cached ID type from the earlier implementation. Run `node scripts/check-model-cache.cjs` to check both situations. The authenticated localhost invoice endpoint for SR2627/000004 returned HTTP 200 after this fix, without editing the bill.

Verified after this fix: TypeScript, production build, cached-schema reproduction, Owner and Staff access, prior refunds, extra payments, repeated submissions, conflicting edits, original invoice preservation, report totals and mobile correction saving. A read-only check of SR2627/000004 found no correction and matching invoice/order payments of ₹315, with ₹100 already refunded. The failed attempt did not record the additional ₹110.50.
