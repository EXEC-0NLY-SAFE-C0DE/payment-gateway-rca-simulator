# Payment Gateway & RCA Simulator

Interactive browser-based sandbox simulating end-to-end payment processing across **Merchant**, **Payment Gateway**, and **Upstream Bank/Provider** with real-time `X-Trace-Id` log tracing and Root Cause Analysis (RCA) tools.

🔗 **Live Demo:** https://exec-0nly-safe-c0de.github.io/payment-gateway-rca-simulator

---

## Architecture & Pipeline

```text
[ 01. MERCHANT / CHECKOUT ] ──► [ 02. PAYMENT GATEWAY ] ─────────► [ 03. PAYMENT PROVIDER ]
  • Card form & PCI masking       1. HMAC-SHA256 Auth (401)          • 200 OK (Instant Sync)
  • Request payload builder       2. Idempotency Check (409)         • 202 Accepted + Async Webhook
  • HMAC-SHA256 signing           3. Luhn Checksum (400)             • 402 Insufficient Funds
  • Negative test toggles         4. Risk & Amount Limits (422/403)  • 403 3-D Secure Failed
                                  5. Transaction Ledger & Logs       • 504 Upstream Timeout
```
---

## Key Features & Simulated Scenarios

1. **Cryptographic Request Signing (`HTTP 401`):**
   Computes deterministic **HMAC-SHA256** signatures (`X-Signature`) over sorted request parameters via Web Crypto API. Includes a *"Corrupt X-Signature"* toggle to test gateway rejection.

2. **Idempotency Control (`HTTP 409`):**
   Prevents duplicate charges on network retries by checking `order_id` against the gateway ledger (`Retry Same Order ID`).

3. **Card Validation via Luhn Algorithm (`HTTP 400`):**
   Validates raw card numbers using the Luhn checksum before routing upstream, while strictly masking PANs (`4276****1007`) in logs and previews (PCI DSS compliance).

4. **Risk & Gateway Limits Engine (`HTTP 422 / 403`):**
   Enforces minimum/maximum transaction thresholds (`$10.00 – $5,000.00`) and screens card PANs against an antifraud blacklist.

5. **Asynchronous Webhook Processing (`HTTP 202` -> `SUCCESS`):**
   Simulates delayed bank authorization where the provider returns `202 Accepted` (`PENDING`) and fires an asynchronous `POST` webhook callback after 3 seconds.

6. **Distributed Tracing & Log Explorer (`X-Trace-Id`):**
   Propagates a unique `X-Trace-Id` across all three services. Clicking any transaction row or trace ID filters the live JSON log stream for rapid Root Cause Analysis (RCA).

---

## Tech Stack

* **Frontend:** Vanilla HTML5, CSS3 (Grid / Custom Properties), Modular ES6+ JavaScript (`type="module"`)
* **Security & Validation:** Web Crypto API (`HMAC-SHA256`), Luhn Checksum, PCI PAN Masking
* **Hosting:** Zero-dependency static deployment via GitHub Pages
