export interface ErdEntityMeta {
  name: string;
  domain: string;
  key_fields: string;
  purpose: string;
  append_only?: boolean;
  immutable?: boolean;
  mongo_notes: string;
  constraints: string[];
  x: number;
  y: number;
}

export interface ErdRelationshipMeta {
  parent: string;
  child: string;
  cardinality: string;
  meaning: string;
}

export const SERVICE_BOUNDARIES = [
  'Identity & Access',
  'Partner & Agency',
  'Builder & Project',
  'Commercials',
  'Lead',
  'Sales',
  'Commission & Finance',
  'Notification',
  'Admin & Audit',
] as const;

export const ERD_ENTITIES: ErdEntityMeta[] = [
  { name: 'users', domain: 'Identity & Access', key_fields: 'user_id PK; email; mobile; password_hash/auth_subject; status; created_at', purpose: 'Human login identity; never store plaintext passwords.', mongo_notes: 'Unique index on email and sparse unique index on mobile; scrypt hashes stored.', constraints: ['UNIQUE(email)', 'UNIQUE(mobile) SPARSE'], x: 40, y: 60 },
  { name: 'roles', domain: 'Identity & Access', key_fields: 'role_id PK; role_code; role_name', purpose: 'Platform, partner, agency, builder, finance and operations roles.', mongo_notes: 'Reference collection indexed on role_code.', constraints: ['UNIQUE(role_code)'], x: 40, y: 170 },
  { name: 'user_roles', domain: 'Identity & Access', key_fields: 'user_role_id PK; user_id FK; role_id FK; scope_type; scope_id', purpose: 'Role assignments scoped to organisation/resource.', mongo_notes: 'Compound unique index prevents duplicate scoped assignments.', constraints: ['UNIQUE(user_id, role_code, scope_type, scope_id)'], x: 40, y: 280 },

  { name: 'partner_profiles', domain: 'Partner & Agency', key_fields: 'partner_id PK; user_id FK UNIQUE; partner_type; display_name; KYC_status; PAN/GST/RERA refs', purpose: 'Freelancer, consultant or dealer profile.', mongo_notes: '1:0..1 with users enforced by unique user_id.', constraints: ['UNIQUE(user_id)'], x: 260, y: 60 },
  { name: 'agencies', domain: 'Partner & Agency', key_fields: 'agency_id PK; legal_name; trade_name; owner_user_id FK; verification_status', purpose: 'Dealer/agency organisation.', mongo_notes: 'Scoped by owner_user_id and verified via Admin queue.', constraints: ['PK(agency_id)'], x: 260, y: 170 },
  { name: 'agency_members', domain: 'Partner & Agency', key_fields: 'member_id PK; agency_id FK; user_id FK; agency_role; status', purpose: 'Agency owner and associate membership.', mongo_notes: 'Compound unique membership constraint.', constraints: ['UNIQUE(agency_id, user_id)'], x: 260, y: 280 },

  { name: 'builders', domain: 'Builder & Project', key_fields: 'builder_id PK; legal_name; registration_ref; authorised_contact; verification_status', purpose: 'Builder/developer organisation.', mongo_notes: 'Unique registration_ref for legal developer identity.', constraints: ['UNIQUE(registration_ref)'], x: 480, y: 60 },
  { name: 'builder_members', domain: 'Builder & Project', key_fields: 'builder_member_id PK; builder_id FK; user_id FK; role; status', purpose: 'Builder portal access.', mongo_notes: 'Compound unique index enforces single role per builder org.', constraints: ['UNIQUE(builder_id, user_id)'], x: 480, y: 170 },
  { name: 'projects', domain: 'Builder & Project', key_fields: 'project_id PK; builder_id FK; project_name; category; city; address; RERA_ref; status', purpose: 'Project master record.', mongo_notes: 'Indexed on (city, category, status) and (builder_id, status).', constraints: ['INDEX(city, category, status)', 'INDEX(builder_id, status)'], x: 480, y: 280 },
  { name: 'project_documents', domain: 'Builder & Project', key_fields: 'document_id PK; project_id FK; document_type; storage_key; verified_by FK; valid_until', purpose: 'Approvals, RERA and marketing permission evidence.', mongo_notes: 'Expiring links recommended in object storage.', constraints: ['INDEX(project_id)'], x: 480, y: 390 },
  { name: 'project_media', domain: 'Builder & Project', key_fields: 'media_id PK; project_id FK; media_type; storage_key; approval_status; valid_until', purpose: 'Approved photos, brochures and videos.', mongo_notes: 'URL schemes validated before persistence.', constraints: ['INDEX(project_id)'], x: 480, y: 500 },
  { name: 'inventory_snapshots', domain: 'Builder & Project', key_fields: 'inventory_id PK; project_id FK; unit_type; available_units/area; price_from/to; as_of_at', purpose: 'Time-stamped availability and price; retain history.', append_only: true, mongo_notes: 'Sorted descending by as_of_at; flags stale entries >7 days.', constraints: ['INDEX(project_id, as_of_at DESC)'], x: 480, y: 610 },

  { name: 'builder_agreements', domain: 'Commercials', key_fields: 'agreement_id PK; builder_id FK; agreement_type; signed_at; starts_at/ends_at; document_key; status', purpose: 'Master distribution or service agreement.', mongo_notes: 'Parent contract governing project mandates.', constraints: ['UNIQUE(reference_code)'], x: 700, y: 60 },
  { name: 'commission_mandates', domain: 'Commercials', key_fields: 'mandate_id PK; project_id FK; agreement_id FK; route; status', purpose: 'Project-specific commercial mandate.', mongo_notes: 'Supports DIRECT_BUILDER or PLATFORM_MEDIATED routes.', constraints: ['INDEX(project_id)'], x: 700, y: 170 },
  { name: 'mandate_versions', domain: 'Commercials', key_fields: 'mandate_version_id PK; mandate_id FK; version_no; rate_type/value; partner_share_pct; platform_fee_pct; trigger_code; protection_days; effective dates', purpose: 'Immutable commercial terms; leads point to exact version.', immutable: true, mongo_notes: 'Decimal128 rates; activated versions are never updated.', constraints: ['UNIQUE(mandate_id, version_no)'], x: 700, y: 280 },

  { name: 'customers', domain: 'Lead', key_fields: 'customer_id PK; full_name; mobile_normalized; email_normalized; created_at', purpose: 'Customer identity; protect PII and avoid global unique phone constraint.', mongo_notes: 'Non-unique index on mobile_normalized; scoped duplicate detection.', constraints: ['INDEX(mobile_normalized) NON-UNIQUE'], x: 920, y: 60 },
  { name: 'customer_consents', domain: 'Lead', key_fields: 'consent_id PK; customer_id FK; lead_id FK nullable; purpose; notice_version; status; captured_at; source', purpose: 'Versioned notice/consent evidence and withdrawal history.', append_only: true, mongo_notes: 'Retains notice version and withdrawal timestamps.', constraints: ['INDEX(customer_id)', 'INDEX(lead_id)'], x: 920, y: 170 },
  { name: 'leads', domain: 'Lead', key_fields: 'lead_id PK; customer_id FK; project_id FK; partner_id FK; agency_id FK nullable; mandate_version_id FK; route; submitted_at; protection_expires_at; status', purpose: 'Lead ownership and commercial snapshot.', mongo_notes: 'Locks mandate_version_id + rates at registration time.', constraints: ['UNIQUE(lead_ref)', 'INDEX(partner_id, submitted_at DESC)', 'INDEX(project_id, submitted_at DESC)', 'INDEX(customer_id, project_id)'], x: 920, y: 280 },
  { name: 'lead_events', domain: 'Lead', key_fields: 'event_id PK; lead_id FK; actor_user_id FK; event_type; from/to_status; note; created_at', purpose: 'Append-only lead status/activity history.', append_only: true, mongo_notes: 'Immutable audit trail for every lead action.', constraints: ['INDEX(lead_id, created_at)'], x: 920, y: 390 },
  { name: 'duplicate_cases', domain: 'Lead', key_fields: 'duplicate_case_id PK; lead_id FK; matched_lead_id FK; reason_code; resolution; resolved_by FK', purpose: 'Duplicate review; preserve evidence.', mongo_notes: 'Created when customer matches project within protection window.', constraints: ['INDEX(lead_id)'], x: 920, y: 500 },

  { name: 'site_visits', domain: 'Sales', key_fields: 'visit_id PK; lead_id FK; scheduled_at; status; builder_contact_user_id FK; outcome', purpose: 'Visit schedule and outcome.', mongo_notes: 'Tracks scheduled, completed, and no-show site visits.', constraints: ['INDEX(lead_id)'], x: 1140, y: 60 },
  { name: 'bookings', domain: 'Sales', key_fields: 'booking_id PK; lead_id FK; project_id FK; unit_ref; booking_ref; booked_at; sale_value; currency; status', purpose: 'Booking/transaction record.', mongo_notes: 'Decimal128 sale_value + currency; does not prove cash receipt.', constraints: ['UNIQUE(booking_ref)', 'INDEX(lead_id, status)'], x: 1140, y: 170 },
  { name: 'booking_milestones', domain: 'Sales', key_fields: 'milestone_id PK; booking_id FK; milestone_type; amount; due_at; received_at; evidence_key', purpose: 'Collection/registration events used by trigger.', mongo_notes: 'Tracks token, allotment, agreement, and registration events.', constraints: ['INDEX(booking_id)'], x: 1140, y: 280 },

  { name: 'commission_records', domain: 'Commission & Finance', key_fields: 'commission_id PK; booking_id FK; mandate_version_id FK; gross_commission; partner_amount; platform_amount; currency; status', purpose: 'Commission entitlement and calculation snapshot.', immutable: true, mongo_notes: 'Calculated solely from locked mandate_version_id using BigInt decimals.', constraints: ['INDEX(status, created_at)'], x: 1360, y: 60 },
  { name: 'builder_commission_statements', domain: 'Commission & Finance', key_fields: 'statement_id PK; builder_id FK; commission_id FK; statement_ref; confirmed_amount; submitted_at; status', purpose: 'Builder confirmation of commission payable.', mongo_notes: 'Reconciles developer acknowledgement against entitlement.', constraints: ['UNIQUE(statement_ref)'], x: 1360, y: 170 },
  { name: 'builder_receipts', domain: 'Commission & Finance', key_fields: 'receipt_id PK; builder_id FK; commission_id FK; amount_received; received_at; bank_reference; evidence_key; verification_status', purpose: 'Platform-received funds where platform route applies.', mongo_notes: 'Unique bank_reference prevents duplicate cash posting.', constraints: ['UNIQUE(bank_reference)'], x: 1360, y: 280 },
  { name: 'partner_payables', domain: 'Commission & Finance', key_fields: 'payable_id PK; commission_id FK; partner_id FK; amount_due; tax_withheld; net_amount; status', purpose: 'Approved amount owed to partner.', mongo_notes: 'Explicit TDS withholding and net payable snapshot.', constraints: ['INDEX(partner_id, status)'], x: 1360, y: 390 },
  { name: 'payout_batches', domain: 'Commission & Finance', key_fields: 'batch_id PK; created_by FK; status; created_at; approved_at', purpose: 'Batch approval and execution.', mongo_notes: 'Separates batch approval from individual bank transfers.', constraints: ['UNIQUE(batch_ref)'], x: 1360, y: 500 },
  { name: 'payout_transactions', domain: 'Commission & Finance', key_fields: 'payout_id PK; batch_id FK; payable_id FK; amount; payment_reference; paid_at; status', purpose: 'Individual payment, partial payment or retry.', mongo_notes: 'Unique payment_reference enforces idempotent transfers.', constraints: ['UNIQUE(payment_reference)', 'INDEX(status, paid_at)'], x: 1360, y: 610 },
  { name: 'commission_adjustments', domain: 'Commission & Finance', key_fields: 'adjustment_id PK; commission_id FK; type; amount; reason; approved_by FK; created_at', purpose: 'Cancellation, refund, deduction, correction or reversal.', append_only: true, mongo_notes: 'Append-only ledger adjustments preserve original entitlement.', constraints: ['INDEX(commission_id)'], x: 1360, y: 720 },

  { name: 'support_tickets', domain: 'Admin & Audit', key_fields: 'ticket_id PK; raised_by FK; lead_id/commission_id FK nullable; category; status; assigned_to FK', purpose: 'Support and dispute workflow.', mongo_notes: 'Links disputes cleanly to leads or commissions.', constraints: ['PK(ticket_id)'], x: 260, y: 500 },
  { name: 'notifications', domain: 'Notification', key_fields: 'notification_id PK; user_id FK; channel; template_code; status; sent_at', purpose: 'Notification delivery log.', mongo_notes: 'Tracks email, SMS, WhatsApp, and push delivery logs.', constraints: ['INDEX(user_id)'], x: 40, y: 500 },
  { name: 'audit_logs', domain: 'Admin & Audit', key_fields: 'audit_id PK; actor_user_id FK; entity_type; entity_id; action; before_json; after_json; created_at', purpose: 'Immutable audit events.', append_only: true, mongo_notes: 'Stores before_json and after_json diffs for compliance.', constraints: ['INDEX(entity_type, entity_id)'], x: 700, y: 500 },
];

