# Owner bill corrections

Open an issued bill and select **Correct bill**. Edit the name or phone printed on that bill, dish names, quantities and prices. Add or remove dishes as needed. The form shows the corrected total and any extra payment or refund needed. Enter a reason and confirm the money movement before saving.

Use **Find customer** if the bill has no linked profile. If the saved profile differs from the details already printed, confirm that the bill belongs to the selected customer. You can use the saved name and phone on the invoice or keep the details already entered. The link appears in the customer’s bill history. An existing customer link is protected, and editing the printed name or phone does not change the saved profile.

Use **Visit details** to fill in missing fields. For regular bills this includes guest counts, host, referral, pet details, hometown, place of stay, and visit times. Room guest bills expose the guest count and preserve the room and meal dates. Table assignment, invoice issue date, GST rate and invoice numbering stay tied to the original service record.

### Price adjustment

Select **Price adjustment** inside Correct bill to reduce the subtotal by a fixed rupee amount or a percentage. The adjustment is applied before GST. For a ₹600 subtotal with 2.5% CGST and 2.5% SGST, the original total is ₹630. A 10% reduction produces a ₹567 total and, when the original ₹630 was fully paid, a ₹63 refund. An amount reduction of ₹50 produces a ₹577.50 total and a ₹52.50 refund.

The form shows the subtotal, reduction, GST, corrected total and required settlement. Use the correction reason field for the reason. Changes to the adjustment reset the money-returned/collected confirmation. **Remove adjustment** removes an existing reduction, with any resulting collection shown before saving. The original invoice and correction history remain available. Corrected invoices display the discount and adjusted GST, and reporting uses the existing correction/refund accounting.

Only the Owner can apply an issued-bill adjustment. Negative, zero, overly precise and excessive reductions are rejected. An existing complimentary bill can be corrected at ₹0. To return the full amount on a paid bill, use **Record refund**.

The original invoice is retained. Corrected copies use the existing bill number and a recorded correction version. **Correction history** lists each reason, actor and time. **View original invoice** opens the original copy.

The transaction saves the corrected copy, payment or refund, order event and audit entry together. Staff cannot call the correction endpoint. Stale correction versions and refund balances are rejected. Repeated submissions use the same request ID to prevent duplicate payments or refunds. Cancelled and voided bills cannot be corrected.

Sales reports keep gross sales and refunds separate. A lower corrected amount produces a linked refund. A higher amount records the additional collection. Overview uses the net amount after refunds. Tax adjustment documents required by the restaurant's accountant remain a separate launch requirement.

## A4 layout

The settlement, payment details, relationship and guest-rating sections sit at the bottom of the final PDF page. Dish rows remain above them. Long bills retain continuation headings and numbered pages. **Print A4** prints the same prepared PDF as **Download PDF**, so these actions use identical page layout. Browser keyboard printing can use a different HTML layout.

## Manual checks

Use test bills and test customer profiles for these checks.

1. **Add a missed customer on a regular bill.** As Owner, open a paid bill with a manually entered guest name but no customer link. Use **Find customer** to choose a saved profile with a different name. Confirm the match and fill in the host or referral under **Visit details**. Save with a reason. Check the corrected invoice, **View original invoice**, and the customer’s **Previous bills**. The bill should appear once and payment totals should be unchanged. Reopen **Correct bill** and verify the existing link cannot be replaced.
2. **Correct a room guest bill.** Open an issued room bill from **Room guest food → Issued bills → Open food bill → Open invoice**. Use a bill with breakfast and lunch. Link a missed customer or verify the existing link. Correct the guest count, add a dish to lunch, and remove an incorrectly billed breakfast item. Check the dish grouping, corrected total, original invoice, and customer history. If the removed dish was breakfast’s last item, the corrected invoice should omit that meal and the original should still show it.
3. **Check extra payment and refunds.** Increase a paid bill’s quantity and verify the extra collection before saving. On a different bill with a prior partial refund, lower a dish price and verify the difference against the net amount already paid. Check **Payments**, **Reports → Refunds**, and **Correction history**. Try **Record refund** on a separate test bill to verify that you can record a refund without editing dishes.
4. **Check discounts and complimentary bills.** In Checkout, remove an applied discount using **Remove adjustment** after recording a partial payment. Check that GST and balance recalculate and the recorded payment is still listed. On an issued ₹0 complimentary bill, correct the name or visit details. Verify the total remains ₹0 and no payment or refund is created.
5. **Check roles and stale saves.** Open the same bill on two Owner devices. Save a correction on one, then try saving from the second. Reopen the bill when prompted and verify only one correction was recorded. Sign in as Staff and check that **Correct bill** and **Record refund** are absent.
6. **Check contact validation.** In Customers, try `0000000000` as the main phone and as an additional contact number. Check the field-specific message. Then try saving a customer with the main phone blank and no grouped additional numbers. If testing a connected Google account, use an approved test contact and look for **Synced** or the specific reason under **Sync pending**.
7. **Check mobile and print.** On mobile and tablet, open the customer search and Visit details without horizontal scrolling. Download and print short and long corrected bills. Use A4 portrait and check that the final settlement block and room meal headings fit.

## Development save failure

Next.js can retain an older Mongoose model during hot reload. With strict schemas, saving newly added correction fields then fails even though other database operations work. Model registration now adds newly declared fields to the cached development schema. Production starts with the complete schema.

When selecting individual schema fields, automatic ID and timestamp generation must be disabled. Otherwise a selected field can bring in a default ObjectId and replace the String bill ID. Registration now preserves those fields and repairs the cached ID type from the earlier implementation. Run `node scripts/check-model-cache.cjs` to check both situations. The authenticated localhost invoice endpoint for SR2627/000004 returned HTTP 200 after this fix, without editing the bill.

Verified after this fix: TypeScript, production build, cached-schema reproduction, Owner and Staff access, prior refunds, extra payments, repeated submissions, conflicting edits, original invoice preservation, report totals and mobile correction saving. A read-only check of SR2627/000004 found no correction and matching invoice/order payments of ₹315, with ₹100 already refunded. The failed attempt did not record the additional ₹110.50.
