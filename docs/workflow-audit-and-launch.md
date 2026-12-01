# Sweet Rascal workflow and launch review

This is the 2 December 2026 audit. The diagrams show the current intended flow. Proposed changes are listed for approval.

## Issues to approve before changes

| Priority | Issue and evidence | Proposed change |
| --- | --- | --- |
| Block launch | **Full refund can offer the wrong amount after a correction.** Example reproduced with the current formulas. The guest paid ₹100, got ₹20 back, then paid ₹10 more after a correction. The server has ₹90 left to return, while the dialog offers ₹70. [Refund dialog](../components/refund-dialog.tsx) | Use the same refundable balance in the dialog and API. Verify full, partial and cancellation refunds after earlier changes. |
| Block launch | **Payments can be hard to recover before an invoice exists.** A room payment has no reversal action. Regular checkout removes the payment from the ledger when staff click Remove. Activity has a removal note, while Payments and its export lose the entry. [Room commands](../lib/server/room-food.ts) · [Checkout](../components/billing.tsx) · [Payments history](../lib/server/history.ts) | Give Owners a linked reversal with reason, amount and method. Preserve both entries. Apply the same approach to any legacy pre-order advance still in use. |
| Block launch | **A lost response can leave staff unsure whether money was recorded.** Regular checkout can get stuck on the old revision. Room saves use retry IDs, but the browser loses them on reload. A retried downward bill correction can also omit the refund in the reply. These are code-path findings. [Checkout](../components/restaurant.tsx) · [Room commands](../lib/server/room-food.ts) · [Correction commands](../lib/server/operations.ts) | Retain each payment request ID until its result is known. Show recorded/pending/failed status and a way to reload the result. Reload the complete bill after a correction retry. |
| Confirm accounting choice | **A correction made today can change yesterday’s Sales report.** Sales uses the corrected copy on the original issue date. An extra payment uses its collection date. [Sales pipeline](../lib/server/history.ts) | Confirm how the restaurant wants adjustments reported. Proposed approach is to keep the original issue-date sale and show dated corrections separately, subject to the accountant’s review. |
| High | **An occupied room table can be deleted or reduced below the guest count.** The server finds room-held tables but its capacity check then reads the regular order’s table field. [Catalog guard](../lib/server/operations.ts) | Check all table claims for the account. Test reductions, deletions and the release action. |
| Medium | **Room bill screens can show conflicting amounts.** The invoice and global Payments can show a correction or later refund while the room detail still lists the original collections. A billed order linked to a customer and then corrected can also appear twice in customer history. [Room bill read](../lib/server/room-food.ts) · [Customer history](../lib/server/history.ts) | Read issued payments and refunds from one source. Deduplicate the customer’s invoices before taking the latest five. |
| Medium | **Workspace search can bypass the unsaved-order prompt.** Some search result actions clear the order editor directly. Returning from a customer profile also resets the directory search. [Workspace navigation](../components/restaurant.tsx) | Reuse the leave-order prompt and preserve the customer search, page and focus. |
| Medium | **Key mobile actions take several steps to reach.** Phone pre-orders start in dishes while scheduling fields are elsewhere. Regular order actions sit under View order. Room partial payment is below the main details. Refund and correction controls are below the whole invoice. Billing Desk dismisses departure confirmation before the save result. [Order editor](../components/billing.tsx) · [Room screen](../components/room-guest-food.tsx) · [Billing Desk](../components/desk.tsx) · [Invoice](../components/invoice.tsx) | Start phone orders with scheduling. Surface the next step in the mobile order summary, show Record payment beside the room ledger, group Owner actions near the invoice heading, and keep departure open on failure. |
| Low | **A demo seed interrupted midway can skip the incomplete sample on rerun.** The existence check runs before the remaining fixture steps. [Room-food seed](../scripts/seed-room-food.cjs) | Resume incomplete demo fixtures safely. Add isolated examples of a returned partial payment and a correction on a different day once the flows are agreed. |

The review considered reintroducing parcel entry. The current restaurant requirement is dine-in only, so parcel creation remains outside the proposals. Historical records can still be viewed.

## Checks and limits

- Two independent reviewers inspected the workflow and mobile UI. Their findings were compared against the current code and browser results.
- 120 signed-in page checks passed across 14 Owner routes and 10 Staff routes at 320, 390, 768, 1024 and 1440 pixels. There was no page overflow or browser exception in this sweep. Dialogs and action placement were reviewed separately. This does not certify screen-reader, iOS keyboard or physical touch behaviour.
- Regular service tests passed for table claims, price reasons, sold-out items, GST snapshots, discounts, split payments, repeat issuance, refunds and departure. The room service tests passed for drafts, split payments, collision, stale revisions, grouped issuance, customer history, correction access and a fresh bill after issuance.
- The full Staff browser walk-through passed at 320 pixels, from dining table through dish selection, service, Billing Desk, checkout, cash change, issuance and table release. The same walk-through reproduced a saved payment disappearing from the Payments report after removal.
- TypeScript, report filtering, CSV, report totals, stale history navigation, mobile correction, discount adjustments, and A4 PDF generation for 2 to 150 dishes passed.
- Testing used temporary databases. The shared sample records were not changed during the audit.

## Production gates

1. Approve and fix the payment, refund and receipt recovery items. Decide how corrections should appear in daily Reports.
2. Stage the fixes and drop a network response after a successful save. Reconcile money in Payments, Bills, Reports, Activity and Customer History. Repeat with staff on two devices.
3. Verify the restaurant printer with short and long A4 invoices, contact sync on the real Android account, and WhatsApp handoff. Include Android and iOS keyboard and focus checks if staff use those devices.
4. Demonstrate Owner account recovery and session revocation. Verify error monitoring and an alert, confirm backups are configured, and restore a backup into a separate test database.
5. Walk through one pilot service with staff. Review invoice adjustments with the accountant, reconcile issued bills and refunds, and agree on the manual procedure for outages.

