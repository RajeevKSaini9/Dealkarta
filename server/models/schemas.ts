import mongoose, { Schema, type Model } from 'mongoose';

const baseOpts = { versionKey: false, minimize: false } as const;

function makeModel<T = Record<string, any>>(name: string, schema: Schema): Model<T> {
  return (mongoose.models[name] as Model<T>) || mongoose.model<T>(name, schema);
}

// 1. users
const UserSchema = new Schema(
  {
    _id: { type: String, required: true },
    user_id: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    mobile: { type: String, unique: true, sparse: true, trim: true },
    full_name: { type: String, required: true, trim: true },
    password_hash: { type: String, default: null },
    permissions: { type: [String], default: [] },
    status: { type: String, enum: ['ACTIVE', 'PENDING', 'SUSPENDED'], default: 'ACTIVE' },
    email_verified: { type: Boolean, default: true },
    email_verified_at: { type: Date, default: null },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'users' }
);

// 2. roles
const RoleSchema = new Schema(
  {
    _id: { type: String, required: true },
    role_id: { type: String, required: true, unique: true },
    role_code: { type: String, required: true, unique: true },
    role_name: { type: String, required: true },
  },
  { ...baseOpts, collection: 'roles' }
);

// 3. user_roles
const UserRoleSchema = new Schema(
  {
    _id: { type: String, required: true },
    user_role_id: { type: String, required: true, unique: true },
    user_id: { type: String, required: true, index: true },
    role_id: { type: String, required: true },
    role_code: { type: String, required: true },
    scope_type: { type: String, enum: ['PLATFORM', 'AGENCY', 'BUILDER', 'PARTNER'], default: 'PLATFORM' },
    scope_id: { type: String, default: null },
  },
  { ...baseOpts, collection: 'user_roles' }
);
UserRoleSchema.index({ user_id: 1, role_code: 1, scope_type: 1, scope_id: 1 }, { unique: true });

// 4. partner_profiles
const PartnerProfileSchema = new Schema(
  {
    _id: { type: String, required: true },
    partner_id: { type: String, required: true, unique: true },
    user_id: { type: String, required: true, unique: true },
    partner_type: { type: String, enum: ['FREELANCER', 'CONSULTANT', 'DEALER'], required: true },
    display_name: { type: String, required: true },
    kyc_status: { type: String, enum: ['PENDING', 'VERIFIED', 'REJECTED'], default: 'PENDING' },
    pan_ref: { type: String, default: null },
    gst_ref: { type: String, default: null },
    rera_ref: { type: String, default: null },
    referral_code: { type: String, default: null, index: true },
    referred_by_partner_id: { type: String, default: null },
    kyc_documents: { type: [Schema.Types.Mixed], default: [] },
    seen_project_alert_ids: { type: [String], default: [] },
    seen_offer_ids: { type: [String], default: [] },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'partner_profiles' }
);

// 5. agencies
const AgencySchema = new Schema(
  {
    _id: { type: String, required: true },
    agency_id: { type: String, required: true, unique: true },
    legal_name: { type: String, required: true },
    trade_name: { type: String, required: true },
    owner_user_id: { type: String, required: true },
    city: { type: String, required: true },
    rera_ref: { type: String, default: null },
    verification_status: { type: String, enum: ['PENDING', 'VERIFIED', 'REJECTED'], default: 'PENDING' },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'agencies' }
);

// 6. agency_members
const AgencyMemberSchema = new Schema(
  {
    _id: { type: String, required: true },
    member_id: { type: String, required: true, unique: true },
    agency_id: { type: String, required: true },
    user_id: { type: String, required: true },
    agency_role: { type: String, enum: ['OWNER', 'MANAGER', 'ASSOCIATE'], default: 'ASSOCIATE' },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  },
  { ...baseOpts, collection: 'agency_members' }
);
AgencyMemberSchema.index({ agency_id: 1, user_id: 1 }, { unique: true });

// 7. builders
const BuilderSchema = new Schema(
  {
    _id: { type: String, required: true },
    builder_id: { type: String, required: true, unique: true },
    legal_name: { type: String, required: true },
    brand_name: { type: String, required: true },
    registration_ref: { type: String, required: true, unique: true },
    authorised_contact: { type: String, required: true },
    contact_email: { type: String, required: true },
    city: { type: String, required: true },
    verification_status: { type: String, enum: ['PENDING', 'VERIFIED', 'REJECTED'], default: 'PENDING' },
    verification_checklist: { type: Schema.Types.Mixed, default: null },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'builders' }
);

