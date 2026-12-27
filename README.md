# DealKarta™ (MERN Stack)

Real estate freelancer & channel partner distribution platform covering **Partner Portal**, **Builder Portal**, **Finance & Commission Desk**, **Admin & Governance Console**, and an **Interactive 31-Entity ERD Explorer**.

Built from the DealKarta™ BRD v1.0 (18 December 2026) using **MongoDB (Mongoose)**, **Express**, **React 19**, and **Node.js / TypeScript**.

---

## Architecture Overview

DealKarta enforces every core BRD invariant across one shared backend and database model:

- **MongoDB / Mongoose Schemas (`server/models/schemas.ts`)** — All 31 logical entities translated into Mongoose models with UUID string IDs (`_id`), `Decimal128` monetary fields, compound unique indexes, and time-series snapshot indexing.
- **Dual-Mode Persistence (`server/db/store.ts`)** — Connects directly to MongoDB/Atlas when `MONGODB_URI` is provided. When `MONGODB_URI` is omitted (for example in local previews without a running `mongod`), it falls back automatically to an atomic server-side JSON store (`server/data/dealkarta_db.json`) enforcing the exact same unique constraints, append-only histories, and decimal calculations.
- **Exact Decimal Arithmetic (`server/utils/money.ts`)** — Uses `BigInt`-scaled fixed-point arithmetic (4 decimal places) for commissions, taxes, shares, and rounding; floating-point math is never used for money.
- **Immutable Commercial Snapshots** — Every `mandate_version` becomes immutable once activated. Commercial changes always create a new version (`version_no + 1`). Every `lead` stores `mandate_version_id`, `route`, rates, basis, trigger, and `protection_expires_at` at submission time. Historical commissions are always calculated from the lead's locked snapshot, never the latest mandate.
- **Separated Financial Ledger** — `commission_records` (entitlement), `builder_commission_statements` (builder confirmation), `builder_receipts` (cash received), `partner_payables` (liability & TDS), `payout_batches` + `payout_transactions` (partial payouts & retries), and `commission_adjustments` (append-only reversals/deductions) are strictly separate entities.
- **Privacy & Duplicate Rules** — `customers.mobile_normalized` is **not** globally unique. Duplicate detection runs per `(project_id, time_window)` and creates an auditable `duplicate_cases` record without deleting evidence. Consent records are versioned with notice version, purpose, source, timestamp, and withdrawal history.

---

## Service Boundaries

1. **Identity & Access** — `users`, `roles`, `user_roles`, scrypt password hashing, HMAC-signed Bearer session tokens.
2. **Partner & Agency** — `partner_profiles`, `agencies`, `agency_members`.
3. **Builder & Project** — `builders`, `builder_members`, `projects`, `project_documents`, `project_media`, `inventory_snapshots`.
4. **Commercials** — `builder_agreements`, `commission_mandates`, `mandate_versions`.
5. **Lead** — `customers`, `customer_consents`, `leads`, `lead_events` (append-only), `duplicate_cases`.
6. **Sales** — `site_visits`, `bookings`, `booking_milestones`.
7. **Commission & Finance** — `commission_records`, `builder_commission_statements`, `builder_receipts`, `partner_payables`, `payout_batches`, `payout_transactions`, `commission_adjustments` (append-only).
8. **Notification** — `notifications` delivery log.
9. **Admin & Audit** — `support_tickets`, `audit_logs` (immutable before/after JSON snapshots).

---

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
Copy `.env.example` to `.env` and populate values as needed:
```env
MONGODB_URI=mongodb://127.0.0.1:27017/dealkarta
SESSION_SECRET=replace-with-long-random-secret
ADMIN_BOOTSTRAP_PASSCODE=
```

### 3. Seed Sample Domain Data (Optional for External MongoDB)
```bash
npm run seed
```
Seeds RERA-verified developer projects (Gurugram, Noida, Pune, Bengaluru), builder agreements, versioned commission mandates, partner/agency profiles, customers, consents, leads, duplicate cases, site visits, bookings, milestones, commission records, receipts, payables, payout batches, support tickets, and audit logs.

### 4. Run Development Server
```bash
npm run dev
```
Runs Express + Vite middleware on `http://localhost:3000`.

### 5. Build & Run Production
```bash
npm run build
npm start
```

---

## Authentication & First-Run Setup

- Passwords are hashed on the server using Node `crypto.scryptSync` with per-user random salts and verified via `crypto.timingSafeEqual`.
- Session tokens are HMAC-SHA256 signed `Authorization: Bearer` tokens stored strictly in client memory (never in `localStorage` or `sessionStorage`).
- **First-Run Admin Claim**: When `ADMIN_BOOTSTRAP_PASSCODE` is unset and no admin password hash exists yet, open **Sign In / Claim Admin** inside the app to set the initial Admin password. Once claimed, the bootstrap endpoint locks automatically.
- Partner, Builder, and Finance users can register new accounts via **Register Account** (assigned `PARTNER` role by default; Admin promotes/verifies elevated roles inside **Admin & Governance**).

---

## Key API Routes

