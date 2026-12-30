export type RoleCode =
  | 'MASTER'
  | 'ADMIN'
  | 'OPS'
  | 'FINANCE'
  | 'PARTNER'
  | 'AGENCY_OWNER'
  | 'BUILDER'
  | 'VIEWER';

export type PermissionKey =
  | 'manage_projects'
  | 'manage_mandates'
  | 'manage_leads'
  | 'manage_bookings'
  | 'manage_finance'
  | 'manage_verifications'
  | 'manage_tickets'
  | 'manage_policies'
  | 'view_audit';

export const PERMISSION_LIST: Array<{ key: PermissionKey; label: string; description: string }> = [
  {
    key: 'manage_projects',
    label: 'Manage Projects & Inventory',
    description: 'Onboard projects and append timestamped inventory snapshots.',
  },
  {
    key: 'manage_mandates',
    label: 'Manage Commission Mandates',
    description: 'Activate new immutable mandate versions.',
  },
  {
    key: 'manage_leads',
    label: 'Manage Leads & Duplicates',
    description: 'Register leads on behalf of partners and resolve duplicate review cases.',
  },
  {
    key: 'manage_bookings',
    label: 'Manage Bookings & Milestones',
    description: 'Convert leads into bookings and log collection milestones.',
  },
  {
    key: 'manage_finance',
    label: 'Manage Finance & Payouts',
    description: 'Calculate commissions, verify UTR receipts, approve payables, and settle payouts.',
  },
  {
    key: 'manage_verifications',
    label: 'Approve Verifications & KYC',
    description: 'Approve or reject partner KYC, builders, and dealer agencies.',
  },
  {
    key: 'manage_tickets',
    label: 'Manage Support Tickets',
    description: 'Update and resolve partner/builder dispute tickets.',
  },
  {
    key: 'manage_policies',
    label: 'Edit Website Policies',
    description: 'Update About, Terms of Use, Privacy Policy, RERA Disclosure, and Grievance Redressal.',
  },
  {
    key: 'view_audit',
    label: 'View Audit Logs',
    description: 'Inspect immutable before/after audit diff logs.',
  },
];

export interface PolicyEntry {
  slug: string;
  label: string;
  title: string;
  content: string;
  updated_at: string | null;
  updated_by: string | null;
}

export interface AdminAccount {
  user_id: string;
  email: string;
  full_name: string;
  status: 'ACTIVE' | 'SUSPENDED' | string;
  permissions: PermissionKey[];
  created_at: string;
}

export interface AuthUser {
  user_id: string;
  email: string;
  mobile: string | null;
  full_name: string;
  status: string;
  roles: RoleCode[];
  permissions?: PermissionKey[];
  is_master?: boolean;
  partner_id: string | null;
  agency_ids: string[];
  builder_ids: string[];
  created_at: string;
}

export interface AuthStatus {
  db_mode: 'postgresql' | 'mongodb' | 'local-json';
  admin_env_configured: boolean;
  admin_claimed: boolean;
  bootstrap_available: boolean;
  smtp_configured?: boolean;
}

export type TierCode = 'SILVER' | 'GOLD' | 'PLATINUM';
export type TierRewardType = 'PERK' | 'CASH' | 'TOUR' | 'TOUR_AND_CASH';

export interface TierConfig {
  code: TierCode;
  name: string;
  min_bookings: number;
  share_pct: string | null;
  reward_type: TierRewardType;
  reward_title: string;
  reward_details: string;
  active: boolean;
}

export interface TierProgram {
  enabled: boolean;
  tiers: TierConfig[];
}

export interface MyTierStatus {
  bookings_count: number;
  current_code: TierCode | null;
  current_name: string | null;
  current_share_pct: string | null;
  next_code: TierCode | null;
  next_name: string | null;
  next_min_bookings: number | null;
  remaining_bookings: number;
}

export interface TiersResponse {
  enabled: boolean;
  rates_hidden: boolean;
  tiers: TierConfig[];
  my_tier: MyTierStatus | null;
}

export interface ReferralProgram {
  enabled: boolean;
  reward_type: 'CASH' | 'TOUR' | 'PERK';
  reward_amount: string;
  reward_title: string;
  reward_details: string;
}