## 1. Regular dining

```mermaid
flowchart TD
    A[Choose a table] --> B{Table available and enough seats?}
    B -- No --> C[Choose another table]
    B -- Yes --> D[Find guest if needed and add dishes]
    D --> E{Draft or send to service?}
    E -- Draft --> F[Resume later]
    E -- Service --> G[Mark food served and request bill]
    G --> H[Review and settle]
    H --> I[Issue invoice]
    I --> J[Confirm guests left]
    J --> K[Table available]
```

| Edge case | Expected result |
| --- | --- |
| Two staff select the same table | The second claim is rejected. |
| Sold-out dish added | Addition is rejected. Dishes already ordered stay on the order. |
| Guest requests a dish outside the menu | Add a custom dish with a price reason. |
| Staff edits an outdated order | Refresh before saving the newer revision. |
| Guest leaves unpaid | Release the table and retain the amount due. |

## 2. Phone pre-order

```mermaid
flowchart TD
    A[Take phone pre-order] --> B[Choose the date and add dishes]
    B --> C[Save upcoming order]
    C --> D{Guest arrives?}
    D -- Yes --> E[Assign a table and start service]
    D -- No --> F[Keep pending or cancel]
    E --> G[Use regular dine-in checkout]
```

A reservation cannot take over a table still occupied. New advances are disabled. A legacy order with money recorded requires a settlement or refund path. Verify an actual cancellation with the restaurant before the pilot if historic advance records are still in use.

## 3. Room guest food

```mermaid
flowchart TD
    A[Open bill with room and guest] --> B[Add breakfast lunch or dinner]
    B --> C{Draft or saved meal?}
    C -- Draft --> D[Save or remove before issuing]
    C -- Saved --> E[Mark food served]
    E --> F[Release dining table if used]
    F --> G{Guest wants to settle?}
    G -- Later --> H[Keep open or record partial payment]
    H --> B
    G -- Now --> I[Collect remaining amount]
    I --> J[Issue one grouped invoice]
    J --> K[Later meals start a new bill]
```

| Edge case | Expected result |
| --- | --- |
| Same room used by a later guest | Open a separate bill with the new guest. |
| Same guest and room already have an open bill | Opening a duplicate is rejected. |
| Multiple meals share a date and session | They appear under one meal heading on the invoice. |
| Meals cross midnight | Each meal retains its recorded date and time. |
| Another device already changed the bill | The stale save is rejected. |
| Paid amount exceeds proposed reduced total | The edit is blocked. The open-payment return flow is a proposed fix. |
| Invoice already issued | Owner correction or refund applies. Additional meals require a new bill. |

## 4. Payment and issuance

```mermaid
flowchart TD
    A[Review dishes GST and price adjustment] --> B[Enter Cash UPI or Card payment]
    B --> C{Amount valid?}
    C -- No --> D[Correct amount or return cash change]
    C -- Yes --> E{Balance left?}
    E -- Yes --> B
    E -- No --> F[Issue invoice]
    F --> G[Open bill and record departure when appropriate]
```

A room bill can stay open after partial payment. Retrying the same operation should preserve one payment and one invoice. If a connection drops after payment, check the recorded payments and balance before entering money again. GST changes apply when the next order or room bill is first saved. The rate on existing orders is preserved.

## 5. Owner correction and refund

```mermaid
flowchart TD
    A[Open issued bill as Owner] --> B{Required change}
    B -- Details or dishes --> C[Correct bill]
    B -- Return money only --> D[Adjust issued bill]
    C --> E[Review revised GST and total]
    E --> F{Difference against net paid}
    F -- Lower --> G[Confirm amount returned]
    F -- Higher --> H[Confirm extra payment collected]
    F -- Same --> I[Save with reason]
    G --> I
    H --> I
    D --> J[Record full or partial refund and reason]
    I --> K[Check original bill history and Reports]
    J --> K
```

Staff cannot correct or refund issued bills. A stale correction or changed refund balance is rejected. The original remains available. For grouped bills, assign an added dish to a meal.

## 6. Customer and invoice handoff

```mermaid
flowchart TD
    A[Search for customer or add one] --> B[Attach to order or room food bill]
    B --> C[Issue bill]
    C --> D[Find invoice in customer history or Bills]
    D --> E{How to share}
    E -- Paper --> F[Print A4]
    E -- PDF --> G[Download PDF]
    E -- WhatsApp --> H[Open intended chat and attach saved PDF]
    A --> I{Google sync configured and enabled?}
    I -- Yes --> J[Check sync status and resolve any conflict]
    I -- No --> K[Use the customer in Sweet Rascal]
```

Phone numbers are optional. If Google finds a conflicting contact, review the match and retry. Actual phone sync and printer behaviour need a device test. For long A4 bills, verify repeated headings and totals only on the final page.

## 7. Reports and launch checks

```mermaid
flowchart TD
    A[Sign in as Owner] --> B[Choose dates and room or dining service]
    B --> C[Check sales refunds payments and activity]
    C --> D[Export matching rows]
    D --> E[Compare against issued invoices and payments]
    E --> F{Any mismatch?}
    F -- Yes --> G[Investigate before launch]
    F -- No --> H[Run a small staff pilot]
```

One grouped room invoice counts once in sales. If payment and issuance occur on different dates, use the payment date to verify the collection and the invoice date to verify the sale. Refund reports use the date of the refund. A temporary outage uses the current manual fallback agreed for the pilot. Offline billing is a separate phase.
