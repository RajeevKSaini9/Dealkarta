import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { calculateCommissionSnapshot } from '../utils/money.js';

export interface DbState {
  users: Record<string, any>[];
  roles: Record<string, any>[];
  user_roles: Record<string, any>[];
  partner_profiles: Record<string, any>[];
  agencies: Record<string, any>[];
  agency_members: Record<string, any>[];
  builders: Record<string, any>[];
  builder_members: Record<string, any>[];
  projects: Record<string, any>[];
  plot_units: Record<string, any>[];
  tower_units: Record<string, any>[];
  project_documents: Record<string, any>[];
  project_media: Record<string, any>[];
  inventory_snapshots: Record<string, any>[];
  builder_agreements: Record<string, any>[];
  commission_mandates: Record<string, any>[];
  mandate_versions: Record<string, any>[];
  customers: Record<string, any>[];
  customer_consents: Record<string, any>[];
  leads: Record<string, any>[];
  lead_events: Record<string, any>[];
  duplicate_cases: Record<string, any>[];
  site_visits: Record<string, any>[];
  bookings: Record<string, any>[];
  booking_consent_requests: Record<string, any>[];
  booking_milestones: Record<string, any>[];
  commission_records: Record<string, any>[];
  builder_commission_statements: Record<string, any>[];
  builder_receipts: Record<string, any>[];
  partner_payables: Record<string, any>[];
  payout_batches: Record<string, any>[];
  payout_transactions: Record<string, any>[];
  commission_adjustments: Record<string, any>[];
  support_tickets: Record<string, any>[];
  notifications: Record<string, any>[];
  audit_logs: Record<string, any>[];
  platform_settings: Record<string, any>[];
  registration_otps: Record<string, any>[];
  builder_managers: Record<string, any>[];
  project_change_requests: Record<string, any>[];
}

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const daysAhead = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const id = () => crypto.randomUUID();

export const DEFAULT_TIER_PROGRAM = {
  enabled: true,
  tiers: [
    {
      code: 'SILVER',
      name: 'Silver',
      min_bookings: 0,
      share_pct: '85.00',
      reward_type: 'PERK',
      reward_title: 'Verified Partner Starter Kit',
      reward_details: 'Welcome badge, priority lead tracking, and access to verified builder inventory.',
      active: true,
    },
    {
      code: 'GOLD',
      name: 'Gold',
      min_bookings: 3,
      share_pct: '90.00',
      reward_type: 'TOUR_AND_CASH',
      reward_title: 'Domestic Tour or Cash Reward',
      reward_details: 'Achieve 3 confirmed bookings to unlock an all-expenses domestic getaway or cash reward.',
      active: true,
    },
    {
      code: 'PLATINUM',
      name: 'Platinum',
      min_bookings: 8,
      share_pct: '95.00',
      reward_type: 'TOUR_AND_CASH',
      reward_title: 'International Tour + Cash Reward',
      reward_details: 'Achieve 8 confirmed bookings for an international retreat, cash reward, and priority payout desk.',
      active: true,
    },
  ],
};

export const DEFAULT_REFERRAL_PROGRAM = {
  enabled: true,
  reward_type: 'CASH' as 'CASH' | 'TOUR' | 'PERK',
  reward_amount: '5000.00',
  reward_title: 'Referral Bonus per Active Partner',
  reward_details:
    'Invite a real estate freelancer with your personal code. When they register and close a verified booking, you earn the active referral reward.',
};

export interface PolicyEntry {
  slug: string;
  label: string;
  title: string;
  content: string;
  updated_at: string | null;
  updated_by: string | null;
}

function loadDefaultPrivacyPolicy(): string {
  try {
    const filePath = path.resolve(
      process.cwd(),
      'public',
      'assets',
      'aistudio',
      'privacy_policy_1a7d667f.txt'
    );
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    }
  } catch {
    // Fallback below if attachment file is unavailable
  }
  return '1. PRIVACY POLICY\n\nDealKarta values the privacy of its users and takes steps to protect personal information.\n\nContact: info@dealkarta.com';
}

export const DEFAULT_POLICIES: PolicyEntry[] = [
  {
    slug: 'about',
    label: 'About DealKarta',
    title: 'About DealKarta™',
    content:
      'DealKarta™ (trademark registration applied) is a unified real estate partner and builder distribution portal.\n\nPartners register free, browse RERA-verified projects with timestamped inventory snapshots, submit consent-backed leads inside a 90-day protection window, and track auditable commissions and payouts.\n\nContact: info@dealkarta.com',
    updated_at: null,
    updated_by: null,
  },
  {
    slug: 'terms',
    label: 'Terms of use',
    title: 'Terms of Use',
    content:
      'Access to DealKarta™ requires accurate identity and KYC details.\n\nPartners must represent only verified project documents and approved marketing collateral. Duplicate leads inside an active protection window are preserved for structured review rather than overwritten.\n\nBuilders are responsible for maintaining accurate RERA references and inventory snapshots. For questions, contact info@dealkarta.com.',
    updated_at: null,
    updated_by: null,
  },
  {
    slug: 'privacy',
    label: 'Privacy policy',
    title: 'Privacy Policy',
    content: loadDefaultPrivacyPolicy(),
    updated_at: null,
    updated_by: null,
  },
  {
    slug: 'rera',
    label: 'RERA disclosure',
    title: 'RERA Disclosure',
    content:
      'Every project listed on DealKarta™ records its state-aware RERA registration reference, compliance documents, and validity dates.\n\nAvailability and pricing are maintained as timestamped inventory snapshots so partners always see when data was last verified. Always verify current approvals directly with the respective state RERA authority before closing a transaction.',
    updated_at: null,
    updated_by: null,
  },
  {
    slug: 'grievance',
    label: 'Grievance redressal',
    title: 'Grievance Redressal',
    content:
      'Duplicate lead disputes, commission variance queries, KYC reviews, and payout delays are tracked via formal Support Tickets inside your DealKarta™ Dashboard or by emailing info@dealkarta.com.\n\nEvery status update and resolution is appended to the audit log for full transparency.',
    updated_at: null,
    updated_by: null,
  },
];