export interface ReferralResponse {
  enabled: boolean;
  rates_hidden: boolean;
  program: {
    reward_type: 'CASH' | 'TOUR' | 'PERK';
    reward_title: string;
    reward_details: string;
    reward_amount: string | null;
  } | null;
  my_referral: {
    referral_code: string;
    referrals_count: number;
    referred_partners: Array<{
      partner_id: string;
      display_name: string;
      kyc_status: string;
      joined_at: string;
    }>;
  } | null;
}

export interface InventorySnapshot {
  inventory_id: string;
  project_id: string;
  unit_type: string;
  available_units: number;
  area_sqft: string;
  price_from: string | null;
  price_to: string | null;
  currency: string;
  as_of_at: string;
  is_stale?: boolean;
}

export interface MandateVersion {
  mandate_version_id: string;
  mandate_id: string;
  version_no: number;
  rate_type: 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT';
  rate_value: string | null;
  calculation_basis: 'BOOKING_VALUE' | 'AMOUNT_COLLECTED' | 'REGISTERED_VALUE' | 'AREA' | 'UNIT';
  partner_share_pct: string | null;
  platform_fee_pct: string | null;
  tds_pct?: string | null;
  trigger_code: 'BOOKING' | 'COLLECTION_THRESHOLD' | 'REGISTRATION';
  protection_days: number;
  effective_from: string;
  effective_to: string | null;
  status: 'ACTIVE' | 'SUPERSEDED';
  note: string;
  locked_lead_count?: number;
}

export interface ApprovalChecklist {
  agreement_signed: boolean;
  brochure_uploaded: boolean;
  payment_done: boolean;
  checked_by?: string;
  checked_at?: string;
}

export type KycDocType =
  | 'PAN_CARD'
  | 'AADHAAR_ID'
  | 'RERA_CERT'
  | 'BANK_CHEQUE'
  | 'GST_CERT'
  | 'OTHER';

export interface PartnerKycDocument {
  doc_id: string;
  doc_type: KycDocType;
  title: string;
  filename: string;
  url: string;
  mime_type: string;
  uploaded_by?: string;
  uploaded_at: string;
}

export interface AdminPartnerDetail {
  partner_id: string;
  user_id: string;
  display_name: string;
  full_name: string;
  email: string | null;
  mobile: string | null;
  partner_type: string;
  kyc_status: 'PENDING' | 'VERIFIED' | 'REJECTED' | string;
  pan_ref: string | null;
  gst_ref: string | null;
  rera_ref: string | null;
  referral_code: string | null;
  created_at: string;
  leads_count: number;
  bookings_count: number;
  kyc_documents: PartnerKycDocument[];
}

export interface ProjectMediaItem {
  media_id: string;
  media_type: string;
  title: string;
  storage_key?: string;
  asset_url?: string;
  url?: string;
  approval_status: string;
  valid_until?: string;
}

export interface ProjectChangeRequestSummary {
  change_request_id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  changed_fields: string[];
  changes: Record<string, unknown>;
  previous: Record<string, unknown>;
  submitted_at: string;
}

export interface ProjectChangeRequestItem {
  change_request_id: string;
  project_id: string;
  project_name: string;
  builder_id: string;
  builder_name: string;
  city: string;
  category: string;
  rera_ref: string;
  submitted_by: string;
  submitted_by_name: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  previous: Record<string, unknown>;
  changes: Record<string, unknown>;
  review_note?: string;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  submitted_at: string;
  updated_at?: string;
}

export interface ProjectCard {
  project_id: string;
  builder_id: string;
  builder_name: string;
  builder_verification: string;
  project_name: string;
  category: 'RESIDENTIAL' | 'COMMERCIAL' | 'PLOTS' | 'VILLAS';
  build_type?: 'HIGH_RISE' | 'LOW_RISE' | 'PLOTS' | 'COMMERCIAL' | 'VILLAS' | null;
  city: string;
  address: string;
  rera_ref: string;
  cover_image_url: string;
  summary: string;
  price_per_sqyd?: string | null;
  mrp_per_sqyd?: string | null;
  freelancer_rate_per_sqyd?: string | null;
  commission_release_pct?: number;
  status: string;
  approval_note?: string;
  approval_checklist?: ApprovalChecklist | null;
  is_new_project?: boolean;
  new_project_since?: string | null;
  new_project_until?: string | null;
  rates_hidden?: boolean;
  pending_change_request?: ProjectChangeRequestSummary | null;
  latest_inventory: InventorySnapshot | null;
  inventory_history_count: number;
  active_mandate: { mandate_id: string; route: 'DIRECT_BUILDER' | 'PLATFORM_MEDIATED'; status: string } | null;
  active_mandate_version: MandateVersion | null;
  mandate_version_count: number;
  verified_doc_count: number;
  total_doc_count: number;
  media_count: number;
  lead_count: number;
  plot_count?: number;
  available_plot_count?: number;
  tower_unit_count?: number;
  available_tower_unit_count?: number;
}