// 8. builder_members
const BuilderMemberSchema = new Schema(
  {
    _id: { type: String, required: true },
    builder_member_id: { type: String, required: true, unique: true },
    builder_id: { type: String, required: true },
    user_id: { type: String, required: true },
    role: { type: String, enum: ['ADMIN', 'SALES', 'FINANCE'], default: 'SALES' },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  },
  { ...baseOpts, collection: 'builder_members' }
);
BuilderMemberSchema.index({ builder_id: 1, user_id: 1 }, { unique: true });

// 9. projects
const ProjectSchema = new Schema(
  {
    _id: { type: String, required: true },
    project_id: { type: String, required: true, unique: true },
    builder_id: { type: String, required: true },
    project_name: { type: String, required: true },
    category: { type: String, enum: ['RESIDENTIAL', 'COMMERCIAL', 'PLOTS', 'VILLAS'], required: true },
    build_type: { type: String, enum: ['HIGH_RISE', 'LOW_RISE', 'PLOTS', 'COMMERCIAL', 'VILLAS'], default: null },
    city: { type: String, required: true },
    address: { type: String, required: true },
    rera_ref: { type: String, required: true },
    cover_image_url: { type: String, default: '' },
    summary: { type: String, default: '' },
    price_per_sqyd: { type: Schema.Types.Decimal128, default: null },
    mrp_per_sqyd: { type: Schema.Types.Decimal128, default: null },
    freelancer_rate_per_sqyd: { type: Schema.Types.Decimal128, default: null },
    commission_release_pct: { type: Number, default: 25, min: 1, max: 100 },
    status: {
      type: String,
      enum: ['ACTIVE', 'PENDING_APPROVAL', 'REJECTED', 'DRAFT', 'PAUSED', 'ARCHIVED'],
      default: 'ACTIVE',
    },
    submitted_by: { type: String, default: null },
    approved_by: { type: String, default: null },
    approved_at: { type: Date, default: null },
    announce_to_partners: { type: Boolean, default: false },
    announced_at: { type: Date, default: null },
    approval_note: { type: String, default: '' },
    approval_checklist: { type: Schema.Types.Mixed, default: null },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'projects' }
);
ProjectSchema.index({ city: 1, category: 1, status: 1 });
ProjectSchema.index({ builder_id: 1, status: 1 });

// 9b. plot_units (individual plot inventory for PLOTS projects)
const PlotUnitSchema = new Schema(
  {
    _id: { type: String, required: true },
    plot_id: { type: String, required: true, unique: true },
    project_id: { type: String, required: true, index: true },
    plot_no: { type: String, required: true },
    size_sqyd: { type: Number, required: true },
    status: {
      type: String,
      enum: ['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD'],
      default: 'AVAILABLE',
    },
    booked_by_partner_id: { type: String, default: null },
    booking_id: { type: String, default: null },
    created_by: { type: String, default: null },
    created_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'plot_units' }
);
PlotUnitSchema.index({ project_id: 1, plot_no: 1 }, { unique: true });
PlotUnitSchema.index({ project_id: 1, status: 1 });

// 9c. tower_units (individual unit inventory for high-rise / low-rise / residential / commercial projects)
const TowerUnitSchema = new Schema(
  {
    _id: { type: String, required: true },
    unit_id: { type: String, required: true, unique: true },
    project_id: { type: String, required: true, index: true },
    phase: { type: String, required: true, trim: true },
    tower: { type: String, required: true, trim: true },
    unit_no: { type: String, required: true, trim: true },
    selling_price: { type: Schema.Types.Decimal128, required: true },
    area_sqft: { type: String, default: '' },
    status: {
      type: String,
      enum: ['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD'],
      default: 'AVAILABLE',
    },
    booked_by_partner_id: { type: String, default: null },
    booking_id: { type: String, default: null },
    created_by: { type: String, default: null },
    created_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'tower_units' }
);
TowerUnitSchema.index({ project_id: 1, phase: 1, tower: 1, unit_no: 1 }, { unique: true });
TowerUnitSchema.index({ project_id: 1, status: 1 });

