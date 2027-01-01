# DealKarta™ (MERN Stack)

Real estate freelancer & channel partner distribution platform covering **Partner Portal**, **Builder Portal**, **Finance & Commission Desk**, **Admin & Governance Console**, and an **Interactive 31-Entity ERD Explorer**.

Built from the DealKarta™ BRD v1.0 (18 December 2026) using **MongoDB (Mongoose)**, **Express**, **React 19**, and **Node.js / TypeScript**.

---

## Architecture Overview

DealKarta enforces every core BRD invariant across one shared backend and database model:

- **Multi-Mode Persistence (`server/db/store.ts` & `src/db/`)** — Uses **PostgreSQL + Drizzle ORM** (`dk_records` JSONB store + `users` table for Firebase Google Sign-In) when `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME` are set. Falls back to **MongoDB / Mongoose** when `MONGODB_URI` is provided, or to an atomic local JSON store (`server/data/dealkarta_db.json`) when running locally without a database server.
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

## Local Setup (Step-by-Step)

### Prerequisites
- **Node.js 22 LTS** (or Node 24+)
- **npm** (comes with Node.js) — or **Bun** (matches the included `bun.lock`)
- **Git**

### 1. Clone the Repository & Install Dependencies
```bash
git clone <YOUR_GITHUB_REPO_URL>
cd <REPO_FOLDER_NAME>
npm install --legacy-peer-deps
```

> **Why `--legacy-peer-deps`?**
> `vite@8` declares an optional peer dependency on `esbuild@^0.27 || ^0.28`, while `drizzle-kit` uses `esbuild@^0.25`. Plain `npm install` stops with `ERESOLVE unable to resolve dependency tree`, whereas `npm install --legacy-peer-deps` installs cleanly.
>
> **Alternative (matches `bun.lock`):**
> ```bash
> bun install
> ```
>
> **Safe warning to ignore:** On Node.js 22, npm may print `EBADENGINE` warnings for `@firebase/util` / `@firebase/storage-compat` (`>=24.12.0`). The app runs normally on Node 22; upgrading to Node 24+ removes those warnings.

If a previous `npm install` failed halfway, clean and retry:
```bash
# macOS / Linux
rm -rf node_modules package-lock.json
npm install --legacy-peer-deps

# Windows (PowerShell)
Remove-Item -Recurse -Force node_modules, package-lock.json -ErrorAction SilentlyContinue
npm install --legacy-peer-deps
```

### 2. Create Your `.env` File
Copy the template file:
```bash
# macOS / Linux
cp .env.example .env

# Windows (PowerShell)
Copy-Item .env.example .env
```

Now pick **one** database mode inside `.env`:

#### Option A: Quick Local Mode (No Database Server Needed)
Leave `SQL_*` and `MONGODB_URI` blank. The app runs immediately using `server/data/dealkarta_db.json`.
```env
SESSION_SECRET=replace-with-a-long-random-secret
ADMIN_BOOTSTRAP_PASSCODE=
```

#### Option B: Local / Hosted PostgreSQL (Recommended — Drizzle ORM)
Set the structured PostgreSQL variables:
```env
SQL_HOST=127.0.0.1
SQL_DB_NAME=dealkarta
SQL_USER=your_pg_user
SQL_PASSWORD=your_pg_password
SQL_ADMIN_USER=your_pg_admin_user
SQL_ADMIN_PASSWORD=your_pg_admin_password
SESSION_SECRET=replace-with-a-long-random-secret
```
Then push the Drizzle schema to create the `users` and `dk_records` tables:
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

#### Option C: MongoDB / MongoDB Atlas
```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/dealkarta?retryWrites=true&w=majority
SESSION_SECRET=replace-with-a-long-random-secret
```
*(Optional)* Seed sample domain data into MongoDB:
```bash
npm run seed
```

#### Optional: Email (SMTP) for Real OTP, Password Reset & Consent Emails
```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your_smtp_user
SMTP_PASS=your_smtp_password
SMTP_FROM="DealKarta <info@dealkarta.com>"
```
When omitted, OTPs and consent requests still work in preview mode without sending emails.

#### Optional: Azure Blob Storage (Persistent File Uploads)
```env
AZURE_STORAGE_CONNECTION_STRING=
AZURE_STORAGE_CONTAINER_NAME=dealkarta-uploads
```
Keep the container **Private** (no anonymous access). When omitted, uploads fall back to local disk (`server/uploads/`).

### 3. Run the Development Server
```bash
npm run dev
```
Open **`http://localhost:3000`** in your browser.

### 4. Type Check, Build & Run Production Locally
```bash
# Run TypeScript type check
npm run lint

# Build frontend + bundle Express server
npm run build

# Start production server on http://localhost:3000
npm start
```

### 5. Useful Notes & Troubleshooting
- **`npm install` fails with `ERESOLVE`:** Run `npm install --legacy-peer-deps` (or `bun install`).
- **Google Sign-In (Firebase Auth):** Uses `firebase-applet-config.json` in the project root. Add `localhost` to **Firebase Console → Authentication → Settings → Authorized domains** if it is not already listed.
- **Port 3000 Already in Use (`EADDRINUSE`):** Stop any previous server process or set `PORT=3001` in `.env`.
- **Database Reset / Re-seed:** `npm run seed` seeds fresh sample records (RERA-verified projects, builder agreements, mandates, partners, leads, bookings, commission records, payouts, and audit logs).
- **Never commit `.env` or real secrets** to GitHub.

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