export type PlotStatus = 'AVAILABLE' | 'REQUESTED' | 'BOOKED' | 'SOLD';

export interface PlotUnit {
  plot_id: string;
  project_id: string;
  plot_no: string;
  size_sqyd: number;
  status: PlotStatus;
  booked_by_me?: boolean;
  can_book?: boolean;
  booking_payment_status?: 'PENDING' | 'PAID' | null;
  updated_at: string;
}

export interface PlotProjectSummary {
  project_id: string;
  project_name: string;
  builder_name: string;
  city: string;
  status: string;
  is_live?: boolean;
  price_per_sqyd: string | null;
  mrp_per_sqyd?: string | null;
  freelancer_rate_per_sqyd?: string | null;
  commission_release_pct?: number;
  can_manage: boolean;
  commission_rate_type?: 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT' | null;
  commission_rate_value?: string | null;
  commission_basis?: string | null;
  tds_pct?: string | null;
}

export interface PlotsResponse {
  rates_hidden: boolean;
  projects: PlotProjectSummary[];
  plots: PlotUnit[];
}

export interface TowerUnit {
  unit_id: string;
  project_id: string;
  phase: string;
  tower: string;
  unit_no: string;
  selling_price: string | null;
  area_sqft: string;
  status: PlotStatus;
  booked_by_me?: boolean;
  can_book?: boolean;
  booking_payment_status?: 'PENDING' | 'PAID' | null;
  updated_at: string;
}

export interface TowerProjectSummary {
  project_id: string;
  project_name: string;
  builder_name: string;
  city: string;
  category: string;
  build_type: string;
  status: string;
  is_live?: boolean;
  commission_release_pct?: number;
  can_manage: boolean;
  commission_rate_type?: 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT' | null;
  commission_rate_value?: string | null;
  commission_basis?: string | null;
  tds_pct?: string | null;
}

export interface TowerUnitsResponse {
  rates_hidden: boolean;
  projects: TowerProjectSummary[];
  units: TowerUnit[];
}

export interface PartnerBookingItem {
  booking_id: string;
  booking_ref: string;
  lead_id: string;
  lead_ref: string;
  project_id: string;
  project_name: string;
  project_city: string;
  customer_name: string;
  unit_ref: string;
  area_sqyd: string;
  inventory_kind: 'PLOT' | 'UNIT' | null;
  inventory_id: string | null;
  booked_at: string;
  sale_value: string;
  currency: string;
  status: string;
  inventory_status: PlotStatus;
  payment_status: 'PENDING' | 'PAID';
  paid_at: string | null;
  commission_release_pct: number;
  client_paid_amount: string;
  client_paid_pct: number;
  commission_release_eligible: boolean;
  commission_release_reached_at: string | null;
  locked_mandate_version_no: number | null;
  rate_type: 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT';
  rate_value: string;
  calculation_basis: string;
  applied_tier_code: TierCode | string | null;
  applied_tier_name: string | null;
  applied_partner_share_pct: string;
  gross_commission: string;
  partner_amount: string;
  platform_amount: string;
  tds_pct: string;
  tds_withheld: string;
  net_partner_payable: string;
  commission_finalized: boolean;
  assigned_managers?: AssignedManagerSummary[];
  payment_history?: BookingPaymentEntry[];
}

export interface AssignedManagerSummary {
  manager_id: string;
  builder_id: string;
  full_name: string;
  designation: string;
  mobile: string;
  email: string;
}

