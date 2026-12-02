# Promotion engine design

## Campaign lifecycle

Inflora starts in Draft. The draft includes seven exact IDR deposit tiers and a Rp200,000 cap per transaction. Admins use the Promotions tab to edit configurations and tiers, preview economics, schedule, activate, pause, duplicate or archive a campaign. Every write requires password confirmation and a reason. Configuration and status updates produce optimistic versions and immutable revision records. Schedule transitions are evaluated against UTC timestamps. The UI renders campaign dates in Asia/Jakarta.

The engine supports `TOPUP_BONUS` in IDR. A future `PAYMENT_DISCOUNT` needs its own payment amount, provider verification and settlement rules. The server rejects unsupported promotion types. Campaign tiers are stored as validated JSON within each configuration and revision. Fixed bonuses and basis-point percentages are mutually exclusive at the tier level. Exact matching requires an exact tier. Threshold matching uses the highest qualifying tier. Landing and top-up preset visibility control placement. The quote always discloses the award on a qualifying deposit. The engine floors percentage bonuses and applies the cap before converting IDR to whole microcredits.

## Invoice lifecycle

1. Generate a short-lived, account-bound quote, choosing the first qualifying campaign by priority and ID. Save the amount, method, revision, tier, bonus IDR and server-calculated microcredits.
2. In the payment order transaction, lock the account and campaign, recheck eligibility and limits, and bind the quote once. Pending quotes that have not been reserved do not consume budget. A lower-priority quote retains its terms during its short lifetime, subject to revision and limit checks.
3. Create the provider invoice after committing its order and reservation. Where available, the provider expiry shortens the reservation deadline. QRIS and crypto have maximum reservation windows of 30 minutes and 24 hours.
4. The existing provider verification submits authoritative settlement. Apply the purchased credit, promotional credit, redemption, credit lot and audit trail in one transaction. An in-time reservation uses its revision even after edits or pause.
5. A late verified QRIS payment receives purchased credit only. Late or anomalous crypto transfers follow the existing review policy. Failed, expired and cancelled invoices release the reservation or age out of eligibility.
6. A verified full refund reverses promotional and purchased value plus any attributable referral commission. The ledger collects available credits immediately and carries a shortfall against future credits. Bonus already forfeited through expiration is excluded from the refund clawback.

The first-deposit rule uses existing deposit history and prevents parallel live first-deposit reservations. Once an invoice is validly reserved, a separate later deposit does not invalidate it. Analytics records first-deposit status at settlement. Refunded deposits remain part of historical deposit eligibility.

## Wallet and usage

Purchased and promotional credits use the existing wallet ledger. The wallet has no customer cash withdrawal or outgoing credit-transfer path. Referral compatibility controls whether a promotion-qualified cash deposit earns an existing cash-based referral commission. The bonus and crypto FX add-on never enter the commission base.

Promotional lots attribute credits already recorded in the ledger. Usage holds allocate earliest-expiring promotional credits first and release the unused allocation on completion or rejection. Expiry runs before usage reservation and in a background sweep. A pending usage hold can settle at its original rate. Expired unused portions of a released hold are forfeited. Analytics distinguishes available, held and consumed promotional units. The available and consumed figures are current for the cohort selected by redemption date.

## Published pricing

The pricing view uses published billable models and the configured IDR-per-major-credit rate. The current billing contract supplies text prices per million input or output tokens and the maximum input length. Effective promotional pricing uses the actual capped bonus at the package amount and assumes full credit utilization.