// 10. project_documents
const ProjectDocumentSchema = new Schema(
  {
    _id: { type: String, required: true },
    document_id: { type: String, required: true, unique: true },
    project_id: { type: String, required: true, index: true },
    document_type: { type: String, required: true },
    title: { type: String, required: true },
    storage_key: { type: String, required: true },
    verified_by: { type: String, default: null },
    valid_until: { type: String, required: true },
    status: { type: String, enum: ['VERIFIED', 'PENDING', 'EXPIRED'], default: 'PENDING' },
  },
  { ...baseOpts, collection: 'project_documents' }
);

// 11. project_media
const ProjectMediaSchema = new Schema(
  {
    _id: { type: String, required: true },
    media_id: { type: String, required: true, unique: true },
    project_id: { type: String, required: true, index: true },
    media_type: { type: String, enum: ['PHOTO', 'BROCHURE', 'VIDEO', 'FLOOR_PLAN'], required: true },
    title: { type: String, required: true },
    storage_key: { type: String, required: true },
    approval_status: { type: String, enum: ['APPROVED', 'PENDING', 'REJECTED'], default: 'APPROVED' },
    valid_until: { type: String, required: true },
  },
  { ...baseOpts, collection: 'project_media' }
);

// 12. inventory_snapshots
const InventorySnapshotSchema = new Schema(
  {
    _id: { type: String, required: true },
    inventory_id: { type: String, required: true, unique: true },
    project_id: { type: String, required: true },
    unit_type: { type: String, required: true },
    available_units: { type: Number, required: true },
    area_sqft: { type: String, required: true },
    price_from: { type: Schema.Types.Decimal128, required: true },
    price_to: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, default: 'INR' },
    as_of_at: { type: Date, required: true },
  },
  { ...baseOpts, collection: 'inventory_snapshots' }
);
InventorySnapshotSchema.index({ project_id: 1, as_of_at: -1 });

// 13. builder_agreements
const BuilderAgreementSchema = new Schema(
  {
    _id: { type: String, required: true },
    agreement_id: { type: String, required: true, unique: true },
    builder_id: { type: String, required: true, index: true },
    agreement_type: { type: String, enum: ['MASTER_DISTRIBUTION', 'SERVICE_MANDATE'], required: true },
    reference_code: { type: String, required: true, unique: true },
    signed_at: { type: Date, required: true },
    starts_at: { type: Date, required: true },
    ends_at: { type: Date, required: true },
    document_key: { type: String, required: true },
    status: { type: String, enum: ['ACTIVE', 'EXPIRED', 'TERMINATED'], default: 'ACTIVE' },
  },
  { ...baseOpts, collection: 'builder_agreements' }
);

// 14. commission_mandates
const CommissionMandateSchema = new Schema(
  {
    _id: { type: String, required: true },
    mandate_id: { type: String, required: true, unique: true },
    project_id: { type: String, required: true, index: true },
    agreement_id: { type: String, required: true },
    route: { type: String, enum: ['DIRECT_BUILDER', 'PLATFORM_MEDIATED'], required: true },
    status: { type: String, enum: ['ACTIVE', 'PAUSED', 'CLOSED'], default: 'ACTIVE' },
  },
  { ...baseOpts, collection: 'commission_mandates' }
);

// 15. mandate_versions (immutable once activated)
const MandateVersionSchema = new Schema(
  {
    _id: { type: String, required: true },
    mandate_version_id: { type: String, required: true, unique: true },
    mandate_id: { type: String, required: true },
    version_no: { type: Number, required: true },
    rate_type: { type: String, enum: ['PERCENTAGE', 'FIXED', 'PER_SQYD', 'PER_UNIT'], required: true },
    rate_value: { type: Schema.Types.Decimal128, required: true },
    calculation_basis: {
      type: String,
      enum: ['BOOKING_VALUE', 'AMOUNT_COLLECTED', 'REGISTERED_VALUE', 'AREA', 'UNIT'],
      required: true,
    },
    partner_share_pct: { type: Schema.Types.Decimal128, required: true },
    platform_fee_pct: { type: Schema.Types.Decimal128, required: true },
    tds_pct: { type: Schema.Types.Decimal128, default: '5.00' },
    trigger_code: { type: String, enum: ['BOOKING', 'COLLECTION_THRESHOLD', 'REGISTRATION'], required: true },
    protection_days: { type: Number, required: true },
    effective_from: { type: Date, required: true },
    effective_to: { type: Date, default: null },
    status: { type: String, enum: ['ACTIVE', 'SUPERSEDED'], default: 'ACTIVE' },
    approved_by: { type: String, required: true },
    note: { type: String, default: '' },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'mandate_versions' }
);
MandateVersionSchema.index({ mandate_id: 1, version_no: 1 }, { unique: true });

