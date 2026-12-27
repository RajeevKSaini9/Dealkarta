# CLAUDE.md

Guidance for AI coding assistants and engineers working in the **DealKarta™** MERN repository.

## Project Identity

- **Name**: DealKarta™ (Trademark registration filed; BRD v1.0, 18 December 2026)
- **Stack**: MERN with TypeScript — MongoDB (`mongoose`), Express 4 (`server.ts`), React 19 + Tailwind CSS v4 (`src/`), Node.js.
- **Persistence Mode**: Dual-mode repository in `server/db/store.ts`.
  - Uses Mongoose + MongoDB when `MONGODB_URI` is configured and reachable.
  - Falls back to atomic file persistence (`server/data/dealkarta_db.json`) when `MONGODB_URI` is absent so preview/dev environments run cleanly with zero external daemon.
  - Whenever adding or modifying an entity, update **both** `server/models/schemas.ts` (Mongoose definition + indexes), `server/db/store.ts` (repository methods), `server/db/erdMetadata.ts`, and `src/types.ts`.

## Commands

```bash
npm run dev       # Start Express + Vite dev middleware on port 3000 (tsx server.ts)
npm run build     # Build Vite client to dist/ and bundle server.ts to dist/server.js
npm start         # Run production server (node dist/server.js)
npm run seed      # Populate realistic sample data into configured DB (tsx server/db/seedCli.ts)
npm run lint      # Type-check with tsc --noEmit
```

## Non-Negotiable BRD Invariants

Do NOT violate these domain rules when changing code:

1. **UUID String IDs**: Keep non-sequential UUIDs (`crypto.randomUUID()`) for exposed entity IDs and keep human-readable references (`lead_ref`, `booking_ref`, `statement_ref`) separate.
2. **No Global Unique Customer Phone**: `customers.mobile_normalized` MUST NOT be globally unique. The same customer may enquire about multiple projects. Duplicate detection is scoped by `(project_id, time_window)` and creates `duplicate_cases` preserving evidence.
3. **Consent Evidence**: Every lead registration captures a separate `customer_consents` document with `purpose`, `notice_version`, `status`, `captured_at`, and `source`.
4. **Immutable Mandate Versions & Lead Snapshots**:
   - Never mutate an activated `mandate_versions` document. Commercial updates always create `version_no + 1`.
   - Every `lead` stores `mandate_version_id`, `route`, rates, basis, trigger, and `protection_expires_at` at submission.
   - Always calculate `commission_records` from the **lead's locked `mandate_version_id`**, never from the project's latest mandate.
5. **Exact Decimal Arithmetic**: Never use JavaScript floating-point math for money or commission percentages. Use `server/utils/money.ts` (`BigInt`-scaled fixed-point arithmetic) on the backend and `Decimal128` in Mongoose schemas. Store currency code (`INR` default).
6. **Append-Only Logs**: `lead_events`, `commission_adjustments`, and `audit_logs` are append-only. Never update or delete historical rows in place.
7. **Separate Financial Lifecycle**: Keep these entities distinct:
   - `commission_records` (entitlement calculated from booking + locked mandate)
   - `builder_commission_statements` (builder confirmation)
   - `builder_receipts` (cash received; enforce unique `bank_reference`)
   - `partner_payables` (approved liability with `tax_withheld` and `net_amount`)
   - `payout_batches` & `payout_transactions` (supports partial payments and retries; enforce unique `payment_reference`)
   - `commission_adjustments` (cancellations, deductions, reversals)
8. **Time-Stamped Inventory**: Always append new `inventory_snapshots` with `as_of_at`. Flag stale snapshots clearly in the UI (default threshold: > 7 days old).
9. **Soft Deletion Only**: Never hard-delete records referenced by leads or financial history.

## Security Rules

- Never hardcode API keys, database URLs, or passwords. Read secrets from `process.env`.
- Password hashing uses `crypto.scryptSync` with random per-user salt and `crypto.timingSafeEqual`.
- Session tokens are HMAC-SHA256 `Authorization: Bearer` tokens stored strictly in React state/memory (never `localStorage` or `sessionStorage`).
- Validate every request body with `zod` and reject NoSQL operator keys (starting with `$` or containing `.`).
- Enforce RBAC and resource scoping on every protected `/api/*` route (Partners see only their leads/payables; Builders see only their projects/leads/statements; Finance manages receipts/payables/payouts; Admin manages verification/tickets/audit).
- Never use `dangerouslySetInnerHTML` or unvalidated `href`/`src` schemes.

## Frontend Design Conventions

- Fonts: `Plus Jakarta Sans` (display/headings), `DM Sans` (body), `IBM Plex Mono` (`tabular-nums` for IDs, RERA refs, currency, and timestamps).
- Follow single-elevation hairline cards (`border-slate-200`), zero decorative status dots, zero pill badge sandwiches (use clean unboxed metadata with `·` separators), and 4.5:1 text contrast.
- Keep images strictly under `/src/assets/images/` referenced as root-relative URL strings; never import `.jpg` files inside `server.ts` or backend modules.
- Preserve responsive sidebar workspace layout and crisp single-line navigation controls (`whitespace-nowrap shrink-0`).
