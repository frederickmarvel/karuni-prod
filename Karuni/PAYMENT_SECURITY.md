# Payment security

NOWPayments checkout is gated by explicit merchant eligibility and remains disabled by default. The server owns amounts, rates, currencies, network allowlists, order ownership, status, and wallet credit decisions. Browser values are never authoritative.

IPNs require `x-nowpayments-sig`. Karuni recursively sorts JSON object keys, serializes the canonical object, calculates HMAC-SHA512 with the IPN secret, and uses a constant-time comparison. The request must be JSON and is capped by the shared 1 MiB body limit. A valid IPN only triggers a fresh authenticated provider status request.

Credit requires all of the following: matching internal order ID, provider payment ID, native IDR invoice amount, allowlisted payment currency/network identifier, exact expected payment (subject only to the configured underpayment tolerance), non-late settlement, and authoritative `finished` status. Partial, overpaid, late, wrong-currency, refunded, failed, and conflicting payments are not auto-credited. Exceptional funds enter `review`; there are no automatic refunds or balance clawbacks.

PostgreSQL settlement locks the payment row and user balance in one transaction. Unique deposit and ledger references plus `credited_at` prevent duplicate wallet/referral effects during webhook replay or concurrent reconciliation. Background reconciliation continues when new crypto checkout is disabled, provided provider credentials remain configured.

Secrets must never enter source control, frontend payloads, logs, screenshots, or support tickets. Rotate a compromised API key/IPN secret in NOWPayments and the secret store, disable new crypto checkout first, and continue manual reconciliation of already-created invoices.