// 16. customers (DO NOT make mobile_normalized globally unique!)
const CustomerSchema = new Schema(
  {
    _id: { type: String, required: true },
    customer_id: { type: String, required: true, unique: true },
    full_name: { type: String, required: true },
    mobile_normalized: { type: String, required: true, index: true },
    email_normalized: { type: String, default: null, index: true },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'customers' }
);

// 17. customer_consents
const CustomerConsentSchema = new Schema(
  {
    _id: { type: String, required: true },
    consent_id: { type: String, required: true, unique: true },
    customer_id: { type: String, required: true, index: true },
    lead_id: { type: String, default: null, index: true },
    purpose: { type: String, required: true },
    notice_version: { type: String, required: true },
    status: { type: String, enum: ['GRANTED', 'WITHDRAWN'], default: 'GRANTED' },
    captured_at: { type: Date, default: Date.now },
    source: { type: String, required: true },
  },
  { ...baseOpts, collection: 'customer_consents' }
);

// 18. leads (stores locked mandate snapshot!)
const LeadSchema = new Schema(
  {
    _id: { type: String, required: true },
    lead_id: { type: String, required: true, unique: true },
    lead_ref: { type: String, required: true, unique: true },
    customer_id: { type: String, required: true },
    project_id: { type: String, required: true },
    partner_id: { type: String, required: true },
    agency_id: { type: String, default: null },
    mandate_version_id: { type: String, required: true },
    route: { type: String, enum: ['DIRECT_BUILDER', 'PLATFORM_MEDIATED'], required: true },
    snapshot_rate_type: { type: String, required: true },
    snapshot_rate_value: { type: Schema.Types.Decimal128, required: true },
    snapshot_basis: { type: String, required: true },
    snapshot_partner_share_pct: { type: Schema.Types.Decimal128, required: true },
    snapshot_platform_fee_pct: { type: Schema.Types.Decimal128, required: true },
    snapshot_trigger_code: { type: String, required: true },
    submitted_at: { type: Date, default: Date.now },
    protection_expires_at: { type: Date, required: true },
    status: {
      type: String,
      enum: ['SUBMITTED', 'DUPLICATE_REVIEW', 'ACCEPTED', 'VISIT_SCHEDULED', 'VISITED', 'BOOKED', 'REJECTED', 'EXPIRED'],
      default: 'SUBMITTED',
    },
    budget_estimate: { type: String, default: '' },
    unit_interest: { type: String, default: '' },
  },
  { ...baseOpts, collection: 'leads' }
);
LeadSchema.index({ partner_id: 1, submitted_at: -1 });
LeadSchema.index({ project_id: 1, submitted_at: -1 });
LeadSchema.index({ customer_id: 1, project_id: 1 });
LeadSchema.index({ status: 1, submitted_at: -1 });

// 19. lead_events (append-only)
const LeadEventSchema = new Schema(
  {
    _id: { type: String, required: true },
    event_id: { type: String, required: true, unique: true },
    lead_id: { type: String, required: true },
    actor_user_id: { type: String, required: true },
    event_type: { type: String, required: true },
    from_status: { type: String, default: null },
    to_status: { type: String, default: null },
    note: { type: String, default: '' },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'lead_events' }
);
LeadEventSchema.index({ lead_id: 1, created_at: 1 });

// 20. duplicate_cases
const DuplicateCaseSchema = new Schema(
  {
    _id: { type: String, required: true },
    duplicate_case_id: { type: String, required: true, unique: true },
    lead_id: { type: String, required: true, index: true },
    matched_lead_id: { type: String, required: true },
    reason_code: { type: String, enum: ['SAME_MOBILE_PROJECT_WINDOW', 'SAME_EMAIL_PROJECT_WINDOW'], required: true },
    resolution: { type: String, enum: ['OPEN', 'ACCEPTED_ORIGINAL', 'OVERRIDDEN_NEW', 'MERGED'], default: 'OPEN' },
    resolution_note: { type: String, default: '' },
    resolved_by: { type: String, default: null },
    created_at: { type: Date, default: Date.now },
    resolved_at: { type: Date, default: null },
  },
  { ...baseOpts, collection: 'duplicate_cases' }
);