export const ERD_RELATIONSHIPS: ErdRelationshipMeta[] = [
  { parent: 'users', child: 'partner_profiles', cardinality: '1 : 0..1', meaning: 'A login may have one partner profile.' },
  { parent: 'users', child: 'agency_members', cardinality: '1 : 0..N', meaning: 'A user may belong to multiple agencies if allowed.' },
  { parent: 'agencies', child: 'agency_members', cardinality: '1 : 0..N', meaning: 'Agency has multiple associates.' },
  { parent: 'builders', child: 'builder_members', cardinality: '1 : 0..N', meaning: 'Builder has multiple portal users.' },
  { parent: 'builders', child: 'projects', cardinality: '1 : 0..N', meaning: 'Builder publishes multiple projects.' },
  { parent: 'projects', child: 'inventory_snapshots', cardinality: '1 : 0..N', meaning: 'Price and availability are time-stamped.' },
  { parent: 'projects', child: 'commission_mandates', cardinality: '1 : 0..N', meaning: 'Multiple routes/mandates may exist over time.' },
  { parent: 'commission_mandates', child: 'mandate_versions', cardinality: '1 : 1..N', meaning: 'Every commercial change creates a new version.' },
  { parent: 'customers', child: 'leads', cardinality: '1 : 0..N', meaning: 'Customer may enquire about multiple projects.' },
  { parent: 'partner_profiles', child: 'leads', cardinality: '1 : 0..N', meaning: 'Partner registers multiple leads.' },
  { parent: 'projects', child: 'leads', cardinality: '1 : 0..N', meaning: 'Project receives multiple partner leads.' },
  { parent: 'mandate_versions', child: 'leads', cardinality: '1 : 0..N', meaning: 'Each lead stores applicable version.' },
  { parent: 'leads', child: 'lead_events', cardinality: '1 : 0..N', meaning: 'Every status/action creates event.' },
  { parent: 'leads', child: 'site_visits', cardinality: '1 : 0..N', meaning: 'Lead may have multiple visits.' },
  { parent: 'leads', child: 'bookings', cardinality: '1 : 0..N', meaning: 'Multiple only if policy permits multiple units.' },
  { parent: 'bookings', child: 'commission_records', cardinality: '1 : 0..N', meaning: 'Supports separate commission components.' },
  { parent: 'commission_records', child: 'builder_receipts', cardinality: '1 : 0..N', meaning: 'Entitlement, cash receipt and liability are distinct.' },
  { parent: 'commission_records', child: 'partner_payables', cardinality: '1 : 0..N', meaning: 'Creates approved partner payout liabilities.' },
  { parent: 'partner_payables', child: 'payout_transactions', cardinality: '1 : 0..N', meaning: 'Supports partial payments and retries.' },
  { parent: 'customers', child: 'customer_consents', cardinality: '1 : 0..N', meaning: 'Tracks versioned notice/consent grants.' },
  { parent: 'leads', child: 'customer_consents', cardinality: '1 : 0..N', meaning: 'Captures consent evidence per lead.' },
];

