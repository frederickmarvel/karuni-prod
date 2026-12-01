# FX policy

IDR remains the authoritative unit for wallet credit, model pricing, API billing, and chat usage.

For crypto checkout, the gross invoice is calculated exactly as:

```text
ceil(credit_amount_idr × 10000 / (10000 - fx_buffer_bps))
```

The default is 300 bps and the hard configuration maximum is 500 bps. A Rp100,000 credit therefore creates a Rp103,093 invoice before provider fees, with a Rp3,093 FX-protection charge. The wallet still receives exactly Rp100,000 worth of credits. The buffer is applied once; provider fees are not recreated locally.

The executable primary quote comes from NOWPayments. CoinGecko's USDT/IDR and USDT/USD spot response is the independent reference. Rates cache for 60 seconds, expire after 300 seconds, and may deviate by at most 200 bps. The same threshold detects a USDT/USD depeg. Stale, depegged, divergent, missing, or malformed data disables new crypto invoices only.

Every order stores both sources, timestamps, deviation, depeg check, buffer, invoice amount, and provider pay amount. Financial credit and invoice arithmetic uses integers/decimal strings and `BigInt`, not binary floating point.

For future model procurement, maintain a separate 5% FX headroom when converting supplier costs and alert when projected gross margin falls below 25%. This policy does not change existing model prices automatically and is not part of checkout pricing.