export function buildSeedState(): DbState {
  // Stable UUIDs for clean relational links across seed data
  const roles = [
    { _id: id(), role_id: 'role-master', role_code: 'MASTER', role_name: 'Master Administrator' },
    { _id: id(), role_id: 'role-admin', role_code: 'ADMIN', role_name: 'Delegated Administrator' },
    { _id: id(), role_id: 'role-ops', role_code: 'OPS', role_name: 'Operations Manager' },
    { _id: id(), role_id: 'role-finance', role_code: 'FINANCE', role_name: 'Finance Controller' },
    { _id: id(), role_id: 'role-partner', role_code: 'PARTNER', role_name: 'Channel Partner' },
    { _id: id(), role_id: 'role-agency', role_code: 'AGENCY_OWNER', role_name: 'Agency Owner' },
    { _id: id(), role_id: 'role-builder', role_code: 'BUILDER', role_name: 'Builder Portal User' },
  ];

  // Note: Seeded directory accounts have password_hash: null (no hardcoded passwords).
  // Real admin credentials are set via the inline first-run claim form or ADMIN_BOOTSTRAP_PASSCODE.
  const uPartner1 = '7c6d8e1a-1001-4a00-8000-000000000001';
  const uPartner2 = '7c6d8e1a-1001-4a00-8000-000000000002';
  const uPartner3 = '7c6d8e1a-1001-4a00-8000-000000000003';
  const uBuilder1 = '7c6d8e1a-1002-4a00-8000-000000000001';
  const uBuilder2 = '7c6d8e1a-1002-4a00-8000-000000000002';
  const uOps1 = '7c6d8e1a-1003-4a00-8000-000000000001';

  const users = [
    { _id: uPartner1, user_id: uPartner1, email: 'ananya.mehta@horizondealers.in', mobile: '+919811004512', full_name: 'Ananya Mehta', password_hash: null, status: 'ACTIVE', created_at: daysAgo(90) },
    { _id: uPartner2, user_id: uPartner2, email: 'rohan.kapoor@capitalrealty.in', mobile: '+919820118834', full_name: 'Rohan Kapoor', password_hash: null, status: 'ACTIVE', created_at: daysAgo(65) },
    { _id: uPartner3, user_id: uPartner3, email: 'vikram.nair@deccanadvisors.in', mobile: '+919845772201', full_name: 'Vikram Nair', password_hash: null, status: 'ACTIVE', created_at: daysAgo(20) },
    { _id: uBuilder1, user_id: uBuilder1, email: 'sales@aurumdevelopers.in', mobile: '+911244556600', full_name: 'Priya Deshmukh', password_hash: null, status: 'ACTIVE', created_at: daysAgo(120) },
    { _id: uBuilder2, user_id: uBuilder2, email: 'channel@veritasinfra.in', mobile: '+918044112299', full_name: 'Siddharth Rao', password_hash: null, status: 'ACTIVE', created_at: daysAgo(110) },
    { _id: uOps1, user_id: uOps1, email: 'ops@dealkarta.local', mobile: '+919900001122', full_name: 'Meera Krishnan', password_hash: null, status: 'ACTIVE', created_at: daysAgo(140) },
  ];

  const user_roles = [
    { _id: id(), user_role_id: id(), user_id: uPartner1, role_id: 'role-agency', role_code: 'AGENCY_OWNER', scope_type: 'AGENCY', scope_id: 'ag-horizon' },
    { _id: id(), user_role_id: id(), user_id: uPartner2, role_id: 'role-partner', role_code: 'PARTNER', scope_type: 'PARTNER', scope_id: 'pt-rohan' },
    { _id: id(), user_role_id: id(), user_id: uPartner3, role_id: 'role-partner', role_code: 'PARTNER', scope_type: 'PARTNER', scope_id: 'pt-vikram' },
    { _id: id(), user_role_id: id(), user_id: uBuilder1, role_id: 'role-builder', role_code: 'BUILDER', scope_type: 'BUILDER', scope_id: 'bd-aurum' },
    { _id: id(), user_role_id: id(), user_id: uBuilder2, role_id: 'role-builder', role_code: 'BUILDER', scope_type: 'BUILDER', scope_id: 'bd-veritas' },
    { _id: id(), user_role_id: id(), user_id: uOps1, role_id: 'role-ops', role_code: 'OPS', scope_type: 'PLATFORM', scope_id: null },
  ];

  const partner_profiles = [
    { _id: 'pt-ananya', partner_id: 'pt-ananya', user_id: uPartner1, partner_type: 'DEALER', display_name: 'Ananya Mehta · Horizon Realty', kyc_status: 'VERIFIED', pan_ref: 'ABCDE1234F', gst_ref: '06ABCDE1234F1Z5', rera_ref: 'RC/HARERA/GGM/1422/2023', created_at: daysAgo(88) },
    { _id: 'pt-rohan', partner_id: 'pt-rohan', user_id: uPartner2, partner_type: 'CONSULTANT', display_name: 'Rohan Kapoor Advisory', kyc_status: 'VERIFIED', pan_ref: 'FGHIJ5678K', gst_ref: '07FGHIJ5678K1Z2', rera_ref: 'UPRERAAGT19822', created_at: daysAgo(62) },
    { _id: 'pt-vikram', partner_id: 'pt-vikram', user_id: uPartner3, partner_type: 'FREELANCER', display_name: 'Vikram Nair Estates', kyc_status: 'PENDING', pan_ref: 'LMNOP9012Q', gst_ref: null, rera_ref: 'PRM/KA/RERA/1251/446/AG', created_at: daysAgo(18) },
  ];

  const agencies = [
    { _id: 'ag-horizon', agency_id: 'ag-horizon', legal_name: 'Horizon Channel Realty Pvt Ltd', trade_name: 'Horizon Realty', owner_user_id: uPartner1, city: 'Gurugram', rera_ref: 'RC/HARERA/GGM/1422/2023', verification_status: 'VERIFIED', created_at: daysAgo(85) },
    { _id: 'ag-deccan', agency_id: 'ag-deccan', legal_name: 'Deccan Prime Advisors LLP', trade_name: 'Deccan Advisors', owner_user_id: uPartner3, city: 'Bengaluru', rera_ref: 'PRM/KA/RERA/1251/882/AG', verification_status: 'PENDING', created_at: daysAgo(14) },
  ];

  const agency_members = [
    { _id: id(), member_id: id(), agency_id: 'ag-horizon', user_id: uPartner1, agency_role: 'OWNER', status: 'ACTIVE' },
    { _id: id(), member_id: id(), agency_id: 'ag-horizon', user_id: uPartner2, agency_role: 'ASSOCIATE', status: 'ACTIVE' },
    { _id: id(), member_id: id(), agency_id: 'ag-deccan', user_id: uPartner3, agency_role: 'OWNER', status: 'ACTIVE' },
  ];

  const builders = [
    { _id: 'bd-aurum', builder_id: 'bd-aurum', legal_name: 'Aurum Landmarks Developers Ltd', brand_name: 'Aurum Landmarks', registration_ref: 'CIN-U45201HR2014PLC052190', authorised_contact: 'Priya Deshmukh', contact_email: 'sales@aurumdevelopers.in', city: 'Gurugram', verification_status: 'VERIFIED', created_at: daysAgo(120) },
    { _id: 'bd-veritas', builder_id: 'bd-veritas', legal_name: 'Veritas Urban Infra Pvt Ltd', brand_name: 'Veritas Infra', registration_ref: 'CIN-U70109KA2017PTC104882', authorised_contact: 'Siddharth Rao', contact_email: 'channel@veritasinfra.in', city: 'Bengaluru', verification_status: 'VERIFIED', created_at: daysAgo(110) },
    { _id: 'bd-sahyadri', builder_id: 'bd-sahyadri', legal_name: 'Sahyadri Crest Living LLP', brand_name: 'Sahyadri Crest', registration_ref: 'LLPIN-AAK-4421', authorised_contact: 'Devika Joshi', contact_email: 'partners@sahyadricrest.in', city: 'Pune', verification_status: 'PENDING', created_at: daysAgo(12) },
  ];

  const builder_members = [
    { _id: id(), builder_member_id: id(), builder_id: 'bd-aurum', user_id: uBuilder1, role: 'ADMIN', status: 'ACTIVE' },
    { _id: id(), builder_member_id: id(), builder_id: 'bd-veritas', user_id: uBuilder2, role: 'SALES', status: 'ACTIVE' },
  ];

  const projects = [
    {
      _id: 'prj-aurum-crest',
      project_id: 'prj-aurum-crest',
      builder_id: 'bd-aurum',
      project_name: 'Aurum Crest Residences',
      category: 'RESIDENTIAL',
      build_type: 'HIGH_RISE',
      city: 'Gurugram',
      address: 'Sector 65, Golf Course Extension Road, Gurugram',
      rera_ref: 'RC/REP/HARERA/GGM/714/446/2025/48',
      cover_image_url: '/src/assets/images/project_gurugram_residences_1798364281560.jpg',
      summary: 'Low-density 3 & 4 BHK travertine residences across 4 towers with private lift lobbies and landscaped sky terraces.',
      status: 'ACTIVE',
      created_at: daysAgo(90),
    },
    {
      _id: 'prj-veritas-axis',
      project_id: 'prj-veritas-axis',
      builder_id: 'bd-veritas',
      project_name: 'Veritas Axis One',
      category: 'COMMERCIAL',
      build_type: 'HIGH_RISE',
      city: 'Noida',
      address: 'Plot C-14, Sector 132, Noida Expressway',
      rera_ref: 'UPRERAPRJ518290',
      cover_image_url: '/src/assets/images/project_noida_commercial_1798364280915.jpg',
      summary: 'Grade-A LEED Gold office suites and retail plaza anchored along the Noida Expressway corridor.',
      status: 'ACTIVE',
      created_at: daysAgo(80),
    },
    {
      _id: 'prj-sahyadri-grove',
      project_id: 'prj-sahyadri-grove',
      builder_id: 'bd-sahyadri',
      project_name: 'Sahyadri Courtyard Villas',
      category: 'VILLAS',
      build_type: 'LOW_RISE',
      city: 'Pune',
      address: 'Baner-Pashan Link Road, Pune',
      rera_ref: 'P52100054822',
      cover_image_url: '/src/assets/images/project_pune_villas_1798364280369.jpg',
      summary: '38 gated courtyard villas with teak louver facades, private plunge pools, and central botanical spine.',
      status: 'PENDING_APPROVAL',
      created_at: daysAgo(60),
    },
    {
      _id: 'prj-veritas-canopy',
      project_id: 'prj-veritas-canopy',
      builder_id: 'bd-veritas',
      project_name: 'Veritas Parkview Canopy',
      category: 'RESIDENTIAL',
      build_type: 'LOW_RISE',
      city: 'Bengaluru',
      address: 'Whitefield Main Road, Opposite Inner Circle Park',
      rera_ref: 'PRM/KA/RERA/1251/446/PR/240921/006214',
      cover_image_url: '/src/assets/images/project_bengaluru_parkview_1798364282604.jpg',
      summary: 'Park-facing 2 & 3 BHK residences with deep concrete overhangs and cross-ventilated corner layouts.',
      status: 'ACTIVE',
      created_at: daysAgo(50),
    },
    {
      _id: 'prj-deep-city-4',
      project_id: 'prj-deep-city-4',
      builder_id: 'bd-aurum',
      project_name: 'Deep City Phase 4',
      category: 'PLOTS',
      build_type: 'PLOTS',
      city: 'Gurugram',
      address: 'Sector 88, Dwarka Expressway Corridor, Gurugram',
      rera_ref: 'RC/REP/HARERA/GGM/842/574/2026/19',
      cover_image_url: '/src/assets/images/project_pune_villas_1798364280369.jpg',
      summary: 'RERA-approved residential plotting enclave with wide 9m/12m internal roads, gated entry, and ready-to-register plots.',
      price_per_sqyd: '14000.00',
      status: 'ACTIVE',
      created_at: daysAgo(15),
    },
  ];

  const plot_units = [
    { _id: 'plt-dc4-375', plot_id: 'plt-dc4-375', project_id: 'prj-deep-city-4', plot_no: '375', size_sqyd: 283, status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(2) },
    { _id: 'plt-dc4-1', plot_id: 'plt-dc4-1', project_id: 'prj-deep-city-4', plot_no: '1', size_sqyd: 146, status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(2) },
    { _id: 'plt-dc4-47', plot_id: 'plt-dc4-47', project_id: 'prj-deep-city-4', plot_no: '47', size_sqyd: 100, status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(2) },
    { _id: 'plt-dc4-56', plot_id: 'plt-dc4-56', project_id: 'prj-deep-city-4', plot_no: '56', size_sqyd: 160, status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(2) },
    { _id: 'plt-dc4-114', plot_id: 'plt-dc4-114', project_id: 'prj-deep-city-4', plot_no: '114', size_sqyd: 100, status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(2) },
    { _id: 'plt-dc4-115', plot_id: 'plt-dc4-115', project_id: 'prj-deep-city-4', plot_no: '115', size_sqyd: 100, status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(2) },
    { _id: 'plt-dc4-145', plot_id: 'plt-dc4-145', project_id: 'prj-deep-city-4', plot_no: '145', size_sqyd: 151, status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(2) },
    { _id: 'plt-dc4-159', plot_id: 'plt-dc4-159', project_id: 'prj-deep-city-4', plot_no: '159', size_sqyd: 100, status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(2) },
    { _id: 'plt-dc4-204', plot_id: 'plt-dc4-204', project_id: 'prj-deep-city-4', plot_no: '204', size_sqyd: 150, status: 'BOOKED', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(1) },
    { _id: 'plt-dc4-312', plot_id: 'plt-dc4-312', project_id: 'prj-deep-city-4', plot_no: '312', size_sqyd: 120, status: 'SOLD', created_by: uBuilder1, created_at: daysAgo(12), updated_at: daysAgo(1) },
  ];

  const tower_units = [
    // Aurum Crest Residences (High-Rise)
    { _id: 'tu-aur-1', unit_id: 'tu-aur-1', project_id: 'prj-aurum-crest', phase: 'Phase 1', tower: 'Tower 1', unit_no: 'A-801', selling_price: '44500000.00', area_sqft: '2,450 sq ft', status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(20), updated_at: daysAgo(2) },
    { _id: 'tu-aur-2', unit_id: 'tu-aur-2', project_id: 'prj-aurum-crest', phase: 'Phase 1', tower: 'Tower 1', unit_no: 'A-1203', selling_price: '46500000.00', area_sqft: '2,450 sq ft', status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(20), updated_at: daysAgo(2) },
    { _id: 'tu-aur-3', unit_id: 'tu-aur-3', project_id: 'prj-aurum-crest', phase: 'Phase 1', tower: 'Tower 1', unit_no: 'A-1402', selling_price: '46000000.00', area_sqft: '2,450 sq ft', status: 'BOOKED', created_by: uBuilder1, created_at: daysAgo(28), updated_at: daysAgo(5) },
    { _id: 'tu-aur-4', unit_id: 'tu-aur-4', project_id: 'prj-aurum-crest', phase: 'Phase 1', tower: 'Tower 2', unit_no: 'B-904', selling_price: '47200000.00', area_sqft: '2,520 sq ft', status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(18), updated_at: daysAgo(2) },
    { _id: 'tu-aur-5', unit_id: 'tu-aur-5', project_id: 'prj-aurum-crest', phase: 'Phase 2', tower: 'Tower 3', unit_no: 'C-1501', selling_price: '71000000.00', area_sqft: '3,850 sq ft', status: 'AVAILABLE', created_by: uBuilder1, created_at: daysAgo(15), updated_at: daysAgo(1) },
    { _id: 'tu-aur-6', unit_id: 'tu-aur-6', project_id: 'prj-aurum-crest', phase: 'Phase 1', tower: 'Tower 2', unit_no: 'B-401', selling_price: '44000000.00', area_sqft: '2,450 sq ft', status: 'SOLD', created_by: uBuilder1, created_at: daysAgo(35), updated_at: daysAgo(10) },
    // Veritas Parkview Canopy (Low-Rise)
    { _id: 'tu-can-1', unit_id: 'tu-can-1', project_id: 'prj-veritas-canopy', phase: 'Phase 1', tower: 'Tower 1', unit_no: '101', selling_price: '18500000.00', area_sqft: '1,820 sq ft', status: 'AVAILABLE', created_by: uBuilder2, created_at: daysAgo(14), updated_at: daysAgo(2) },
    { _id: 'tu-can-2', unit_id: 'tu-can-2', project_id: 'prj-veritas-canopy', phase: 'Phase 1', tower: 'Tower 1', unit_no: '202', selling_price: '19200000.00', area_sqft: '1,820 sq ft', status: 'AVAILABLE', created_by: uBuilder2, created_at: daysAgo(14), updated_at: daysAgo(2) },
    { _id: 'tu-can-3', unit_id: 'tu-can-3', project_id: 'prj-veritas-canopy', phase: 'Phase 1', tower: 'Tower 2', unit_no: '304', selling_price: '21500000.00', area_sqft: '1,960 sq ft', status: 'REQUESTED', created_by: uBuilder2, created_at: daysAgo(10), updated_at: daysAgo(1) },
    { _id: 'tu-can-4', unit_id: 'tu-can-4', project_id: 'prj-veritas-canopy', phase: 'Phase 2', tower: 'Tower 3', unit_no: '104', selling_price: '22500000.00', area_sqft: '2,040 sq ft', status: 'SOLD', created_by: uBuilder2, created_at: daysAgo(22), updated_at: daysAgo(8) },
    // Veritas Axis One (High-Rise Commercial)
    { _id: 'tu-ax-1', unit_id: 'tu-ax-1', project_id: 'prj-veritas-axis', phase: 'Phase 1', tower: 'Tower 1', unit_no: 'T1-502', selling_price: '16500000.00', area_sqft: '1,350 sq ft', status: 'AVAILABLE', created_by: uBuilder2, created_at: daysAgo(18), updated_at: daysAgo(3) },
    { _id: 'tu-ax-2', unit_id: 'tu-ax-2', project_id: 'prj-veritas-axis', phase: 'Phase 1', tower: 'Tower 2', unit_no: 'T2-804', selling_price: '28000000.00', area_sqft: '2,200 sq ft', status: 'BOOKED', created_by: uBuilder2, created_at: daysAgo(14), updated_at: daysAgo(4) },
    { _id: 'tu-ax-3', unit_id: 'tu-ax-3', project_id: 'prj-veritas-axis', phase: 'Phase 1', tower: 'Tower 2', unit_no: 'T2-601', selling_price: '24500000.00', area_sqft: '1,950 sq ft', status: 'SOLD', created_by: uBuilder2, created_at: daysAgo(30), updated_at: daysAgo(12) },
    // Sahyadri Courtyard Villas (Low-Rise — builder pending approval, so all units remain AVAILABLE until approved)
    { _id: 'tu-sah-1', unit_id: 'tu-sah-1', project_id: 'prj-sahyadri-grove', phase: 'Phase 1', tower: 'Cluster A', unit_no: 'V-08', selling_price: '39500000.00', area_sqft: '3,400 sq ft', status: 'AVAILABLE', created_by: uOps1, created_at: daysAgo(25), updated_at: daysAgo(3) },
    { _id: 'tu-sah-2', unit_id: 'tu-sah-2', project_id: 'prj-sahyadri-grove', phase: 'Phase 1', tower: 'Cluster B', unit_no: 'V-14', selling_price: '42000000.00', area_sqft: '3,400 sq ft', status: 'AVAILABLE', created_by: uOps1, created_at: daysAgo(18), updated_at: daysAgo(2) },
    { _id: 'tu-sah-3', unit_id: 'tu-sah-3', project_id: 'prj-sahyadri-grove', phase: 'Phase 2', tower: 'Cluster C', unit_no: 'V-22', selling_price: '45500000.00', area_sqft: '3,620 sq ft', status: 'AVAILABLE', created_by: uOps1, created_at: daysAgo(40), updated_at: daysAgo(14) },
  ];

  const project_documents = [
    { _id: id(), document_id: id(), project_id: 'prj-aurum-crest', document_type: 'RERA_CERT', title: 'HARERA Registration Certificate', storage_key: 'docs/aurum/harera_714.pdf', verified_by: uOps1, valid_until: '2029-12-31', status: 'VERIFIED' },
    { _id: id(), document_id: id(), project_id: 'prj-aurum-crest', document_type: 'MARKETING_NOC', title: 'Channel Partner Marketing Authorisation', storage_key: 'docs/aurum/marketing_noc_2026.pdf', verified_by: uOps1, valid_until: '2027-06-30', status: 'VERIFIED' },
    { _id: id(), document_id: id(), project_id: 'prj-veritas-axis', document_type: 'RERA_CERT', title: 'UP-RERA Commercial Sanction', storage_key: 'docs/veritas/uprera_518290.pdf', verified_by: uOps1, valid_until: '2028-09-30', status: 'VERIFIED' },
    { _id: id(), document_id: id(), project_id: 'prj-sahyadri-grove', document_type: 'RERA_CERT', title: 'MahaRERA Certificate P52100054822', storage_key: 'docs/sahyadri/maharera_54822.pdf', verified_by: null, valid_until: '2030-03-31', status: 'PENDING' },
    { _id: id(), document_id: id(), project_id: 'prj-veritas-canopy', document_type: 'COMMENCEMENT_CERT', title: 'BBMP Commencement Approval', storage_key: 'docs/canopy/bbmp_cc.pdf', verified_by: uOps1, valid_until: '2028-12-31', status: 'VERIFIED' },
  ];

  const project_media = [
    { _id: id(), media_id: id(), project_id: 'prj-aurum-crest', media_type: 'PHOTO', title: 'Tower Elevation Daylight', storage_key: '/src/assets/images/project_gurugram_residences_1798364281560.jpg', approval_status: 'APPROVED', valid_until: '2028-01-01' },
    { _id: id(), media_id: id(), project_id: 'prj-veritas-axis', media_type: 'PHOTO', title: 'Commercial Courtyard Plaza', storage_key: '/src/assets/images/project_noida_commercial_1798364280915.jpg', approval_status: 'APPROVED', valid_until: '2028-01-01' },
    { _id: id(), media_id: id(), project_id: 'prj-sahyadri-grove', media_type: 'PHOTO', title: 'Courtyard Villa Spine', storage_key: '/src/assets/images/project_pune_villas_1798364280369.jpg', approval_status: 'PENDING', valid_until: '2028-01-01' },
    { _id: id(), media_id: id(), project_id: 'prj-veritas-canopy', media_type: 'PHOTO', title: 'Parkview Tower Facade', storage_key: '/src/assets/images/project_bengaluru_parkview_1798364282604.jpg', approval_status: 'APPROVED', valid_until: '2028-01-01' },
  ];

  const inventory_snapshots = [
    // Historical + fresh snapshots for Aurum
    { _id: id(), inventory_id: id(), project_id: 'prj-aurum-crest', unit_type: '3 BHK + Study', available_units: 22, area_sqft: '2,450 sq ft', price_from: '42500000.00', price_to: '48500000.00', currency: 'INR', as_of_at: daysAgo(28) },
    { _id: id(), inventory_id: id(), project_id: 'prj-aurum-crest', unit_type: '4 BHK Penthouse', available_units: 6, area_sqft: '3,850 sq ft', price_from: '69000000.00', price_to: '78000000.00', currency: 'INR', as_of_at: daysAgo(2) },
    { _id: id(), inventory_id: id(), project_id: 'prj-aurum-crest', unit_type: '3 BHK + Study', available_units: 14, area_sqft: '2,450 sq ft', price_from: '44000000.00', price_to: '49500000.00', currency: 'INR', as_of_at: daysAgo(1) },
    // Fresh snapshot for Veritas Axis
    { _id: id(), inventory_id: id(), project_id: 'prj-veritas-axis', unit_type: 'Grade-A Office Suite', available_units: 18, area_sqft: '1,200 – 4,500 sq ft', price_from: '14500000.00', price_to: '52000000.00', currency: 'INR', as_of_at: daysAgo(3) },
    // Intentionally stale snapshot (>7 days) for Sahyadri to showcase stale-data indicator
    { _id: id(), inventory_id: id(), project_id: 'prj-sahyadri-grove', unit_type: '4 BHK Courtyard Villa', available_units: 7, area_sqft: '3,400 sq ft', price_from: '38000000.00', price_to: '46500000.00', currency: 'INR', as_of_at: daysAgo(16) },
    // Fresh snapshot for Veritas Canopy
    { _id: id(), inventory_id: id(), project_id: 'prj-veritas-canopy', unit_type: '3 BHK Parkview', available_units: 19, area_sqft: '1,820 sq ft', price_from: '18500000.00', price_to: '23500000.00', currency: 'INR', as_of_at: daysAgo(2) },
    // Plotting snapshot for Deep City Phase 4
    { _id: id(), inventory_id: id(), project_id: 'prj-deep-city-4', unit_type: 'Residential Plots', available_units: 8, area_sqft: '100 – 283 sq yd', price_from: '1400000.00', price_to: '3962000.00', currency: 'INR', as_of_at: daysAgo(1) },
  ];

  const builder_agreements = [
    { _id: 'agr-aurum-01', agreement_id: 'agr-aurum-01', builder_id: 'bd-aurum', agreement_type: 'MASTER_DISTRIBUTION', reference_code: 'MDA-AUR-2026-01', signed_at: daysAgo(100), starts_at: daysAgo(95), ends_at: daysAhead(640), document_key: 'contracts/mda_aurum_2026.pdf', status: 'ACTIVE' },
    { _id: 'agr-veritas-01', agreement_id: 'agr-veritas-01', builder_id: 'bd-veritas', agreement_type: 'MASTER_DISTRIBUTION', reference_code: 'MDA-VER-2026-04', signed_at: daysAgo(85), starts_at: daysAgo(82), ends_at: daysAhead(600), document_key: 'contracts/mda_veritas_2026.pdf', status: 'ACTIVE' },
    { _id: 'agr-sahyadri-01', agreement_id: 'agr-sahyadri-01', builder_id: 'bd-sahyadri', agreement_type: 'SERVICE_MANDATE', reference_code: 'SMA-SAH-2026-02', signed_at: daysAgo(62), starts_at: daysAgo(60), ends_at: daysAhead(305), document_key: 'contracts/sma_sahyadri_2026.pdf', status: 'ACTIVE' },
  ];

  const commission_mandates = [
    { _id: 'mnd-aurum', mandate_id: 'mnd-aurum', project_id: 'prj-aurum-crest', agreement_id: 'agr-aurum-01', route: 'PLATFORM_MEDIATED', status: 'ACTIVE' },
    { _id: 'mnd-axis', mandate_id: 'mnd-axis', project_id: 'prj-veritas-axis', agreement_id: 'agr-veritas-01', route: 'PLATFORM_MEDIATED', status: 'ACTIVE' },
    { _id: 'mnd-sahyadri', mandate_id: 'mnd-sahyadri', project_id: 'prj-sahyadri-grove', agreement_id: 'agr-sahyadri-01', route: 'DIRECT_BUILDER', status: 'ACTIVE' },
    { _id: 'mnd-canopy', mandate_id: 'mnd-canopy', project_id: 'prj-veritas-canopy', agreement_id: 'agr-veritas-01', route: 'PLATFORM_MEDIATED', status: 'ACTIVE' },
    { _id: 'mnd-deep-city-4', mandate_id: 'mnd-deep-city-4', project_id: 'prj-deep-city-4', agreement_id: 'agr-aurum-01', route: 'PLATFORM_MEDIATED', status: 'ACTIVE' },
  ];

  const mandate_versions = [
    // Superseded v1 vs Active v2 on Aurum Crest to prove historical leads stay locked on v1!
    {
      _id: 'mv-aurum-v1', mandate_version_id: 'mv-aurum-v1', mandate_id: 'mnd-aurum', version_no: 1,
      rate_type: 'PERCENTAGE', rate_value: '3.00', calculation_basis: 'BOOKING_VALUE',
      partner_share_pct: '90.00', platform_fee_pct: '10.00', tds_pct: '5.00',
      trigger_code: 'BOOKING', protection_days: 90,
      effective_from: daysAgo(90), effective_to: daysAgo(25),
      status: 'SUPERSEDED', approved_by: uOps1, note: 'Launch tranche residential mandate', created_at: daysAgo(90),
    },
    {
      _id: 'mv-aurum-v2', mandate_version_id: 'mv-aurum-v2', mandate_id: 'mnd-aurum', version_no: 2,
      rate_type: 'PERCENTAGE', rate_value: '3.50', calculation_basis: 'BOOKING_VALUE',
      partner_share_pct: '90.00', platform_fee_pct: '10.00', tds_pct: '5.00',
      trigger_code: 'COLLECTION_THRESHOLD', protection_days: 90,
      effective_from: daysAgo(25), effective_to: null,
      status: 'ACTIVE', approved_by: uOps1, note: 'Q4 revised incentive slab (+50 bps)', created_at: daysAgo(25),
    },
    {
      _id: 'mv-axis-v1', mandate_version_id: 'mv-axis-v1', mandate_id: 'mnd-axis', version_no: 1,
      rate_type: 'PERCENTAGE', rate_value: '4.00', calculation_basis: 'AMOUNT_COLLECTED',
      partner_share_pct: '88.00', platform_fee_pct: '12.00', tds_pct: '5.00',
      trigger_code: 'COLLECTION_THRESHOLD', protection_days: 120,
      effective_from: daysAgo(80), effective_to: null,
      status: 'ACTIVE', approved_by: uOps1, note: 'Commercial Grade-A launch mandate', created_at: daysAgo(80),
    },
    {
      _id: 'mv-sahyadri-v1', mandate_version_id: 'mv-sahyadri-v1', mandate_id: 'mnd-sahyadri', version_no: 1,
      rate_type: 'FIXED', rate_value: '850000.00', calculation_basis: 'UNIT',
      partner_share_pct: '92.00', platform_fee_pct: '8.00', tds_pct: '5.00',
      trigger_code: 'REGISTRATION', protection_days: 60,
      effective_from: daysAgo(60), effective_to: null,
      status: 'ACTIVE', approved_by: uOps1, note: 'Flat fee per villa registration', created_at: daysAgo(60),
    },
    {
      _id: 'mv-canopy-v1', mandate_version_id: 'mv-canopy-v1', mandate_id: 'mnd-canopy', version_no: 1,
      rate_type: 'PERCENTAGE', rate_value: '2.75', calculation_basis: 'BOOKING_VALUE',
      partner_share_pct: '90.00', platform_fee_pct: '10.00', tds_pct: '5.00',
      trigger_code: 'BOOKING', protection_days: 90,
      effective_from: daysAgo(50), effective_to: null,
      status: 'ACTIVE', approved_by: uOps1, note: 'Parkview tower standard mandate', created_at: daysAgo(50),
    },
  ];

  const customers = [
    { _id: 'cust-1', customer_id: 'cust-1', full_name: 'Arvind Malhotra', mobile_normalized: '+919810112233', email_normalized: 'arvind.malhotra@example.com', created_at: daysAgo(45) },
    { _id: 'cust-2', customer_id: 'cust-2', full_name: 'Neha Singhania', mobile_normalized: '+919820445566', email_normalized: 'neha.singhania@example.com', created_at: daysAgo(32) },
    { _id: 'cust-3', customer_id: 'cust-3', full_name: 'Karthik Subramanian', mobile_normalized: '+919845009988', email_normalized: 'karthik.s@example.com', created_at: daysAgo(15) },
    { _id: 'cust-4', customer_id: 'cust-4', full_name: 'Shreya Chatterjee', mobile_normalized: '+919830117744', email_normalized: 'shreya.c@example.com', created_at: daysAgo(9) },
  ];

  // Note: cust-1 enquires about TWO different projects (allowed! non-unique mobile)
  // AND has a duplicate lead submission on the SAME project within 90 days (triggers duplicate_cases!)
  const leads = [
    {
      _id: 'ld-1', lead_id: 'ld-1', lead_ref: 'PNX-26-A1041',
      customer_id: 'cust-1', project_id: 'prj-aurum-crest', partner_id: 'pt-ananya', agency_id: 'ag-horizon',
      mandate_version_id: 'mv-aurum-v1', route: 'PLATFORM_MEDIATED',
      snapshot_rate_type: 'PERCENTAGE', snapshot_rate_value: '3.00', snapshot_basis: 'BOOKING_VALUE',
      snapshot_partner_share_pct: '90.00', snapshot_platform_fee_pct: '10.00', snapshot_trigger_code: 'BOOKING',
      submitted_at: daysAgo(42), protection_expires_at: daysAhead(48), status: 'BOOKED',
      budget_estimate: '₹4.5 Cr', unit_interest: '3 BHK + Study, Tower A',
    },
    {
      _id: 'ld-2', lead_id: 'ld-2', lead_ref: 'PNX-26-A1088',
      customer_id: 'cust-1', project_id: 'prj-veritas-axis', partner_id: 'pt-ananya', agency_id: 'ag-horizon',
      mandate_version_id: 'mv-axis-v1', route: 'PLATFORM_MEDIATED',
      snapshot_rate_type: 'PERCENTAGE', snapshot_rate_value: '4.00', snapshot_basis: 'AMOUNT_COLLECTED',
      snapshot_partner_share_pct: '88.00', snapshot_platform_fee_pct: '12.00', snapshot_trigger_code: 'COLLECTION_THRESHOLD',
      submitted_at: daysAgo(29), protection_expires_at: daysAhead(91), status: 'BOOKED',
      budget_estimate: '₹2.8 Cr', unit_interest: 'Office Suite, 2,200 sq ft',
    },
    {
      _id: 'ld-3', lead_id: 'ld-3', lead_ref: 'PNX-26-B2012',
      customer_id: 'cust-1', project_id: 'prj-aurum-crest', partner_id: 'pt-rohan', agency_id: 'ag-horizon',
      mandate_version_id: 'mv-aurum-v2', route: 'PLATFORM_MEDIATED',
      snapshot_rate_type: 'PERCENTAGE', snapshot_rate_value: '3.50', snapshot_basis: 'BOOKING_VALUE',
      snapshot_partner_share_pct: '90.00', snapshot_platform_fee_pct: '10.00', snapshot_trigger_code: 'COLLECTION_THRESHOLD',
      submitted_at: daysAgo(12), protection_expires_at: daysAhead(78), status: 'DUPLICATE_REVIEW',
      budget_estimate: '₹4.6 Cr', unit_interest: '3 BHK + Study, Tower B',
    },
    {
      _id: 'ld-4', lead_id: 'ld-4', lead_ref: 'PNX-26-C3090',
      customer_id: 'cust-2', project_id: 'prj-veritas-canopy', partner_id: 'pt-rohan', agency_id: null,
      mandate_version_id: 'mv-canopy-v1', route: 'PLATFORM_MEDIATED',
      snapshot_rate_type: 'PERCENTAGE', snapshot_rate_value: '2.75', snapshot_basis: 'BOOKING_VALUE',
      snapshot_partner_share_pct: '90.00', snapshot_platform_fee_pct: '10.00', snapshot_trigger_code: 'BOOKING',
      submitted_at: daysAgo(18), protection_expires_at: daysAhead(72), status: 'VISIT_SCHEDULED',
      budget_estimate: '₹2.1 Cr', unit_interest: '3 BHK Parkview',
    },
    {
      _id: 'ld-5', lead_id: 'ld-5', lead_ref: 'PNX-26-D4102',
      customer_id: 'cust-3', project_id: 'prj-sahyadri-grove', partner_id: 'pt-vikram', agency_id: 'ag-deccan',
      mandate_version_id: 'mv-sahyadri-v1', route: 'DIRECT_BUILDER',
      snapshot_rate_type: 'FIXED', snapshot_rate_value: '850000.00', snapshot_basis: 'UNIT',
      snapshot_partner_share_pct: '92.00', snapshot_platform_fee_pct: '8.00', snapshot_trigger_code: 'REGISTRATION',
      submitted_at: daysAgo(8), protection_expires_at: daysAhead(52), status: 'ACCEPTED',
      budget_estimate: '₹4.2 Cr', unit_interest: 'Courtyard Villa #14',
    },
    {
      _id: 'ld-6', lead_id: 'ld-6', lead_ref: 'PNX-26-E5119',
      customer_id: 'cust-4', project_id: 'prj-aurum-crest', partner_id: 'pt-ananya', agency_id: 'ag-horizon',
      mandate_version_id: 'mv-aurum-v2', route: 'PLATFORM_MEDIATED',
      snapshot_rate_type: 'PERCENTAGE', snapshot_rate_value: '3.50', snapshot_basis: 'BOOKING_VALUE',
      snapshot_partner_share_pct: '90.00', snapshot_platform_fee_pct: '10.00', snapshot_trigger_code: 'COLLECTION_THRESHOLD',
      submitted_at: daysAgo(4), protection_expires_at: daysAhead(86), status: 'SUBMITTED',
      budget_estimate: '₹7.2 Cr', unit_interest: '4 BHK Penthouse',
    },
  ];

  const customer_consents = [
    { _id: id(), consent_id: id(), customer_id: 'cust-1', lead_id: 'ld-1', purpose: 'PROJECT_ENQUIRY_CONTACT', notice_version: 'DPDP-2026.2', status: 'GRANTED', captured_at: daysAgo(42), source: 'PARTNER_PORTAL' },
    { _id: id(), consent_id: id(), customer_id: 'cust-1', lead_id: 'ld-2', purpose: 'PROJECT_ENQUIRY_CONTACT', notice_version: 'DPDP-2026.2', status: 'GRANTED', captured_at: daysAgo(29), source: 'PARTNER_PORTAL' },
    { _id: id(), consent_id: id(), customer_id: 'cust-1', lead_id: 'ld-3', purpose: 'PROJECT_ENQUIRY_CONTACT', notice_version: 'DPDP-2026.2', status: 'GRANTED', captured_at: daysAgo(12), source: 'PARTNER_PORTAL' },
    { _id: id(), consent_id: id(), customer_id: 'cust-2', lead_id: 'ld-4', purpose: 'PROJECT_ENQUIRY_CONTACT', notice_version: 'DPDP-2026.2', status: 'GRANTED', captured_at: daysAgo(18), source: 'PARTNER_PORTAL' },
    { _id: id(), consent_id: id(), customer_id: 'cust-3', lead_id: 'ld-5', purpose: 'PROJECT_ENQUIRY_CONTACT', notice_version: 'DPDP-2026.2', status: 'GRANTED', captured_at: daysAgo(8), source: 'PARTNER_PORTAL' },
    { _id: id(), consent_id: id(), customer_id: 'cust-4', lead_id: 'ld-6', purpose: 'PROJECT_ENQUIRY_CONTACT', notice_version: 'DPDP-2026.2', status: 'GRANTED', captured_at: daysAgo(4), source: 'PARTNER_PORTAL' },
  ];

  const lead_events = [
    { _id: id(), event_id: id(), lead_id: 'ld-1', actor_user_id: uPartner1, event_type: 'CREATED', from_status: null, to_status: 'SUBMITTED', note: 'Lead submitted with locked mandate mv-aurum-v1 (3.00%).', created_at: daysAgo(42) },
    { _id: id(), event_id: id(), lead_id: 'ld-1', actor_user_id: uBuilder1, event_type: 'STATUS_CHANGE', from_status: 'SUBMITTED', to_status: 'ACCEPTED', note: 'Verified client availability; no prior direct walk-in.', created_at: daysAgo(40) },
    { _id: id(), event_id: id(), lead_id: 'ld-1', actor_user_id: uBuilder1, event_type: 'BOOKED', from_status: 'ACCEPTED', to_status: 'BOOKED', note: 'Unit A-1402 booked at ₹4.60 Cr.', created_at: daysAgo(28) },
    { _id: id(), event_id: id(), lead_id: 'ld-2', actor_user_id: uPartner1, event_type: 'CREATED', from_status: null, to_status: 'SUBMITTED', note: 'Same customer enquiring for Noida commercial project (permitted).', created_at: daysAgo(29) },
    { _id: id(), event_id: id(), lead_id: 'ld-2', actor_user_id: uBuilder2, event_type: 'BOOKED', from_status: 'ACCEPTED', to_status: 'BOOKED', note: 'Suite T2-804 confirmed at ₹2.80 Cr.', created_at: daysAgo(14) },
    { _id: id(), event_id: id(), lead_id: 'ld-3', actor_user_id: uPartner2, event_type: 'DUPLICATE_FLAGGED', from_status: null, to_status: 'DUPLICATE_REVIEW', note: 'Matched protected lead PNX-26-A1041 on Aurum Crest within 90-day window.', created_at: daysAgo(12) },
    { _id: id(), event_id: id(), lead_id: 'ld-4', actor_user_id: uPartner2, event_type: 'VISIT_SCHEDULED', from_status: 'ACCEPTED', to_status: 'VISIT_SCHEDULED', note: 'Weekend family walkthrough booked at Whitefield experience center.', created_at: daysAgo(10) },
  ];

  const duplicate_cases = [
    {
      _id: 'dup-1', duplicate_case_id: 'dup-1', lead_id: 'ld-3', matched_lead_id: 'ld-1',
      reason_code: 'SAME_MOBILE_PROJECT_WINDOW', resolution: 'OPEN',
      resolution_note: '', resolved_by: null, created_at: daysAgo(12), resolved_at: null,
    },
  ];

  const site_visits = [
    { _id: 'vst-1', visit_id: 'vst-1', lead_id: 'ld-1', scheduled_at: daysAgo(35), status: 'COMPLETED', builder_contact_user_id: uBuilder1, outcome: 'Shortlisted 3 BHK corner stack on 14th floor.' },
    { _id: 'vst-2', visit_id: 'vst-2', lead_id: 'ld-4', scheduled_at: daysAhead(2), status: 'SCHEDULED', builder_contact_user_id: uBuilder2, outcome: '' },
  ];

  const bookings = [
    { _id: 'bk-1', booking_id: 'bk-1', lead_id: 'ld-1', project_id: 'prj-aurum-crest', unit_ref: 'A-1402', booking_ref: 'AUR-BK-2026-0412', area_sqyd: '272.22', booked_at: daysAgo(28), sale_value: '46000000.00', currency: 'INR', status: 'CONFIRMED' },
    { _id: 'bk-2', booking_id: 'bk-2', lead_id: 'ld-2', project_id: 'prj-veritas-axis', unit_ref: 'T2-804', booking_ref: 'VER-BK-2026-0819', area_sqyd: '244.44', booked_at: daysAgo(14), sale_value: '28000000.00', currency: 'INR', status: 'CONFIRMED' },
  ];

  const booking_milestones = [
    { _id: id(), milestone_id: id(), booking_id: 'bk-1', milestone_type: 'BOOKING_TOKEN', amount: '1000000.00', due_at: daysAgo(28), received_at: daysAgo(28), evidence_key: 'receipts/bk1_token.pdf' },
    { _id: id(), milestone_id: id(), booking_id: 'bk-1', milestone_type: 'ALLOTMENT_10PCT', amount: '4600000.00', due_at: daysAgo(18), received_at: daysAgo(17), evidence_key: 'receipts/bk1_allotment.pdf' },
    { _id: id(), milestone_id: id(), booking_id: 'bk-2', milestone_type: 'BOOKING_TOKEN', amount: '1500000.00', due_at: daysAgo(14), received_at: daysAgo(13), evidence_key: 'receipts/bk2_token.pdf' },
    { _id: id(), milestone_id: id(), booking_id: 'bk-2', milestone_type: 'AGREEMENT_20PCT', amount: '5600000.00', due_at: daysAhead(16), received_at: null, evidence_key: '' },
  ];

  // Exact BigInt calculations locked to each lead's mandate version (mv-aurum-v1 = 3.00%, NOT latest v2 = 3.50%!)
  const calc1 = calculateCommissionSnapshot({
    rate_type: 'PERCENTAGE',
    rate_value: '3.00',
    calculation_basis: 'BOOKING_VALUE',
    partner_share_pct: '90.00',
    platform_fee_pct: '10.00',
    eligible_base: '46000000.00',
    tds_pct: '5.00',
  });

  const calc2 = calculateCommissionSnapshot({
    rate_type: 'PERCENTAGE',
    rate_value: '4.00',
    calculation_basis: 'AMOUNT_COLLECTED',
    partner_share_pct: '88.00',
    platform_fee_pct: '12.00',
    eligible_base: '28000000.00',
    tds_pct: '5.00',
  });

  const commission_records = [
    {
      _id: 'com-1', commission_id: 'com-1', booking_id: 'bk-1', mandate_version_id: 'mv-aurum-v1',
      eligible_base: calc1.eligible_base, gross_commission: calc1.gross_commission,
      partner_amount: calc1.partner_amount, platform_amount: calc1.platform_amount,
      currency: 'INR', rounding_rule: calc1.rounding_rule, status: 'RECEIPT_VERIFIED', created_at: daysAgo(27),
    },
    {
      _id: 'com-2', commission_id: 'com-2', booking_id: 'bk-2', mandate_version_id: 'mv-axis-v1',
      eligible_base: calc2.eligible_base, gross_commission: calc2.gross_commission,
      partner_amount: calc2.partner_amount, platform_amount: calc2.platform_amount,
      currency: 'INR', rounding_rule: calc2.rounding_rule, status: 'CONFIRMED', created_at: daysAgo(12),
    },
  ];

  const builder_commission_statements = [
    { _id: 'stm-1', statement_id: 'stm-1', builder_id: 'bd-aurum', commission_id: 'com-1', statement_ref: 'AUR-STMT-2026-091', confirmed_amount: '1380000.00', submitted_at: daysAgo(21), status: 'MATCHED' },
    { _id: 'stm-2', statement_id: 'stm-2', builder_id: 'bd-veritas', commission_id: 'com-2', statement_ref: 'VER-STMT-2026-044', confirmed_amount: '1120000.00', submitted_at: daysAgo(8), status: 'SUBMITTED' },
  ];

  const builder_receipts = [
    { _id: 'rcp-1', receipt_id: 'rcp-1', builder_id: 'bd-aurum', commission_id: 'com-1', amount_received: '1380000.00', received_at: daysAgo(15), bank_reference: 'UTR-HDFC2026121200918', evidence_key: 'bank/aurum_utr_0918.pdf', verification_status: 'VERIFIED' },
  ];

  const partner_payables = [
    { _id: 'pay-1', payable_id: 'pay-1', commission_id: 'com-1', partner_id: 'pt-ananya', amount_due: calc1.partner_amount, tax_withheld: calc1.tds_withheld, net_amount: calc1.net_partner_payable, status: 'PARTIALLY_PAID', created_at: daysAgo(14) },
  ];

  const payout_batches = [
    { _id: 'bat-1', batch_id: 'bat-1', batch_ref: 'BATCH-2026-W50', created_by: uOps1, status: 'EXECUTED', created_at: daysAgo(10), approved_at: daysAgo(9) },
  ];

  const payout_transactions = [
    { _id: 'txn-1', payout_id: 'txn-1', batch_id: 'bat-1', payable_id: 'pay-1', amount: '600000.00', payment_reference: 'IMPS-PNX-20261218-001', paid_at: daysAgo(8), status: 'SETTLED' },
  ];

  const commission_adjustments = [
    { _id: id(), adjustment_id: id(), commission_id: 'com-1', type: 'CORRECTION', amount: '0.00', reason: 'Confirmed locked mandate v1 (3.00%) applies — booking predates v2 (3.50%) effective date.', approved_by: uOps1, created_at: daysAgo(14) },
  ];

  const support_tickets = [
    { _id: 'tkt-1', ticket_id: 'tkt-1', raised_by: uPartner2, lead_id: 'ld-3', commission_id: null, category: 'DUPLICATE_DISPUTE', subject: 'Client requested Tower B option directly with Rohan Kapoor Advisory', status: 'IN_REVIEW', assigned_to: uOps1, created_at: daysAgo(11) },
    { _id: 'tkt-2', ticket_id: 'tkt-2', raised_by: uPartner3, lead_id: null, commission_id: null, category: 'KYC_VERIFICATION', subject: 'Uploaded Karnataka RERA renewal receipt for approval', status: 'OPEN', assigned_to: uOps1, created_at: daysAgo(5) },
  ];

  const notifications = [
    { _id: id(), notification_id: id(), user_id: uPartner1, channel: 'EMAIL', template_code: 'PAYOUT_PARTIAL_SETTLED', summary: 'Partial payout ₹6,00,000.00 settled under IMPS-PNX-20261218-001', status: 'SENT', sent_at: daysAgo(8) },
    { _id: id(), notification_id: id(), user_id: uPartner2, channel: 'WHATSAPP', template_code: 'LEAD_DUPLICATE_FLAGGED', summary: 'Lead PNX-26-B2012 placed in duplicate review queue', status: 'SENT', sent_at: daysAgo(12) },
  ];

  const audit_logs = [
    { _id: id(), audit_id: id(), actor_user_id: uOps1, entity_type: 'mandate_versions', entity_id: 'mv-aurum-v2', action: 'VERSION_ACTIVATED', before_json: { version_no: 1, rate_value: '3.00', status: 'ACTIVE' }, after_json: { version_no: 2, rate_value: '3.50', status: 'ACTIVE' }, created_at: daysAgo(25) },
    { _id: id(), audit_id: id(), actor_user_id: uBuilder1, entity_type: 'bookings', entity_id: 'bk-1', action: 'BOOKING_CONFIRMED', before_json: null, after_json: { booking_ref: 'AUR-BK-2026-0412', sale_value: '46000000.00', mandate_version_id: 'mv-aurum-v1' }, created_at: daysAgo(28) },
    { _id: id(), audit_id: id(), actor_user_id: uOps1, entity_type: 'builder_receipts', entity_id: 'rcp-1', action: 'RECEIPT_VERIFIED', before_json: null, after_json: { bank_reference: 'UTR-HDFC2026121200918', amount_received: '1380000.00' }, created_at: daysAgo(15) },
    { _id: id(), audit_id: id(), actor_user_id: uOps1, entity_type: 'payout_transactions', entity_id: 'txn-1', action: 'PARTIAL_PAYOUT_SETTLED', before_json: { payable_status: 'APPROVED' }, after_json: { payout_amount: '600000.00', payable_status: 'PARTIALLY_PAID' }, created_at: daysAgo(8) },
  ];

  const platform_settings = [
    {
      _id: 'global',
      setting_key: 'global',
      show_live_ledger: true,
      tier_program: DEFAULT_TIER_PROGRAM,
      referral_program: DEFAULT_REFERRAL_PROGRAM,
      updated_by: null,
      updated_at: new Date().toISOString(),
    },
  ];

  return {
    users,
    roles,
    user_roles,
    partner_profiles,
    agencies,
    agency_members,
    builders,
    builder_members,
    projects,
    plot_units,
    tower_units,
    project_documents,
    project_media,
    inventory_snapshots,
    builder_agreements,
    commission_mandates,
    mandate_versions,
    customers,
    customer_consents,
    leads,
    lead_events,
    duplicate_cases,
    site_visits,
    bookings,
    booking_consent_requests: [],
    booking_milestones,
    commission_records,
    builder_commission_statements,
    builder_receipts,
    partner_payables,
    payout_batches,
    payout_transactions,
    commission_adjustments,
    support_tickets,
    notifications,
    audit_logs,
    platform_settings,
    registration_otps: [],
    builder_managers: [],
    project_change_requests: [],
  };
}