export interface BuilderManagerRecord extends AssignedManagerSummary {
  builder_name?: string;
  project_ids: string[];
  project_names: string[];
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface PartnerTdsInfo {
  tds_pct: string;
  pan_attached: boolean;
  kyc_approved: boolean;
  pan_verified_for_5pct: boolean;
  reason: string;
}

export interface PartnerIncomeSummary {
  booked_count: number;
  sold_count: number;
  total_sale_value: string;
  projected_pending_partner: string;
  projected_pending_net: string;
  sold_confirmed_partner: string;
  sold_confirmed_net: string;
  total_partner_income: string;
  total_net_income: string;
}

export interface BookingConsentRequestItem {
  consent_request_id: string;
  project_id: string;
  project_name: string;
  project_city: string;
  inventory_kind: 'PLOT' | 'UNIT';
  inventory_id: string;
  unit_ref: string;
  size_label: string;
  customer_name: string;
  customer_email: string;
  status: 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'EXPIRED';
  email_delivery_mode: 'smtp' | 'preview';
  booking_ref: string | null;
  created_at: string;
  expires_at: string;
  confirmed_at: string | null;
  declined_at: string | null;
  last_sent_at: string;
}

export interface BookingPaymentEntry {
  payment_id: string;
  amount: string;
  mode: 'ADD' | 'SET';
  total_after: string;
  paid_pct_after: number;
  note: string;
  transaction_id?: string | null;
  proof_url?: string | null;
  proof_filename?: string | null;
  proof_mime_type?: string | null;
  recorded_at: string;
  recorded_by_name?: string;
  recorded_by_role?: string;
}

export interface CommissionReleaseAlert {
  booking_id: string;
  booking_ref: string;
  project_name: string;
  project_city: string;
  unit_ref: string;
  customer_name: string;
  client_paid_amount: string;
  sale_value: string;
  client_paid_pct: number;
  commission_release_pct: number;
  partner_amount: string;
  net_partner_payable: string;
  applied_tier_name: string | null;
  applied_partner_share_pct: string;
  reached_at: string;
}

export interface NewProjectAlert {
  project_id: string;
  project_name: string;
  builder_name: string;
  city: string;
  address: string;
  category: 'RESIDENTIAL' | 'COMMERCIAL' | 'PLOTS' | 'VILLAS';
  build_type: string;
  rera_ref: string;
  cover_image_url: string;
  summary: string;
  price_per_sqyd: string | null;
  freelancer_rate_per_sqyd: string | null;
  available_units: number;
  commission_rate_type: string | null;
  commission_rate_value: string | null;
  commission_basis: string | null;
  partner_share_pct: string | null;
  protection_days: number | null;
  approved_at: string;
}

export type PartnerOfferTheme = 'GOLD' | 'RED' | 'TEAL' | 'NAVY';
export type PartnerOfferDisplayMode = 'BANNER' | 'POPUP' | 'BOTH';
export type PartnerOfferAudience = 'PARTNER_PORTAL' | 'HOME_PAGE' | 'BOTH';
export type PartnerOfferCtaTarget = 'NONE' | 'PROJECTS' | 'COMMISSION' | 'MYSALE' | 'LEADERBOARD' | 'ACCOUNT';

export interface PartnerOffer {
  offer_id: string;
  badge_label: string;
  title: string;
  message: string;
  highlight_value: string;
  theme: PartnerOfferTheme;
  display_mode: PartnerOfferDisplayMode;
  audience?: PartnerOfferAudience;
  cta_label: string;
  cta_target: PartnerOfferCtaTarget;
  valid_until: string | null;
  is_active: boolean;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

export interface PublicBookingConsent {
  project_name: string;
  project_city: string;
  unit_ref: string;
  size_label: string;
  customer_name: string;
  status: 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'EXPIRED';
  expires_at: string;
  confirmed_at: string | null;
  declined_at: string | null;
  booking_ref: string | null;
  inventory_available: boolean;
}

export interface PartnerMeResponse {
  user: {
    user_id: string;
    full_name: string;
    email: string;
    mobile: string | null;
    status: string;
  };
  partner: {
    partner_id: string;
    display_name: string;
    partner_type: 'FREELANCER' | 'CONSULTANT' | 'DEALER';
    kyc_status: 'PENDING' | 'VERIFIED' | 'REJECTED' | string;
    kyc_submitted_at?: string | null;
    pan_ref: string | null;
    gst_ref: string | null;
    rera_ref: string | null;
    referral_code: string;
    created_at: string;
    kyc_documents: PartnerKycDocument[];
  };
  tier: MyTierStatus & { enabled: boolean };
  tds_info?: PartnerTdsInfo;
  income_summary: PartnerIncomeSummary;
  bookings: PartnerBookingItem[];
  consent_requests?: BookingConsentRequestItem[];
}

export interface InventoryStats {
  total: number;
  available: number;
  requested: number;
  booked: number;
  sold: number;
}

export interface AdminBuilderListItem {
  builder_id: string;
  legal_name: string;
  brand_name: string;
  city: string;
  registration_ref: string;
  authorised_contact: string;
  contact_email: string;
  verification_status: string;
  created_at: string;
  project_count: number;
  active_project_count: number;
  pending_project_count: number;
  stats: InventoryStats;
}

export interface AdminBuilderProjectItem {
  project_id: string;
  project_name: string;
  category: string;
  build_type: string;
  city: string;
  rera_ref: string;
  status: string;
  price_per_sqyd: string | null;
  mrp_per_sqyd?: string | null;
  freelancer_rate_per_sqyd?: string | null;
  stats: InventoryStats;
}

export interface AdminBuilderInventoryRow {
  inventory_kind: 'PLOT' | 'UNIT';
  item_id: string;
  project_id: string;
  project_name: string;
  category: string;
  build_type: string;
  phase: string | null;
  tower: string | null;
  label: string;
  size_text: string;
  price: string | null;
  price_suffix: string;
  status: PlotStatus;
  updated_at: string;
}

export interface AdminBuilderDetailResponse {
  builder: AdminBuilderListItem;
  projects: AdminBuilderProjectItem[];
  items: AdminBuilderInventoryRow[];
  managers?: BuilderManagerRecord[];
}

export interface ProjectDetailResponse {
  rates_hidden?: boolean;
  project: ProjectCard;
  builder: {
    builder_id: string;
    legal_name: string;
    brand_name: string;
    registration_ref: string;
    authorised_contact: string;
    contact_email: string;
    verification_status: string;
  };
  inventory_snapshots: InventorySnapshot[];
  documents: Array<{
    document_id: string;
    document_type: string;
    title: string;
    storage_key: string;
    valid_until: string;
    status: string;
  }>;
  media: ProjectMediaItem[];
  mandates: Array<{
    mandate_id: string;
    route: string;
    status: string;
    agreement_ref: string | null;
    versions: MandateVersion[];
  }>;
}

export interface OverviewData {
  db_mode: 'postgresql' | 'mongodb' | 'local-json';
  authenticated: boolean;
  rates_hidden: boolean;
  show_live_ledger: boolean;
  contact_email?: string;
  counts: {
    entities: number;
    relationships: number;
    projects: number;
    pending_projects: number;
    cities_covered: number;
    stale_inventory_projects: number;
    builders: number;
    partners: number;
    leads: number;
    open_duplicates: number;
    bookings: number;
    open_tickets: number;
    pending_verifications: number;
  };
  financials: {
    currency: string;
    gross_booked_value: string | null;
    gross_commission_entitlement: string | null;
    builder_receipts_verified: string | null;
    partner_payouts_settled: string | null;
  };
  funnel: Array<{ status: string; count: number }>;
  featured_projects: ProjectCard[];
  recent_audit: Array<{
    audit_id: string;
    entity_type: string;
    action: string;
    entity_id: string;
    created_at: string;
  }>;
}

export interface LeadRecord {
  lead_id: string;
  lead_ref: string;
  customer_name: string;
  customer_mobile: string | null;
  customer_email: string | null;
  project_id: string;
  project_name: string;
  project_city: string;
  partner_id: string | null;
  partner_name: string;
  mandate_version_id: string | null;
  mandate_version_no: number | null;
  route: string;
  snapshot_rate_type: string | null;
  snapshot_rate_value: string | null;
  snapshot_basis: string | null;
  snapshot_partner_share_pct: string | null;
  snapshot_platform_fee_pct: string | null;
  snapshot_trigger_code: string | null;
  submitted_at: string;
  protection_expires_at: string;
  status: string;
  budget_estimate: string;
  unit_interest: string;
  builder_restricted?: boolean;
  consent?: {
    notice_version: string;
    purpose: string;
    status: string;
    captured_at: string;
  };
  events: Array<{
    event_id: string;
    actor_name: string;
    event_type: string;
    from_status: string | null;
    to_status: string | null;
    note: string;
    created_at: string;
  }>;
  visits: Array<{
    visit_id: string;
    scheduled_at: string;
    status: string;
    outcome: string;
  }>;
  booking_count: number;
}

export interface DuplicateCase {
  duplicate_case_id: string;
  lead_id: string;
  lead_ref: string;
  matched_lead_id: string;
  matched_lead_ref: string;
  project_name: string;
  customer_name: string;
  reason_code: string;
  resolution: string;
  resolution_note: string;
  created_at: string;
  resolved_at: string | null;
}

export interface BookingItem {
  booking_id: string;
  booking_ref: string;
  lead_id: string;
  lead_ref: string;
  project_name: string;
  customer_name: string;
  partner_name: string;
  unit_ref: string;
  area_sqyd: string;
  booked_at: string;
  sale_value: string;
  currency: string;
  status: string;
  payment_status?: 'PENDING' | 'PAID';
  paid_at?: string | null;
  inventory_kind?: 'PLOT' | 'UNIT' | null;
  inventory_id?: string | null;
  commission_release_pct?: number;
  assigned_managers?: AssignedManagerSummary[];
  client_paid_amount?: string;
  client_paid_pct?: number;
  commission_release_eligible?: boolean;
  commission_release_reached_at?: string | null;
  payment_history?: BookingPaymentEntry[];
  locked_mandate_version_id: string | null;
  locked_mandate_version_no: number | null;
  snapshot_rate_type: string | null;
  snapshot_rate_value: string | null;
  snapshot_partner_share_pct: string | null;
  snapshot_trigger_code: string | null;
  milestones: Array<{
    milestone_id: string;
    milestone_type: string;
    amount: string;
    due_at: string;
    received_at: string | null;
  }>;
  commission_record: {
    commission_id: string;
    gross_commission: string;
    partner_amount: string;
    platform_amount: string;
    status: string;
    mandate_version_id: string;
    applied_tier_code?: string | null;
    applied_partner_share_pct?: string | null;
  } | null;
}

export interface FinanceSummary {
  totals: {
    gross_entitlement: string;
    builder_received: string;
    partner_payable_net: string;
    payouts_settled: string;
  };
  commission_records: Array<{
    commission_id: string;
    booking_ref: string;
    unit_ref: string;
    project_name: string;
    partner_name: string;
    mandate_version_id: string;
    mandate_version_no: number | null;
    eligible_base: string;
    gross_commission: string;
    partner_amount: string;
    platform_amount: string;
    total_received: string;
    currency: string;
    status: string;
    created_at: string;
  }>;
  builder_commission_statements: Array<{
    statement_id: string;
    builder_name: string;
    commission_id: string;
    statement_ref: string;
    confirmed_amount: string;
    submitted_at: string;
    status: string;
  }>;
  builder_receipts: Array<{
    receipt_id: string;
    builder_name: string;
    commission_id: string;
    amount_received: string;
    received_at: string;
    bank_reference: string;
    verification_status: string;
  }>;
  partner_payables: Array<{
    payable_id: string;
    commission_id: string;
    partner_name: string;
    amount_due: string;
    tax_withheld: string;
    net_amount: string;
    total_paid: string;
    status: string;
    created_at: string;
  }>;
  payout_batches: Array<{
    batch_id: string;
    batch_ref: string;
    status: string;
    created_at: string;
    approved_at: string | null;
  }>;
  payout_transactions: Array<{
    payout_id: string;
    batch_id: string;
    payable_id: string;
    amount: string;
    payment_reference: string;
    paid_at: string;
    status: string;
  }>;
  commission_adjustments: Array<{
    adjustment_id: string;
    commission_id: string;
    type: string;
    amount: string;
    reason: string;
    approved_by_name: string;
    created_at: string;
  }>;
}

export interface ErdResponse {
  service_boundaries: string[];
  entities: Array<{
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
  }>;
  relationships: Array<{
    parent: string;
    child: string;
    cardinality: string;
    meaning: string;
  }>;
  mermaid: string;
  db_mode: string;
}