// 21. site_visits
const SiteVisitSchema = new Schema(
  {
    _id: { type: String, required: true },
    visit_id: { type: String, required: true, unique: true },
    lead_id: { type: String, required: true, index: true },
    scheduled_at: { type: Date, required: true },
    status: { type: String, enum: ['SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED'], default: 'SCHEDULED' },
    builder_contact_user_id: { type: String, default: null },
    outcome: { type: String, default: '' },
  },
  { ...baseOpts, collection: 'site_visits' }
);

// 22. bookings
const BookingSchema = new Schema(
  {
    _id: { type: String, required: true },
    booking_id: { type: String, required: true, unique: true },
    lead_id: { type: String, required: true },
    project_id: { type: String, required: true },
    unit_ref: { type: String, required: true },
    booking_ref: { type: String, required: true, unique: true },
    area_sqyd: { type: Schema.Types.Decimal128, default: '0' },
    booked_at: { type: Date, required: true },
    sale_value: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['CONFIRMED', 'REGISTERED', 'SOLD', 'CANCELLED'], default: 'CONFIRMED' },
    inventory_kind: { type: String, enum: ['PLOT', 'UNIT', null], default: null },
    inventory_id: { type: String, default: null },
    booked_by_partner_id: { type: String, default: null },
    payment_status: { type: String, enum: ['PENDING', 'PAID'], default: 'PENDING' },
    paid_at: { type: Date, default: null },
    commission_release_pct: { type: Number, default: 25 },
    client_paid_amount: { type: Schema.Types.Decimal128, default: '0.00' },
    commission_release_eligible: { type: Boolean, default: false },
    commission_release_reached_at: { type: Date, default: null },
    commission_release_popup_seen_at: { type: Date, default: null },
    payment_history: { type: [Schema.Types.Mixed], default: [] },
  },
  { ...baseOpts, collection: 'bookings' }
);
BookingSchema.index({ lead_id: 1, status: 1 });

// 22b. booking_consent_requests (customer must confirm consent via email before booking is created)
const BookingConsentRequestSchema = new Schema(
  {
    _id: { type: String, required: true },
    consent_request_id: { type: String, required: true, unique: true },
    token_hash: { type: String, required: true, unique: true, index: true },
    partner_id: { type: String, required: true, index: true },
    partner_user_id: { type: String, required: true },
    project_id: { type: String, required: true, index: true },
    project_name: { type: String, required: true },
    project_city: { type: String, default: '' },
    inventory_kind: { type: String, enum: ['PLOT', 'UNIT'], required: true },
    inventory_id: { type: String, required: true, index: true },
    unit_ref: { type: String, required: true },
    size_label: { type: String, required: true },
    area_sqyd: { type: String, default: '0.00' },
    customer_name: { type: String, required: true },
    customer_mobile: { type: String, required: true },
    customer_email: { type: String, required: true },
    status: { type: String, enum: ['PENDING', 'CONFIRMED', 'DECLINED', 'EXPIRED'], default: 'PENDING' },
    email_delivery_mode: { type: String, enum: ['smtp', 'preview'], default: 'preview' },
    booking_id: { type: String, default: null },
    booking_ref: { type: String, default: null },
    created_at: { type: Date, default: Date.now },
    expires_at: { type: Date, required: true },
    confirmed_at: { type: Date, default: null },
    declined_at: { type: Date, default: null },
    last_sent_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'booking_consent_requests' }
);

// 23. booking_milestones
const BookingMilestoneSchema = new Schema(
  {
    _id: { type: String, required: true },
    milestone_id: { type: String, required: true, unique: true },
    booking_id: { type: String, required: true, index: true },
    milestone_type: { type: String, enum: ['BOOKING_TOKEN', 'ALLOTMENT_10PCT', 'AGREEMENT_20PCT', 'REGISTRATION'], required: true },
    amount: { type: Schema.Types.Decimal128, required: true },
    due_at: { type: Date, required: true },
    received_at: { type: Date, default: null },
    evidence_key: { type: String, default: '' },
  },
  { ...baseOpts, collection: 'booking_milestones' }
);