| Group | Method & Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| Auth | `GET /api/auth/status` | Public | Returns bootstrap claim status & DB mode |
| Auth | `POST /api/auth/claim-admin` | Bootstrap | One-time first-run Admin password setup |
| Auth | `POST /api/auth/register` | Public | Register a new Partner account |
| Auth | `POST /api/auth/login` | Public | Authenticate & issue Bearer token |
| Auth | `GET /api/auth/me` | Auth | Current user, roles & scoped memberships |
| Catalog | `GET /api/overview` | Public / Scoped | KPIs & active projects (PII excluded when unauthenticated) |
| Catalog | `GET /api/projects` | Public | Filterable project list with latest inventory & active mandate |
| Catalog | `GET /api/projects/:id` | Public | Full project detail, snapshot history, documents, mandate versions |
| Projects | `POST /api/projects` | Builder / Admin | Create a new RERA-registered project |
| Projects | `POST /api/projects/:id/inventory` | Builder / Admin | Append timestamped `inventory_snapshots` entry |
| Commercials | `POST /api/projects/:id/mandate-versions` | Finance / Admin | Create immutable new `mandate_version` (`v+1`) |
| Leads | `GET /api/leads` | Auth (Scoped) | List leads scoped by Partner / Agency / Builder / Admin |
| Leads | `POST /api/leads` | Partner / Admin | Atomic lead + consent + duplicate check + mandate snapshot |
| Leads | `POST /api/leads/:id/events` | Auth | Append status transition / note to `lead_events` |
| Leads | `POST /api/leads/:id/visits` | Auth | Schedule site visit |
| Leads | `POST /api/duplicates/:id/resolve` | Admin / Builder | Resolve duplicate review case |
| Sales | `POST /api/bookings` | Builder / Admin | Convert lead to booking |
| Sales | `POST /api/bookings/:id/milestones` | Builder / Admin | Record collection/registration milestone |
| Finance | `POST /api/bookings/:id/calculate-commission` | Finance / Admin | Compute commission using locked `mandate_version_id` |
| Finance | `GET /api/finance/summary` | Finance / Partner / Builder / Admin | Entitlement, statements, receipts, payables, payouts, adjustments |
| Finance | `POST /api/finance/statements` | Builder / Admin | Submit builder commission statement |
| Finance | `POST /api/finance/receipts` | Finance / Admin | Record platform receipt (unique bank reference) |
| Finance | `POST /api/finance/payables` | Finance / Admin | Create partner payable with TDS withholding |
| Finance | `POST /api/finance/payout-batches` | Finance / Admin | Create & approve payout batch |
| Finance | `POST /api/finance/payout-transactions` | Finance / Admin | Execute individual/partial payout (unique payment reference) |
| Finance | `POST /api/finance/adjustments` | Finance / Admin | Append-only cancellation, deduction, or reversal |
| Admin | `GET /api/admin/overview` | Admin / Ops | Verification queues, support tickets, notifications, audit logs |
| Admin | `POST /api/admin/verify` | Admin | Approve/reject Partner KYC, Builder, or Agency |
| Admin | `POST /api/support-tickets` | Auth | Open support or dispute ticket |
| Schema | `GET /api/erd` | Public | Complete 31-entity ERD metadata, indexes & Mermaid diagram |

---

## Project Structure

```text
/
├── server.ts                      # Express entry point + Vite dev middleware / static prod serving
├── server/
│   ├── config/env.ts              # Environment configuration & secure secret defaults
│   ├── models/schemas.ts          # All 31 Mongoose schemas, unique constraints & compound indexes
│   ├── db/
│   │   ├── erdMetadata.ts         # Complete entity catalogue, relationships & Mermaid source
│   │   ├── seedData.ts            # Realistic Indian real estate domain seed generator
│   │   ├── seedCli.ts             # Standalone CLI script (`npm run seed`)
│   │   └── store.ts               # Dual-mode MongoDB + atomic JSON fallback repository
│   ├── utils/
│   │   ├── money.ts               # Exact BigInt-scaled decimal arithmetic & commission engine
│   │   └── security.ts            # scrypt hashing, HMAC Bearer tokens, Zod & NoSQL sanitization
│   └── routes/api.ts              # Complete REST API covering all 9 service boundaries
├── src/
│   ├── App.tsx                    # Workspace shell, sidebar nav, auth state (in-memory token)
│   ├── types.ts                   # Shared TypeScript interfaces matching all 31 entities
│   ├── lib/api.ts                 # Typed fetch helper with in-memory Bearer token
│   ├── components/
│   │   ├── OverviewView.tsx       # Executive overview, KPIs, funnel SVG & project cards
│   │   ├── ProjectsView.tsx       # Projects catalog, inventory snapshots & immutable mandates
│   │   ├── LeadsView.tsx          # Lead registration, consent capture, duplicates & site visits
│   │   ├── BookingsView.tsx       # Bookings, milestones & locked-mandate commission calculator
│   │   ├── FinanceView.tsx        # Statements, receipts, payables, payout batches & adjustments
│   │   ├── AdminView.tsx          # KYC/verification queues, support tickets & audit diff viewer
│   │   ├── ErdExplorerView.tsx    # Interactive 31-entity ERD diagram & Postgres/Mongo mapping
│   │   └── AuthPanel.tsx          # Sign In, Register, and first-run Admin Claim flow
│   └── index.css                  # Tailwind v4 tokens & typographic rules
├── README.md
└── CLAUDE.md
```

---

## Implementation & Compliance Note

This repository implements the DealKarta™ logical BRD v1.0 model. Before live commercial launch, legal/compliance, finance, and tax advisors should approve RERA disclosure fields, DPDP consent notice retention, TDS/GST rules, trigger definitions, and bank payment gateway integrations.