export const MERMAID_ERD = `erDiagram
  USERS ||--o| PARTNER_PROFILES : has
  USERS ||--o{ AGENCY_MEMBERS : joins
  AGENCIES ||--o{ AGENCY_MEMBERS : contains
  BUILDERS ||--o{ BUILDER_MEMBERS : has
  BUILDERS ||--o{ PROJECTS : publishes
  PROJECTS ||--o{ INVENTORY_SNAPSHOTS : records
  PROJECTS ||--o{ COMMISSION_MANDATES : defines
  COMMISSION_MANDATES ||--|{ MANDATE_VERSIONS : versions
  CUSTOMERS ||--o{ LEADS : submits
  PARTNER_PROFILES ||--o{ LEADS : registers
  PROJECTS ||--o{ LEADS : receives
  MANDATE_VERSIONS ||--o{ LEADS : governs
  LEADS ||--o{ LEAD_EVENTS : tracks
  LEADS ||--o{ SITE_VISITS : schedules
  LEADS ||--o{ BOOKINGS : converts
  BOOKINGS ||--o{ COMMISSION_RECORDS : earns
  COMMISSION_RECORDS ||--o{ BUILDER_RECEIPTS : reconciles
  COMMISSION_RECORDS ||--o{ PARTNER_PAYABLES : creates
  PARTNER_PAYABLES ||--o{ PAYOUT_TRANSACTIONS : pays
  CUSTOMERS ||--o{ CUSTOMER_CONSENTS : grants
  LEADS ||--o{ CUSTOMER_CONSENTS : captures`;