// 24. commission_records (entitlement snapshot)
const CommissionRecordSchema = new Schema(
  {
    _id: { type: String, required: true },
    commission_id: { type: String, required: true, unique: true },
    booking_id: { type: String, required: true, index: true },
    mandate_version_id: { type: String, required: true },
    eligible_base: { type: Schema.Types.Decimal128, required: true },
    gross_commission: { type: Schema.Types.Decimal128, required: true },
    partner_amount: { type: Schema.Types.Decimal128, required: true },
    platform_amount: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, default: 'INR' },
    rounding_rule: { type: String, default: 'HALF_UP_2DP_BIGINT' },
    applied_tier_code: { type: String, default: null },
    applied_partner_share_pct: { type: Schema.Types.Decimal128, default: null },
    status: { type: String, enum: ['CALCULATED', 'CONFIRMED', 'RECEIPT_PARTIAL', 'RECEIPT_VERIFIED', 'ADJUSTED', 'CLOSED'], default: 'CALCULATED' },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'commission_records' }
);
CommissionRecordSchema.index({ status: 1, created_at: -1 });

// 25. builder_commission_statements
const BuilderStatementSchema = new Schema(
  {
    _id: { type: String, required: true },
    statement_id: { type: String, required: true, unique: true },
    builder_id: { type: String, required: true, index: true },
    commission_id: { type: String, required: true, index: true },
    statement_ref: { type: String, required: true, unique: true },
    confirmed_amount: { type: Schema.Types.Decimal128, required: true },
    submitted_at: { type: Date, default: Date.now },
    status: { type: String, enum: ['SUBMITTED', 'MATCHED', 'DISPUTED'], default: 'SUBMITTED' },
  },
  { ...baseOpts, collection: 'builder_commission_statements' }
);

// 26. builder_receipts (cash receipt != booking)
const BuilderReceiptSchema = new Schema(
  {
    _id: { type: String, required: true },
    receipt_id: { type: String, required: true, unique: true },
    builder_id: { type: String, required: true },
    commission_id: { type: String, required: true, index: true },
    amount_received: { type: Schema.Types.Decimal128, required: true },
    received_at: { type: Date, required: true },
    bank_reference: { type: String, required: true, unique: true },
    evidence_key: { type: String, default: '' },
    verification_status: { type: String, enum: ['PENDING', 'VERIFIED', 'FLAGGED'], default: 'VERIFIED' },
  },
  { ...baseOpts, collection: 'builder_receipts' }
);

// 27. partner_payables
const PartnerPayableSchema = new Schema(
  {
    _id: { type: String, required: true },
    payable_id: { type: String, required: true, unique: true },
    commission_id: { type: String, required: true, index: true },
    partner_id: { type: String, required: true },
    amount_due: { type: Schema.Types.Decimal128, required: true },
    tax_withheld: { type: Schema.Types.Decimal128, required: true },
    net_amount: { type: Schema.Types.Decimal128, required: true },
    status: { type: String, enum: ['APPROVED', 'PARTIALLY_PAID', 'PAID', 'ON_HOLD'], default: 'APPROVED' },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'partner_payables' }
);
PartnerPayableSchema.index({ partner_id: 1, status: 1 });

// 28. payout_batches
const PayoutBatchSchema = new Schema(
  {
    _id: { type: String, required: true },
    batch_id: { type: String, required: true, unique: true },
    batch_ref: { type: String, required: true, unique: true },
    created_by: { type: String, required: true },
    status: { type: String, enum: ['DRAFT', 'APPROVED', 'EXECUTED'], default: 'DRAFT' },
    created_at: { type: Date, default: Date.now },
    approved_at: { type: Date, default: null },
  },
  { ...baseOpts, collection: 'payout_batches' }
);

// 29. payout_transactions (supports partial payments and retries)
const PayoutTransactionSchema = new Schema(
  {
    _id: { type: String, required: true },
    payout_id: { type: String, required: true, unique: true },
    batch_id: { type: String, required: true, index: true },
    payable_id: { type: String, required: true, index: true },
    amount: { type: Schema.Types.Decimal128, required: true },
    payment_reference: { type: String, required: true, unique: true },
    paid_at: { type: Date, required: true },
    status: { type: String, enum: ['INITIATED', 'SETTLED', 'FAILED', 'RETRIED'], default: 'SETTLED' },
  },
  { ...baseOpts, collection: 'payout_transactions' }
);
PayoutTransactionSchema.index({ status: 1, paid_at: -1 });

// 30. commission_adjustments (append-only)
const CommissionAdjustmentSchema = new Schema(
  {
    _id: { type: String, required: true },
    adjustment_id: { type: String, required: true, unique: true },
    commission_id: { type: String, required: true, index: true },
    type: { type: String, enum: ['CANCELLATION', 'REFUND', 'DEDUCTION', 'CORRECTION', 'REVERSAL'], required: true },
    amount: { type: Schema.Types.Decimal128, required: true },
    reason: { type: String, required: true },
    approved_by: { type: String, required: true },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'commission_adjustments' }
);

// 31. support_tickets
const SupportTicketSchema = new Schema(
  {
    _id: { type: String, required: true },
    ticket_id: { type: String, required: true, unique: true },
    raised_by: { type: String, required: true },
    lead_id: { type: String, default: null },
    commission_id: { type: String, default: null },
    category: { type: String, enum: ['DUPLICATE_DISPUTE', 'COMMISSION_QUERY', 'PAYOUT_DELAY', 'KYC_VERIFICATION', 'PROJECT_DATA'], required: true },
    subject: { type: String, required: true },
    status: { type: String, enum: ['OPEN', 'IN_REVIEW', 'RESOLVED'], default: 'OPEN' },
    assigned_to: { type: String, default: null },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'support_tickets' }
);

// 32. notifications
const NotificationSchema = new Schema(
  {
    _id: { type: String, required: true },
    notification_id: { type: String, required: true, unique: true },
    user_id: { type: String, required: true, index: true },
    channel: { type: String, enum: ['EMAIL', 'SMS', 'WHATSAPP', 'PUSH'], required: true },
    template_code: { type: String, required: true },
    summary: { type: String, required: true },
    status: { type: String, enum: ['SENT', 'QUEUED', 'FAILED'], default: 'SENT' },
    sent_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'notifications' }
);

// 33. audit_logs (immutable append-only)
const AuditLogSchema = new Schema(
  {
    _id: { type: String, required: true },
    audit_id: { type: String, required: true, unique: true },
    actor_user_id: { type: String, required: true },
    entity_type: { type: String, required: true, index: true },
    entity_id: { type: String, required: true, index: true },
    action: { type: String, required: true },
    before_json: { type: Schema.Types.Mixed, default: null },
    after_json: { type: Schema.Types.Mixed, default: null },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'audit_logs' }
);

// 34. platform_settings (global toggles controlled by MASTER)
const PlatformSettingSchema = new Schema(
  {
    _id: { type: String, required: true },
    setting_key: { type: String, required: true, unique: true },
    show_live_ledger: { type: Boolean, default: true },
    tier_program: { type: Schema.Types.Mixed, default: null },
    referral_program: { type: Schema.Types.Mixed, default: null },
    policies: { type: Schema.Types.Mixed, default: null },
    partner_offers: { type: [Schema.Types.Mixed], default: [] },
    updated_by: { type: String, default: null },
    updated_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'platform_settings' }
);

// 34. registration_otps (short-lived pending signup verification challenges)
const RegistrationOtpSchema = new Schema(
  {
    _id: { type: String, required: true },
    otp_id: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true, index: true },
    account_role: { type: String, enum: ['PARTNER', 'BUILDER'], required: true },
    otp_hash: { type: String, required: true },
    otp_salt: { type: String, required: true },
    pending_payload: { type: Schema.Types.Mixed, required: true },
    attempts: { type: Number, default: 0 },
    expires_at: { type: Date, required: true },
    last_sent_at: { type: Date, default: Date.now },
    email_delivery_mode: { type: String, enum: ['smtp', 'preview'], default: 'preview' },
    created_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'registration_otps' }
);

// 35. builder_managers (managers assigned by builders to assist partners & clients on bookings)
const BuilderManagerSchema = new Schema(
  {
    _id: { type: String, required: true },
    manager_id: { type: String, required: true, unique: true },
    builder_id: { type: String, required: true, index: true },
    project_ids: { type: [String], default: [] },
    full_name: { type: String, required: true },
    designation: { type: String, default: 'Sales & Closing Manager' },
    mobile: { type: String, required: true },
    email: { type: String, required: true },
    is_active: { type: Boolean, default: true },
    assigned_by_user_id: { type: String, required: true },
    created_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'builder_managers' }
);

// 36. project_change_requests (builder edits to ACTIVE approved projects awaiting admin approval)
const ProjectChangeRequestSchema = new Schema(
  {
    _id: { type: String, required: true },
    change_request_id: { type: String, required: true, unique: true },
    project_id: { type: String, required: true, index: true },
    builder_id: { type: String, required: true, index: true },
    submitted_by: { type: String, required: true },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING', index: true },
    previous: { type: Schema.Types.Mixed, required: true },
    changes: { type: Schema.Types.Mixed, required: true },
    review_note: { type: String, default: '' },
    reviewed_by: { type: String, default: null },
    reviewed_at: { type: Date, default: null },
    submitted_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now },
  },
  { ...baseOpts, collection: 'project_change_requests' }
);

export const Models = {
  PlatformSetting: makeModel('PlatformSetting', PlatformSettingSchema),
  RegistrationOtp: makeModel('RegistrationOtp', RegistrationOtpSchema),
  BuilderManager: makeModel('BuilderManager', BuilderManagerSchema),
  ProjectChangeRequest: makeModel('ProjectChangeRequest', ProjectChangeRequestSchema),
  User: makeModel('User', UserSchema),
  Role: makeModel('Role', RoleSchema),
  UserRole: makeModel('UserRole', UserRoleSchema),
  PartnerProfile: makeModel('PartnerProfile', PartnerProfileSchema),
  Agency: makeModel('Agency', AgencySchema),
  AgencyMember: makeModel('AgencyMember', AgencyMemberSchema),
  Builder: makeModel('Builder', BuilderSchema),
  BuilderMember: makeModel('BuilderMember', BuilderMemberSchema),
  Project: makeModel('Project', ProjectSchema),
  PlotUnit: makeModel('PlotUnit', PlotUnitSchema),
  TowerUnit: makeModel('TowerUnit', TowerUnitSchema),
  ProjectDocument: makeModel('ProjectDocument', ProjectDocumentSchema),
  ProjectMedia: makeModel('ProjectMedia', ProjectMediaSchema),
  InventorySnapshot: makeModel('InventorySnapshot', InventorySnapshotSchema),
  BuilderAgreement: makeModel('BuilderAgreement', BuilderAgreementSchema),
  CommissionMandate: makeModel('CommissionMandate', CommissionMandateSchema),
  MandateVersion: makeModel('MandateVersion', MandateVersionSchema),
  Customer: makeModel('Customer', CustomerSchema),
  CustomerConsent: makeModel('CustomerConsent', CustomerConsentSchema),
  Lead: makeModel('Lead', LeadSchema),
  LeadEvent: makeModel('LeadEvent', LeadEventSchema),
  DuplicateCase: makeModel('DuplicateCase', DuplicateCaseSchema),
  SiteVisit: makeModel('SiteVisit', SiteVisitSchema),
  Booking: makeModel('Booking', BookingSchema),
  BookingConsentRequest: makeModel('BookingConsentRequest', BookingConsentRequestSchema),
  BookingMilestone: makeModel('BookingMilestone', BookingMilestoneSchema),
  CommissionRecord: makeModel('CommissionRecord', CommissionRecordSchema),
  BuilderStatement: makeModel('BuilderStatement', BuilderStatementSchema),
  BuilderReceipt: makeModel('BuilderReceipt', BuilderReceiptSchema),
  PartnerPayable: makeModel('PartnerPayable', PartnerPayableSchema),
  PayoutBatch: makeModel('PayoutBatch', PayoutBatchSchema),
  PayoutTransaction: makeModel('PayoutTransaction', PayoutTransactionSchema),
  CommissionAdjustment: makeModel('CommissionAdjustment', CommissionAdjustmentSchema),
  SupportTicket: makeModel('SupportTicket', SupportTicketSchema),
  Notification: makeModel('Notification', NotificationSchema),
  AuditLog: makeModel('AuditLog', AuditLogSchema),
};
