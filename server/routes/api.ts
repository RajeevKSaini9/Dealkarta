import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  ERD_ENTITIES,
  ERD_RELATIONSHIPS,
  MERMAID_ERD,
  SERVICE_BOUNDARIES,
} from '../db/erdMetadata.js';
import {
  DEFAULT_POLICIES,
  DEFAULT_REFERRAL_PROGRAM,
  DEFAULT_TIER_PROGRAM,
  type PolicyEntry,
} from '../db/seedData.js';
import { appendDoc, getDb, getPersistenceMode, removeDoc, saveCollections, updateDoc } from '../db/store.js';
import { getOrCreateFirebaseUser } from '../../src/db/users.ts';
import { requireFirebaseAuth, type FirebaseAuthRequest } from '../../src/middleware/auth.ts';
import {
  addDec,
  calculateCommissionSnapshot,
  compareDec,
  formatDecimal,
  mulDec,
  parseDecimal,
  pctOf,
  subDec,
  sumDec,
} from '../utils/money.js';
import {
  isSmtpConfigured,
  sendBookingConsentEmail,
  sendPasswordResetEmail,
  sendSignupOtpEmail,
} from '../utils/mailer.js';
import {
  ALL_PERMISSIONS,
  attachOptionalAuth,
  generateRef,
  hashPassword,
  isSafeMediaUrl,
  normalizeEmail,
  normalizeMobile,
  requireAuth,
  requireMaster,
  safeCompareString,
  signSessionToken,
  verifyPassword,
  type AuthedRequest,
  type PermissionKey,
  type RoleCode,
} from '../utils/security.js';
import {
  readUploadedFile,
  storeUploadedFile,
  uploadedFileExists,
} from '../utils/storage.js';
import type { NextFunction } from 'express';

export const apiRouter = Router();

const PUBLIC_CONTACT_EMAIL = 'info@dealkarta.com';
const MASTER_LOGIN_EMAIL = 'dealkartaofficial@gmail.com';

const ALLOWED_UPLOAD_MIMES: Record<string, { ext: string; maxBytes: number; kind: 'PHOTO' | 'BROCHURE' }> = {
  'image/jpeg': { ext: '.jpg', maxBytes: 8 * 1024 * 1024, kind: 'PHOTO' },
  'image/png': { ext: '.png', maxBytes: 8 * 1024 * 1024, kind: 'PHOTO' },
  'image/webp': { ext: '.webp', maxBytes: 8 * 1024 * 1024, kind: 'PHOTO' },
  'application/pdf': { ext: '.pdf', maxBytes: 10 * 1024 * 1024, kind: 'BROCHURE' },
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

function hasValidMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-';
  }
  return false;
}

const approvalChecklistSchema = z.object({
  agreement_signed: z.boolean().default(false),
  brochure_uploaded: z.boolean().default(false),
  payment_done: z.boolean().default(false),
});

function isProjectPubliclyLive(project: Record<string, any>, db = getDb()): boolean {
  if (!project || project.status !== 'ACTIVE') return false;
  const builder = db.builders.find((b) => b.builder_id === project.builder_id);
  return Boolean(builder && builder.verification_status === 'VERIFIED');
}

const decimalString = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Must be a valid non-negative decimal string');

function getUserRoles(userId: string): RoleCode[] {
  const db = getDb();
  const roles = db.user_roles
    .filter((ur) => ur.user_id === userId)
    .map((ur) => ur.role_code as RoleCode);
  return Array.from(new Set(roles));
}

function getPartnerIdForUser(userId: string): string | null {
  const db = getDb();
  return db.partner_profiles.find((p) => p.user_id === userId)?.partner_id ?? null;
}

function getAgencyIdsForUser(userId: string): string[] {
  const db = getDb();
  return db.agency_members
    .filter((m) => m.user_id === userId && m.status === 'ACTIVE')
    .map((m) => m.agency_id);
}

function getBuilderIdsForUser(userId: string): string[] {
  const db = getDb();
  return db.builder_members
    .filter((m) => m.user_id === userId && m.status === 'ACTIVE')
    .map((m) => m.builder_id);
}

function getUserPermissions(userId: string): PermissionKey[] {
  const db = getDb();
  const roles = getUserRoles(userId);
  if (roles.includes('MASTER')) return [...ALL_PERMISSIONS];
  const user = db.users.find((u) => u.user_id === userId);
  const raw = Array.isArray(user?.permissions) ? user.permissions : [];
  return raw.filter((p): p is PermissionKey =>
    (ALL_PERMISSIONS as readonly string[]).includes(p)
  );
}

function userHasPermission(userId: string, perm: PermissionKey): boolean {
  const roles = getUserRoles(userId);
  if (roles.includes('MASTER')) return true;
  if (roles.includes('ADMIN')) {
    return getUserPermissions(userId).includes(perm);
  }
  return false;
}

function requirePerm(perm: PermissionKey, ...fallbackRoles: RoleCode[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const liveRoles = getUserRoles(req.auth.user_id);
    if (liveRoles.includes('MASTER')) {
      next();
      return;
    }
    if (liveRoles.includes('ADMIN') && userHasPermission(req.auth.user_id, perm)) {
      next();
      return;
    }
    if (fallbackRoles.length > 0 && liveRoles.some((r) => fallbackRoles.includes(r))) {
      next();
      return;
    }
    res.status(403).json({
      error: `Permission "${perm}" has not been assigned to your account by the Master administrator.`,
    });
  };
}

function getGlobalSettings() {
  const db = getDb();
  const row = (db.platform_settings || []).find((s) => s.setting_key === 'global');
  return {
    show_live_ledger: row ? Boolean(row.show_live_ledger) : true,
    tier_program: row?.tier_program ? row.tier_program : DEFAULT_TIER_PROGRAM,
    referral_program: row?.referral_program ? row.referral_program : DEFAULT_REFERRAL_PROGRAM,
    policies: Array.isArray(row?.policies) ? (row.policies as PolicyEntry[]) : null,
    contact_email: PUBLIC_CONTACT_EMAIL,
    updated_by: row?.updated_by ?? null,
    updated_at: row?.updated_at ?? null,
  };
}

function getPolicies(): PolicyEntry[] {
  const saved = getGlobalSettings().policies;
  const savedMap = new Map<string, PolicyEntry>();
  if (Array.isArray(saved)) {
    for (const item of saved) {
      if (item && typeof item.slug === 'string') {
        savedMap.set(item.slug, item);
      }
    }
  }
  return DEFAULT_POLICIES.map((def) => {
    const override = savedMap.get(def.slug);
    if (!override) return { ...def };
    return {
      slug: def.slug,
      label: def.label,
      title: typeof override.title === 'string' && override.title.trim() ? override.title.trim() : def.title,
      content: typeof override.content === 'string' && override.content.trim() ? override.content : def.content,
      updated_at: override.updated_at || null,
      updated_by: override.updated_by || null,
    };
  });
}

function getTierProgram() {
  const raw = getGlobalSettings().tier_program;
  if (!raw || !Array.isArray(raw.tiers)) return DEFAULT_TIER_PROGRAM;
  return {
    enabled: Boolean(raw.enabled),
    tiers: [...raw.tiers].sort((a: any, b: any) => Number(a.min_bookings) - Number(b.min_bookings)),
  };
}

function getReferralProgram() {
  const raw = getGlobalSettings().referral_program;
  if (!raw || typeof raw !== 'object') return DEFAULT_REFERRAL_PROGRAM;
  return {
    enabled: Boolean(raw.enabled),
    reward_type: (['CASH', 'TOUR', 'PERK'].includes(raw.reward_type) ? raw.reward_type : 'CASH') as
      | 'CASH'
      | 'TOUR'
      | 'PERK',
    reward_amount: raw.reward_amount ? String(raw.reward_amount) : '0.00',
    reward_title: raw.reward_title ? String(raw.reward_title) : DEFAULT_REFERRAL_PROGRAM.reward_title,
    reward_details: raw.reward_details ? String(raw.reward_details) : '',
  };
}

function getPartnerReferralCode(partner: Record<string, any>): string {
  if (partner.referral_code) return String(partner.referral_code).toUpperCase();
  const clean = String(partner.partner_id || 'DK')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-6)
    .toUpperCase();
  return `DK-${clean || 'PARTNER'}`;
}

function generateUniqueReferralCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `DK-${suffix}`;
}

function getPartnerConfirmedBookings(partnerId: string): number {
  const db = getDb();
  const partnerLeadIds = new Set(
    db.leads.filter((l) => l.partner_id === partnerId).map((l) => l.lead_id)
  );
  return db.bookings.filter(
    (b) => partnerLeadIds.has(b.lead_id) && b.status !== 'CANCELLED'
  ).length;
}

function resolvePartnerTier(bookingsCount: number, program = getTierProgram()) {
  if (!program.enabled) return { current: null, next: null, remaining: 0 };
  const activeTiers = program.tiers
    .filter((t: any) => t.active !== false)
    .sort((a: any, b: any) => Number(a.min_bookings) - Number(b.min_bookings));
  let current = activeTiers[0] || null;
  let next = null;
  for (const t of activeTiers) {
    if (bookingsCount >= Number(t.min_bookings)) {
      current = t;
    } else if (!next) {
      next = t;
    }
  }
  const remaining = next ? Math.max(0, Number(next.min_bookings) - bookingsCount) : 0;
  return { current, next, remaining };
}

function redactMandateVersion(mv: Record<string, any> | null, includeRates: boolean) {
  if (!mv) return null;
  if (includeRates) return mv;
  return {
    ...mv,
    rate_value: null,
    partner_share_pct: null,
    platform_fee_pct: null,
    tds_pct: null,
  };
}

function redactSnapshot(s: Record<string, any> | null, includeRates: boolean) {
  if (!s) return null;
  if (includeRates) return s;
  return {
    ...s,
    price_from: null,
    price_to: null,
  };
}

function sanitizeUser(u: Record<string, any>) {
  const roles = getUserRoles(u.user_id);
  const isMaster = roles.includes('MASTER');
  return {
    user_id: u.user_id,
    email: u.email,
    mobile: u.mobile || null,
    full_name: u.full_name,
    status: u.status,
    roles,
    permissions: getUserPermissions(u.user_id),
    is_master: isMaster,
    partner_id: getPartnerIdForUser(u.user_id),
    agency_ids: getAgencyIdsForUser(u.user_id),
    builder_ids: getBuilderIdsForUser(u.user_id),
    created_at: u.created_at,
  };
}

function hasClaimedMaster(): boolean {
  const db = getDb();
  const masterRoleRows = db.user_roles.filter((r) => r.role_code === 'MASTER');
  const hasMasterWithPass = masterRoleRows.some((mr) => {
    const user = db.users.find((u) => u.user_id === mr.user_id);
    return Boolean(user?.password_hash);
  });
  if (hasMasterWithPass) return true;
  // Treat a previously claimed legacy ADMIN (with password_hash) as claimed
  const legacyAdmins = db.user_roles.filter((r) => r.role_code === 'ADMIN');
  return legacyAdmins.some((ar) => {
    const user = db.users.find((u) => u.user_id === ar.user_id);
    return Boolean(user?.password_hash);
  });
}

async function ensureLegacyAdminPromoted(userId: string): Promise<void> {
  const db = getDb();
  const anyMaster = db.user_roles.some((r) => r.role_code === 'MASTER');
  if (anyMaster) return;
  const isLegacyAdmin = db.user_roles.some(
    (r) => r.user_id === userId && r.role_code === 'ADMIN'
  );
  if (!isLegacyAdmin) return;
  await appendDoc('user_roles', {
    _id: crypto.randomUUID(),
    user_role_id: crypto.randomUUID(),
    user_id: userId,
    role_id: 'role-master',
    role_code: 'MASTER',
    scope_type: 'PLATFORM',
    scope_id: null,
  });
  await updateDoc('users', (u) => u.user_id === userId, (u) => ({
    ...u,
    permissions: [...ALL_PERMISSIONS],
  }));
}

async function writeAudit(
  actor_user_id: string,
  entity_type: string,
  entity_id: string,
  action: string,
  before_json: unknown,
  after_json: unknown
) {
  await appendDoc('audit_logs', {
    _id: crypto.randomUUID(),
    audit_id: crypto.randomUUID(),
    actor_user_id,
    entity_type,
    entity_id,
    action,
    before_json,
    after_json,
    created_at: new Date().toISOString(),
  });
}

function isSnapshotStale(asOfIso: string): boolean {
  const ageMs = Date.now() - new Date(asOfIso).getTime();
  return ageMs > env.staleInventoryDays * 86_400_000;
}

function hydrateProjectCard(project: Record<string, any>, includeRates = true) {
  const db = getDb();
  const builder = db.builders.find((b) => b.builder_id === project.builder_id);
  const snapshots = db.inventory_snapshots
    .filter((s) => s.project_id === project.project_id)
    .sort((a, b) => new Date(b.as_of_at).getTime() - new Date(a.as_of_at).getTime());
  const latestSnapshot = snapshots[0] || null;

  const mandates = db.commission_mandates.filter((m) => m.project_id === project.project_id);
  const activeMandate = mandates.find((m) => m.status === 'ACTIVE') || mandates[0] || null;
  const mandateVersions = activeMandate
    ? db.mandate_versions
        .filter((mv) => mv.mandate_id === activeMandate.mandate_id)
        .sort((a, b) => b.version_no - a.version_no)
    : [];
  const activeVersion = mandateVersions.find((mv) => mv.status === 'ACTIVE') || mandateVersions[0] || null;

  const documents = db.project_documents.filter((d) => d.project_id === project.project_id);
  const media = db.project_media.filter((m) => m.project_id === project.project_id);
  const leadCount = db.leads.filter((l) => l.project_id === project.project_id).length;
  const projectPlots =
    project.category === 'PLOTS'
      ? (db.plot_units || []).filter((pl) => pl.project_id === project.project_id)
      : [];
  const projectUnits =
    project.category !== 'PLOTS'
      ? (db.tower_units || []).filter((tu) => tu.project_id === project.project_id)
      : [];
  const resolvedBuildType =
    project.build_type ||
    (project.category === 'PLOTS'
      ? 'PLOTS'
      : project.category === 'VILLAS'
      ? 'LOW_RISE'
      : 'HIGH_RISE');

  const resolvedMrp = project.mrp_per_sqyd ?? project.price_per_sqyd ?? null;
  const resolvedFreelancerRate = project.freelancer_rate_per_sqyd ?? null;

  // Keep a "New Project" banner pop-up badge active for at least one full month (31 days) after approval/launch.
  const NEW_PROJECT_BANNER_DAYS = 31;
  const launchedAtRaw = project.announced_at || project.approved_at || project.created_at || null;
  const launchedMs = launchedAtRaw ? new Date(launchedAtRaw).getTime() : NaN;
  const newProjectUntilMs = Number.isFinite(launchedMs)
    ? launchedMs + NEW_PROJECT_BANNER_DAYS * 86_400_000
    : NaN;
  const isNewProject =
    project.status === 'ACTIVE' &&
    Number.isFinite(launchedMs) &&
    Number.isFinite(newProjectUntilMs) &&
    Date.now() <= newProjectUntilMs;

  return {
    ...project,
    build_type: resolvedBuildType,
    price_per_sqyd: includeRates ? resolvedMrp : null,
    mrp_per_sqyd: includeRates ? resolvedMrp : null,
    freelancer_rate_per_sqyd: includeRates ? resolvedFreelancerRate : null,
    commission_release_pct: Number(project.commission_release_pct ?? 25),
    is_new_project: isNewProject,
    new_project_since: isNewProject && launchedAtRaw ? new Date(launchedMs).toISOString() : null,
    new_project_until: isNewProject && Number.isFinite(newProjectUntilMs) ? new Date(newProjectUntilMs).toISOString() : null,
    announced_at: project.announced_at || null,
    approved_at: project.approved_at || null,
    created_at: project.created_at || null,
    builder_name: builder?.brand_name || 'Developer',
    builder_verification: builder?.verification_status || 'PENDING',
    rates_hidden: !includeRates,
    latest_inventory: latestSnapshot
      ? redactSnapshot(
          {
            ...latestSnapshot,
            is_stale: isSnapshotStale(latestSnapshot.as_of_at),
          },
          includeRates
        )
      : null,
    inventory_history_count: snapshots.length,
    active_mandate: activeMandate,
    active_mandate_version: redactMandateVersion(activeVersion, includeRates),
    mandate_version_count: mandateVersions.length,
    verified_doc_count: documents.filter((d) => d.status === 'VERIFIED').length,
    total_doc_count: documents.length,
    media_count: media.length,
    lead_count: leadCount,
    plot_count: projectPlots.length,
    available_plot_count: projectPlots.filter((pl) => pl.status === 'AVAILABLE').length,
    tower_unit_count: projectUnits.length,
    available_tower_unit_count: projectUnits.filter((tu) => tu.status === 'AVAILABLE').length,
  };
}

function handleZodError(err: unknown, res: Response) {
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: err.issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`).join('; '),
    });
    return true;
  }
  return false;
}

// ---------- AUTH & IDENTITY ----------

apiRouter.get('/auth/status', (_req, res) => {
  const claimed = hasClaimedMaster();
  res.json({
    db_mode: getPersistenceMode(),
    admin_env_configured: Boolean(env.adminBootstrapPasscode),
    admin_claimed: claimed,
    bootstrap_available: !env.adminBootstrapPasscode && !claimed,
    smtp_configured: isSmtpConfigured(),
  });
});

apiRouter.post('/auth/claim-admin', async (req, res) => {
  try {
    if (env.adminBootstrapPasscode) {
      res.status(403).json({
        error: 'Master passcode is configured via environment secret. Please sign in directly.',
      });
      return;
    }
    if (hasClaimedMaster()) {
      res.status(409).json({
        error: 'Master account has already been claimed. Please sign in.',
      });
      return;
    }

    const body = z
      .object({
        full_name: z.string().trim().min(2).max(100),
        email: z.string().trim().email().max(160),
        password: z.string().min(8).max(128),
      })
      .parse(req.body);

    const db = getDb();
    const email = normalizeEmail(body.email);
    const existing = db.users.find((u) => u.email === email);
    const userId = existing?.user_id || crypto.randomUUID();
    const passwordHash = hashPassword(body.password);

    if (existing) {
      await updateDoc('users', (u) => u.user_id === userId, (u) => ({
        ...u,
        full_name: body.full_name,
        password_hash: passwordHash,
        permissions: [...ALL_PERMISSIONS],
        status: 'ACTIVE',
      }));
    } else {
      await appendDoc('users', {
        _id: userId,
        user_id: userId,
        email,
        mobile: null,
        full_name: body.full_name,
        password_hash: passwordHash,
        permissions: [...ALL_PERMISSIONS],
        status: 'ACTIVE',
        created_at: new Date().toISOString(),
      });
    }

    for (const rc of ['MASTER', 'OPS', 'FINANCE'] as RoleCode[]) {
      const hasRole = db.user_roles.some((r) => r.user_id === userId && r.role_code === rc);
      if (!hasRole) {
        const roleObj = db.roles.find((r) => r.role_code === rc);
        await appendDoc('user_roles', {
          _id: crypto.randomUUID(),
          user_role_id: crypto.randomUUID(),
          user_id: userId,
          role_id: roleObj?.role_id || `role-${rc.toLowerCase()}`,
          role_code: rc,
          scope_type: 'PLATFORM',
          scope_id: null,
        });
      }
    }

    await writeAudit(userId, 'users', userId, 'MASTER_ACCOUNT_CLAIMED', null, { email });
    const roles = getUserRoles(userId);
    const token = signSessionToken(userId, email, roles);
    const userRecord = db.users.find((u) => u.user_id === userId)!;
    res.status(201).json({ token, user: sanitizeUser(userRecord) });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to claim Master account.' });
  }
});

function hashSignupOtp(otp: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${otp}`).digest('hex');
}

function verifySignupOtpHash(otp: string, salt: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashSignupOtp(otp, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

const SIGNUP_OTP_TTL_MS = 10 * 60_000;
const SIGNUP_OTP_RESEND_COOLDOWN_MS = 30_000;
const SIGNUP_OTP_MAX_ATTEMPTS = 5;

const requestOtpSchema = z.discriminatedUnion('account_role', [
  z.object({
    account_role: z.literal('PARTNER'),
    full_name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(160),
    mobile: z.string().trim().min(10).max(18),
    password: z.string().min(8).max(128),
    partner_type: z.enum(['FREELANCER', 'CONSULTANT', 'DEALER']).default('CONSULTANT'),
    display_name: z.string().trim().min(2).max(120).optional(),
    pan_ref: z.string().trim().max(40).optional(),
    gst_ref: z.string().trim().max(40).optional(),
    rera_ref: z.string().trim().max(80).optional(),
    referral_code: z.string().trim().max(24).optional(),
  }),
  z.object({
    account_role: z.literal('BUILDER'),
    full_name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(160),
    mobile: z.string().trim().min(10).max(18),
    password: z.string().min(8).max(128),
    brand_name: z.string().trim().min(2).max(120),
    legal_name: z.string().trim().min(2).max(160),
    registration_ref: z.string().trim().min(3).max(80),
    city: z.string().trim().min(2).max(80),
  }),
]);

// Step 1: Validate registration fields and email a 6-digit OTP. Account is NOT created until verified.
apiRouter.post('/auth/register/request-otp', async (req, res) => {
  try {
    const rawBody = {
      ...(req.body && typeof req.body === 'object' ? req.body : {}),
      account_role: req.body?.account_role === 'BUILDER' ? 'BUILDER' : 'PARTNER',
    };
    const body = requestOtpSchema.parse(rawBody);
    const db = getDb();
    const email = normalizeEmail(body.email);
    const mobile = normalizeMobile(body.mobile);

    if (db.users.some((u) => u.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    if (db.users.some((u) => u.mobile && normalizeMobile(u.mobile) === mobile)) {
      res.status(409).json({ error: 'An account with this mobile number already exists.' });
      return;
    }
    if (body.account_role === 'BUILDER') {
      const regRef = body.registration_ref.trim().toUpperCase();
      if (db.builders.some((b) => String(b.registration_ref || '').toUpperCase() === regRef)) {
        res.status(409).json({ error: 'A builder with this RERA / Registration reference already exists.' });
        return;
      }
    }

    const existingChallenge = (db.registration_otps || []).find((o) => o.email === email);
    if (existingChallenge?.last_sent_at) {
      const elapsed = Date.now() - new Date(existingChallenge.last_sent_at).getTime();
      if (elapsed < SIGNUP_OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((SIGNUP_OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
        res.status(429).json({ error: `Please wait ${waitSec}s before requesting another OTP.` });
        return;
      }
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashSignupOtp(otp, otpSalt);
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + SIGNUP_OTP_TTL_MS).toISOString();
    const passwordHash = hashPassword(body.password);

    const pendingPayload =
      body.account_role === 'BUILDER'
        ? {
            account_role: 'BUILDER' as const,
            full_name: body.full_name,
            email,
            mobile,
            password_hash: passwordHash,
            brand_name: body.brand_name,
            legal_name: body.legal_name,
            registration_ref: body.registration_ref.trim().toUpperCase(),
            city: body.city,
          }
        : {
            account_role: 'PARTNER' as const,
            full_name: body.full_name,
            email,
            mobile,
            password_hash: passwordHash,
            partner_type: body.partner_type,
            display_name: body.display_name || body.full_name,
            pan_ref: body.pan_ref ? body.pan_ref.toUpperCase() : null,
            gst_ref: body.gst_ref ? body.gst_ref.toUpperCase() : null,
            rera_ref: body.rera_ref || null,
            referral_code: (body.referral_code || '').trim().toUpperCase() || null,
          };

    const emailResult = await sendSignupOtpEmail({
      to: email,
      fullName: body.full_name,
      accountRole: body.account_role,
      otp,
      expiresAtIso,
    });

    await removeDoc('registration_otps', (o) => o.email === email);
    const otpId = crypto.randomUUID();
    await appendDoc('registration_otps', {
      _id: otpId,
      otp_id: otpId,
      email,
      account_role: body.account_role,
      otp_hash: otpHash,
      otp_salt: otpSalt,
      pending_payload: pendingPayload,
      attempts: 0,
      expires_at: expiresAtIso,
      last_sent_at: nowIso,
      email_delivery_mode: emailResult.mode,
      created_at: nowIso,
    });

    const showPreviewOtp =
      emailResult.mode === 'preview' && env.nodeEnv !== 'production' && !isSmtpConfigured();

    res.json({
      otp_sent: true,
      email,
      account_role: body.account_role,
      expires_at: expiresAtIso,
      email_delivered: emailResult.delivered,
      email_mode: emailResult.mode,
      email_error: emailResult.error || null,
      preview_otp: showPreviewOtp ? otp : null,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to send verification OTP.' });
  }
});

// Resend OTP for an existing pending registration challenge
apiRouter.post('/auth/register/resend-otp', async (req, res) => {
  try {
    const body = z.object({ email: z.string().trim().email().max(160) }).parse(req.body);
    const db = getDb();
    const email = normalizeEmail(body.email);
    const challenge = (db.registration_otps || []).find((o) => o.email === email);
    if (!challenge) {
      res.status(404).json({ error: 'No pending registration found for this email. Please start again.' });
      return;
    }

    const elapsed = Date.now() - new Date(challenge.last_sent_at || 0).getTime();
    if (elapsed < SIGNUP_OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((SIGNUP_OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      res.status(429).json({ error: `Please wait ${waitSec}s before resending OTP.` });
      return;
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashSignupOtp(otp, otpSalt);
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + SIGNUP_OTP_TTL_MS).toISOString();
    const accountRole: 'PARTNER' | 'BUILDER' =
      challenge.account_role === 'BUILDER' ? 'BUILDER' : 'PARTNER';

    const emailResult = await sendSignupOtpEmail({
      to: email,
      fullName: challenge.pending_payload?.full_name || 'User',
      accountRole,
      otp,
      expiresAtIso,
    });

    await updateDoc(
      'registration_otps',
      (o) => o.otp_id === challenge.otp_id,
      (o) => ({
        ...o,
        otp_hash: otpHash,
        otp_salt: otpSalt,
        attempts: 0,
        expires_at: expiresAtIso,
        last_sent_at: nowIso,
        email_delivery_mode: emailResult.mode,
      })
    );

    const showPreviewOtp =
      emailResult.mode === 'preview' && env.nodeEnv !== 'production' && !isSmtpConfigured();

    res.json({
      otp_sent: true,
      email,
      account_role: accountRole,
      expires_at: expiresAtIso,
      email_delivered: emailResult.delivered,
      email_mode: emailResult.mode,
      email_error: emailResult.error || null,
      preview_otp: showPreviewOtp ? otp : null,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to resend verification OTP.' });
  }
});

// Step 2: Verify the 6-digit OTP and only NOW create & activate the Partner or Builder account
apiRouter.post('/auth/register/verify-otp', async (req, res) => {
  try {
    const body = z
      .object({
        email: z.string().trim().email().max(160),
        otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit number.'),
      })
      .parse(req.body);

    const db = getDb();
    const email = normalizeEmail(body.email);
    const challenge = (db.registration_otps || []).find((o) => o.email === email);
    if (!challenge) {
      res.status(400).json({ error: 'No pending OTP found for this email. Please request a new OTP.' });
      return;
    }

    if (new Date(challenge.expires_at).getTime() < Date.now()) {
      await removeDoc('registration_otps', (o) => o.otp_id === challenge.otp_id);
      res.status(410).json({ error: 'This OTP has expired. Please request a new OTP.' });
      return;
    }

    if (Number(challenge.attempts || 0) >= SIGNUP_OTP_MAX_ATTEMPTS) {
      await removeDoc('registration_otps', (o) => o.otp_id === challenge.otp_id);
      res.status(429).json({ error: 'Too many invalid attempts. Please request a new OTP.' });
      return;
    }

    const ok = verifySignupOtpHash(body.otp, String(challenge.otp_salt), String(challenge.otp_hash));
    if (!ok) {
      const nextAttempts = Number(challenge.attempts || 0) + 1;
      if (nextAttempts >= SIGNUP_OTP_MAX_ATTEMPTS) {
        await removeDoc('registration_otps', (o) => o.otp_id === challenge.otp_id);
        res.status(429).json({ error: 'Too many invalid attempts. Please request a new OTP.' });
        return;
      }
      await updateDoc(
        'registration_otps',
        (o) => o.otp_id === challenge.otp_id,
        (o) => ({ ...o, attempts: nextAttempts })
      );
      const remaining = SIGNUP_OTP_MAX_ATTEMPTS - nextAttempts;
      res.status(400).json({ error: `Invalid OTP. ${remaining} attempt(s) remaining.` });
      return;
    }

    const p = challenge.pending_payload || {};
    if (db.users.some((u) => u.email === email)) {
      await removeDoc('registration_otps', (o) => o.otp_id === challenge.otp_id);
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    if (p.mobile && db.users.some((u) => u.mobile && normalizeMobile(u.mobile) === normalizeMobile(p.mobile))) {
      await removeDoc('registration_otps', (o) => o.otp_id === challenge.otp_id);
      res.status(409).json({ error: 'An account with this mobile number already exists.' });
      return;
    }
    if (
      challenge.account_role === 'BUILDER' &&
      db.builders.some((b) => String(b.registration_ref || '').toUpperCase() === String(p.registration_ref || '').toUpperCase())
    ) {
      await removeDoc('registration_otps', (o) => o.otp_id === challenge.otp_id);
      res.status(409).json({ error: 'A builder with this RERA / Registration reference already exists.' });
      return;
    }

    // Consume challenge atomically before creating the account
    await removeDoc('registration_otps', (o) => o.otp_id === challenge.otp_id);

    const nowIso = new Date().toISOString();
    const userId = crypto.randomUUID();
    await appendDoc('users', {
      _id: userId,
      user_id: userId,
      email,
      mobile: p.mobile || null,
      full_name: p.full_name,
      password_hash: p.password_hash,
      status: 'ACTIVE',
      email_verified: true,
      email_verified_at: nowIso,
      created_at: nowIso,
    });

    if (challenge.account_role === 'BUILDER') {
      const builderId = crypto.randomUUID();
      await appendDoc('user_roles', {
        _id: crypto.randomUUID(),
        user_role_id: crypto.randomUUID(),
        user_id: userId,
        role_id: 'role-builder',
        role_code: 'BUILDER',
        scope_type: 'BUILDER',
        scope_id: builderId,
      });
      await appendDoc('builders', {
        _id: builderId,
        builder_id: builderId,
        legal_name: p.legal_name,
        brand_name: p.brand_name,
        registration_ref: p.registration_ref,
        authorised_contact: p.full_name,
        contact_email: email,
        city: p.city,
        verification_status: 'PENDING',
        verification_checklist: null,
        created_at: nowIso,
      });
      await appendDoc('builder_members', {
        _id: crypto.randomUUID(),
        builder_member_id: crypto.randomUUID(),
        builder_id: builderId,
        user_id: userId,
        role: 'ADMIN',
        status: 'ACTIVE',
      });

      const staffUsers = db.users.filter((u) => {
        const uRoles = getUserRoles(u.user_id);
        return (
          uRoles.includes('MASTER') ||
          uRoles.includes('OPS') ||
          userHasPermission(u.user_id, 'manage_verifications')
        );
      });
      for (const staff of staffUsers) {
        await appendDoc('notifications', {
          _id: crypto.randomUUID(),
          notification_id: crypto.randomUUID(),
          user_id: staff.user_id,
          channel: 'EMAIL',
          template_code: 'BUILDER_REGISTERED',
          summary: `New email-verified builder "${p.brand_name}" (${p.city}) registered and awaits verification.`,
          status: 'SENT',
          sent_at: nowIso,
        });
      }

      await writeAudit(userId, 'builders', builderId, 'BUILDER_REGISTERED', null, {
        email,
        brand_name: p.brand_name,
        city: p.city,
        email_verified: true,
      });
    } else {
      const partnerId = crypto.randomUUID();
      const referralInput = String(p.referral_code || '').trim().toUpperCase();
      const referringPartner = referralInput
        ? db.partner_profiles.find((pr) => getPartnerReferralCode(pr) === referralInput)
        : null;
      const ownReferralCode = generateUniqueReferralCode();

      await appendDoc('user_roles', {
        _id: crypto.randomUUID(),
        user_role_id: crypto.randomUUID(),
        user_id: userId,
        role_id: 'role-partner',
        role_code: 'PARTNER',
        scope_type: 'PARTNER',
        scope_id: partnerId,
      });
      await appendDoc('partner_profiles', {
        _id: partnerId,
        partner_id: partnerId,
        user_id: userId,
        partner_type: p.partner_type || 'CONSULTANT',
        display_name: p.display_name || p.full_name,
        kyc_status: 'PENDING',
        pan_ref: p.pan_ref || null,
        gst_ref: p.gst_ref || null,
        rera_ref: p.rera_ref || null,
        referral_code: ownReferralCode,
        referred_by_partner_id: referringPartner?.partner_id || null,
        kyc_documents: [],
        created_at: nowIso,
      });

      if (referringPartner) {
        await appendDoc('notifications', {
          _id: crypto.randomUUID(),
          notification_id: crypto.randomUUID(),
          user_id: referringPartner.user_id,
          channel: 'EMAIL',
          template_code: 'REFERRAL_JOINED',
          summary: `${p.display_name || p.full_name} joined DealKarta using your referral code ${referralInput}.`,
          status: 'SENT',
          sent_at: nowIso,
        });
      }

      await writeAudit(userId, 'partner_profiles', partnerId, 'PARTNER_REGISTERED', null, {
        email,
        partner_type: p.partner_type || 'CONSULTANT',
        referred_by_partner_id: referringPartner?.partner_id || null,
        email_verified: true,
      });
    }

    const roles = getUserRoles(userId);
    const token = signSessionToken(userId, email, roles);
    const userRecord = db.users.find((u) => u.user_id === userId)!;
    res.status(201).json({
      token,
      user: sanitizeUser(userRecord),
      account_role: challenge.account_role,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'OTP verification failed.' });
  }
});

// Direct unverified registration is disabled so email OTP verification cannot be bypassed
apiRouter.post('/auth/register', (_req, res) => {
  res.status(400).json({
    error: 'Email OTP verification is required to create an account. Please verify your email OTP first.',
  });
});

apiRouter.post('/auth/login', async (req, res) => {
  try {
    const body = z
      .object({
        email: z.string().trim().email().max(160),
        password: z.string().min(1).max(128),
      })
      .parse(req.body);

    const db = getDb();
    const email = normalizeEmail(body.email);

    // Environment override for Master bootstrap passcode (always takes precedence)
    if (
      env.adminBootstrapPasscode &&
      safeCompareString(body.password, env.adminBootstrapPasscode) &&
      (email === MASTER_LOGIN_EMAIL || email.startsWith('admin@'))
    ) {
      let adminUser = db.users.find((u) => u.email === email);
      if (!adminUser) {
        const uid = crypto.randomUUID();
        adminUser = await appendDoc('users', {
          _id: uid,
          user_id: uid,
          email,
          mobile: null,
          full_name: 'DealKarta Master',
          password_hash: null,
          permissions: [...ALL_PERMISSIONS],
          status: 'ACTIVE',
          created_at: new Date().toISOString(),
        });
        for (const rc of ['MASTER', 'OPS', 'FINANCE'] as RoleCode[]) {
          await appendDoc('user_roles', {
            _id: crypto.randomUUID(),
            user_role_id: crypto.randomUUID(),
            user_id: uid,
            role_id: `role-${rc.toLowerCase()}`,
            role_code: rc,
            scope_type: 'PLATFORM',
            scope_id: null,
          });
        }
      }
      await ensureLegacyAdminPromoted(adminUser.user_id);
      const roles = getUserRoles(adminUser.user_id);
      const token = signSessionToken(adminUser.user_id, email, roles);
      res.json({ token, user: sanitizeUser(adminUser) });
      return;
    }

    const user = db.users.find((u) => u.email === email);
    if (!user || !verifyPassword(body.password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (user.status !== 'ACTIVE') {
      res.status(403).json({ error: 'Account is currently inactive or suspended.' });
      return;
    }

    await ensureLegacyAdminPromoted(user.user_id);
    const roles = getUserRoles(user.user_id);
    const token = signSessionToken(user.user_id, user.email, roles);
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Sign in failed.' });
  }
});

apiRouter.post('/auth/firebase', requireFirebaseAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const fbUser = req.firebaseUser!;
    const emailRaw = String(fbUser.email || '').trim();
    if (!emailRaw) {
      res.status(400).json({ error: 'Google account did not provide an email address.' });
      return;
    }
    const email = normalizeEmail(emailRaw);
    const displayName = String(fbUser.name || email.split('@')[0] || 'DealKarta Partner').trim();

    // Link/sync authenticated Firebase user atomically into PostgreSQL users table
    if (getPersistenceMode() === 'postgresql') {
      await getOrCreateFirebaseUser(fbUser.uid, email, displayName);
    }

    const db = getDb();
    let user = db.users.find((u) => u.email === email);

    if (user) {
      if (user.status !== 'ACTIVE') {
        res.status(403).json({ error: 'Account is currently inactive or suspended.' });
        return;
      }
      if (!user.firebase_uid) {
        user = (await updateDoc(
          'users',
          (u) => u.user_id === user!.user_id,
          (u) => ({ ...u, firebase_uid: fbUser.uid, email_verified: true })
        ))!;
      }
    } else {
      const nowIso = new Date().toISOString();
      const userId = crypto.randomUUID();
      const partnerId = crypto.randomUUID();
      const ownReferralCode = generateUniqueReferralCode();

      user = await appendDoc('users', {
        _id: userId,
        user_id: userId,
        firebase_uid: fbUser.uid,
        email,
        mobile: null,
        full_name: displayName,
        password_hash: null,
        permissions: [],
        status: 'ACTIVE',
        email_verified: true,
        created_at: nowIso,
      });

      await appendDoc('user_roles', {
        _id: crypto.randomUUID(),
        user_role_id: crypto.randomUUID(),
        user_id: userId,
        role_id: 'role-partner',
        role_code: 'PARTNER',
        scope_type: 'PARTNER',
        scope_id: partnerId,
      });

      await appendDoc('partner_profiles', {
        _id: partnerId,
        partner_id: partnerId,
        user_id: userId,
        partner_type: 'CONSULTANT',
        display_name: displayName,
        kyc_status: 'PENDING',
        pan_ref: null,
        gst_ref: null,
        rera_ref: null,
        referral_code: ownReferralCode,
        referred_by_partner_id: null,
        kyc_documents: [],
        created_at: nowIso,
      });

      await writeAudit(userId, 'partner_profiles', partnerId, 'PARTNER_REGISTERED_GOOGLE', null, {
        email,
        display_name: displayName,
      });
    }

    await ensureLegacyAdminPromoted(user.user_id);
    const roles = getUserRoles(user.user_id);
    const token = signSessionToken(user.user_id, user.email, roles);
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    console.error('[DealKarta] Firebase auth exchange failed:', err);
    res.status(500).json({ error: 'Google sign-in failed. Please try again.' });
  }
});

const PASSWORD_RESET_TTL_MS = 15 * 60_000;
const PASSWORD_RESET_COOLDOWN_MS = 30_000;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;

function hashResetSecret(secret: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${secret}`).digest('hex');
}

function verifyResetSecretHash(secret: string, salt: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashResetSecret(secret, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

apiRouter.post('/auth/forgot-password', async (req, res) => {
  const genericResponse = {
    sent: true,
    message:
      'If an active account exists for this email address, a password reset code and link have been sent.',
  };
  try {
    const body = z
      .object({
        email: z.string().trim().email().max(160),
      })
      .parse(req.body);

    const db = getDb();
    const email = normalizeEmail(body.email);
    const user = db.users.find((u) => u.email === email && u.status === 'ACTIVE');
    if (!user) {
      res.json(genericResponse);
      return;
    }

    if (user.reset_last_sent_at) {
      const elapsed = Date.now() - new Date(user.reset_last_sent_at).getTime();
      if (elapsed < PASSWORD_RESET_COOLDOWN_MS) {
        res.json(genericResponse);
        return;
      }
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const rawToken = crypto.randomBytes(32).toString('hex');
    const resetSalt = crypto.randomBytes(16).toString('hex');
    const codeHash = hashResetSecret(code, resetSalt);
    const tokenHash = hashResetSecret(rawToken, resetSalt);
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();
    const resetUrl = `${buildConsentBaseUrl(req)}/?reset_token=${rawToken}&reset_email=${encodeURIComponent(email)}`;

    await updateDoc(
      'users',
      (u) => u.user_id === user.user_id,
      (u) => ({
        ...u,
        reset_salt: resetSalt,
        reset_code_hash: codeHash,
        reset_token_hash: tokenHash,
        reset_expires_at: expiresAtIso,
        reset_last_sent_at: nowIso,
        reset_attempts: 0,
      })
    );

    const emailResult = await sendPasswordResetEmail({
      to: email,
      fullName: user.full_name || 'DealKarta User',
      code,
      resetUrl,
      expiresAtIso,
    });

    if (!emailResult.delivered && isSmtpConfigured()) {
      console.error('[DealKarta] Password reset SMTP delivery issue for user:', user.user_id);
    }

    res.json({
      ...genericResponse,
      email_delivered: emailResult.delivered,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Unable to process password reset request.' });
  }
});

apiRouter.post('/auth/reset-password', async (req, res) => {
  try {
    const body = z
      .object({
        email: z.string().trim().email().max(160),
        code: z.string().trim().regex(/^\d{6}$/).optional(),
        token: z.string().trim().min(32).max(128).optional(),
        new_password: z.string().min(8).max(128),
      })
      .refine((v) => Boolean(v.code || v.token), {
        message: 'Provide either the 6-digit reset code or reset link token.',
      })
      .parse(req.body);

    const db = getDb();
    const email = normalizeEmail(body.email);
    const user = db.users.find((u) => u.email === email && u.status === 'ACTIVE');
    if (
      !user ||
      !user.reset_salt ||
      !user.reset_expires_at ||
      (!user.reset_code_hash && !user.reset_token_hash)
    ) {
      res.status(400).json({ error: 'Invalid or expired reset code or link.' });
      return;
    }

    if (new Date(user.reset_expires_at).getTime() < Date.now()) {
      await updateDoc(
        'users',
        (u) => u.user_id === user.user_id,
        (u) => ({
          ...u,
          reset_salt: null,
          reset_code_hash: null,
          reset_token_hash: null,
          reset_expires_at: null,
          reset_attempts: 0,
        })
      );
      res.status(400).json({ error: 'This reset code or link has expired. Please request a new one.' });
      return;
    }

    const attempts = Number(user.reset_attempts || 0);
    if (attempts >= PASSWORD_RESET_MAX_ATTEMPTS) {
      await updateDoc(
        'users',
        (u) => u.user_id === user.user_id,
        (u) => ({
          ...u,
          reset_salt: null,
          reset_code_hash: null,
          reset_token_hash: null,
          reset_expires_at: null,
          reset_attempts: 0,
        })
      );
      res.status(429).json({ error: 'Too many invalid attempts. Please request a new reset email.' });
      return;
    }

    const codeMatches = Boolean(
      body.code &&
        user.reset_code_hash &&
        verifyResetSecretHash(body.code, String(user.reset_salt), String(user.reset_code_hash))
    );
    const tokenMatches = Boolean(
      body.token &&
        user.reset_token_hash &&
        verifyResetSecretHash(body.token, String(user.reset_salt), String(user.reset_token_hash))
    );

    if (!codeMatches && !tokenMatches) {
      await updateDoc(
        'users',
        (u) => u.user_id === user.user_id,
        (u) => ({ ...u, reset_attempts: attempts + 1 })
      );
      res.status(400).json({ error: 'Invalid or expired reset code or link.' });
      return;
    }

    await updateDoc(
      'users',
      (u) => u.user_id === user.user_id,
      (u) => ({
        ...u,
        password_hash: hashPassword(body.new_password),
        email_verified: true,
        reset_salt: null,
        reset_code_hash: null,
        reset_token_hash: null,
        reset_expires_at: null,
        reset_last_sent_at: null,
        reset_attempts: 0,
      })
    );

    await writeAudit(user.user_id, 'users', user.user_id, 'PASSWORD_RESET_COMPLETED', null, {
      method: tokenMatches ? 'EMAIL_LINK' : 'EMAIL_CODE',
    });

    res.json({
      ok: true,
      message: 'Password updated successfully. You can now sign in with your new password.',
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

apiRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = db.users.find((u) => u.user_id === req.auth!.user_id);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: sanitizeUser(user) });
});

// ---------- SETTINGS & MASTER CONTROLS ----------

apiRouter.get('/settings', (_req, res) => {
  const settings = getGlobalSettings();
  res.json({
    show_live_ledger: settings.show_live_ledger,
    contact_email: PUBLIC_CONTACT_EMAIL,
  });
});

apiRouter.get('/master/settings', requireAuth, requireMaster, (_req, res) => {
  res.json({ settings: getGlobalSettings() });
});

apiRouter.post('/master/settings', requireAuth, requireMaster, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({ show_live_ledger: z.boolean() })
      .parse(req.body);

    const db = getDb();
    const nowIso = new Date().toISOString();
    const existing = (db.platform_settings || []).find((s) => s.setting_key === 'global');

    let updated;
    if (existing) {
      updated = await updateDoc(
        'platform_settings',
        (s) => s.setting_key === 'global',
        (s) => ({
          ...s,
          show_live_ledger: body.show_live_ledger,
          updated_by: req.auth!.user_id,
          updated_at: nowIso,
        })
      );
    } else {
      updated = await appendDoc('platform_settings', {
        _id: 'global',
        setting_key: 'global',
        show_live_ledger: body.show_live_ledger,
        updated_by: req.auth!.user_id,
        updated_at: nowIso,
      });
    }

    await writeAudit(
      req.auth!.user_id,
      'platform_settings',
      'global',
      'PLATFORM_SETTINGS_UPDATED',
      { show_live_ledger: existing?.show_live_ledger ?? true },
      { show_live_ledger: body.show_live_ledger }
    );

    res.json({ settings: updated });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update platform settings.' });
  }
});

apiRouter.get('/master/admins', requireAuth, requireMaster, (_req, res) => {
  const db = getDb();
  const adminUserIds = new Set(
    db.user_roles
      .filter((r) => r.role_code === 'ADMIN')
      .map((r) => r.user_id)
  );
  const masterUserIds = new Set(
    db.user_roles
      .filter((r) => r.role_code === 'MASTER')
      .map((r) => r.user_id)
  );

  const admins = db.users
    .filter((u) => adminUserIds.has(u.user_id) && !masterUserIds.has(u.user_id))
    .map((u) => ({
      user_id: u.user_id,
      email: u.email,
      full_name: u.full_name,
      status: u.status,
      permissions: getUserPermissions(u.user_id),
      created_at: u.created_at,
    }));

  res.json({ admins, all_permissions: ALL_PERMISSIONS });
});

apiRouter.post('/master/admins', requireAuth, requireMaster, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        full_name: z.string().trim().min(2).max(100),
        email: z.string().trim().email().max(160),
        password: z.string().min(8).max(128).optional().or(z.literal('')),
        permissions: z.array(z.enum(ALL_PERMISSIONS)).default([]),
      })
      .parse(req.body);

    const db = getDb();
    const email = normalizeEmail(body.email);
    const existing = db.users.find((u) => u.email === email);
    const uniquePerms = Array.from(new Set(body.permissions));

    if (existing) {
      const existingRoles = getUserRoles(existing.user_id);
      if (existingRoles.includes('MASTER')) {
        res.status(400).json({ error: 'Cannot convert the Master account into a delegated Admin account.' });
        return;
      }
      const nextHash = body.password ? hashPassword(body.password) : existing.password_hash;
      await updateDoc(
        'users',
        (u) => u.user_id === existing.user_id,
        (u) => ({
          ...u,
          full_name: body.full_name,
          password_hash: nextHash,
          permissions: uniquePerms,
          status: 'ACTIVE',
        })
      );
      if (!existingRoles.includes('ADMIN')) {
        await appendDoc('user_roles', {
          _id: crypto.randomUUID(),
          user_role_id: crypto.randomUUID(),
          user_id: existing.user_id,
          role_id: 'role-admin',
          role_code: 'ADMIN',
          scope_type: 'PLATFORM',
          scope_id: null,
        });
      }
      await writeAudit(
        req.auth!.user_id,
        'users',
        existing.user_id,
        'ADMIN_ACCOUNT_UPDATED',
        { permissions: existing.permissions || [] },
        { email, permissions: uniquePerms }
      );
      const updatedUser = getDb().users.find((u) => u.user_id === existing.user_id)!;
      res.json({
        admin: {
          user_id: updatedUser.user_id,
          email: updatedUser.email,
          full_name: updatedUser.full_name,
          status: updatedUser.status,
          permissions: getUserPermissions(updatedUser.user_id),
          created_at: updatedUser.created_at,
        },
      });
      return;
    }

    if (!body.password || body.password.length < 8) {
      res.status(400).json({ error: 'A password of at least 8 characters is required when creating a new Admin account.' });
      return;
    }

    const userId = crypto.randomUUID();
    const created = await appendDoc('users', {
      _id: userId,
      user_id: userId,
      email,
      mobile: null,
      full_name: body.full_name,
      password_hash: hashPassword(body.password),
      permissions: uniquePerms,
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
    });
    await appendDoc('user_roles', {
      _id: crypto.randomUUID(),
      user_role_id: crypto.randomUUID(),
      user_id: userId,
      role_id: 'role-admin',
      role_code: 'ADMIN',
      scope_type: 'PLATFORM',
      scope_id: null,
    });
    await writeAudit(
      req.auth!.user_id,
      'users',
      userId,
      'ADMIN_ACCOUNT_CREATED',
      null,
      { email, full_name: body.full_name, permissions: uniquePerms }
    );

    res.status(201).json({
      admin: {
        user_id: created.user_id,
        email: created.email,
        full_name: created.full_name,
        status: created.status,
        permissions: uniquePerms,
        created_at: created.created_at,
      },
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to save Admin account.' });
  }
});

apiRouter.patch('/master/admins/:userId/permissions', requireAuth, requireMaster, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        permissions: z.array(z.enum(ALL_PERMISSIONS)),
        status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
      })
      .parse(req.body);

    const db = getDb();
    const target = db.users.find((u) => u.user_id === req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'Admin account not found.' });
      return;
    }
    const roles = getUserRoles(target.user_id);
    if (roles.includes('MASTER')) {
      res.status(400).json({ error: 'Master account always retains all permissions.' });
      return;
    }
    if (!roles.includes('ADMIN')) {
      res.status(400).json({ error: 'Target user is not a delegated Admin account.' });
      return;
    }

    const uniquePerms = Array.from(new Set(body.permissions));
    const prevPerms = Array.isArray(target.permissions) ? target.permissions : [];
    await updateDoc(
      'users',
      (u) => u.user_id === target.user_id,
      (u) => ({
        ...u,
        permissions: uniquePerms,
        status: body.status ?? u.status,
      })
    );
    await writeAudit(
      req.auth!.user_id,
      'users',
      target.user_id,
      'ADMIN_PERMISSIONS_UPDATED',
      { permissions: prevPerms, status: target.status },
      { permissions: uniquePerms, status: body.status ?? target.status }
    );
    const updated = getDb().users.find((u) => u.user_id === target.user_id)!;
    res.json({
      admin: {
        user_id: updated.user_id,
        email: updated.email,
        full_name: updated.full_name,
        status: updated.status,
        permissions: getUserPermissions(updated.user_id),
        created_at: updated.created_at,
      },
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update Admin permissions.' });
  }
});

// ---------- FREELANCER TIER PROGRAM ----------

apiRouter.get('/tiers', attachOptionalAuth, (req: AuthedRequest, res) => {
  const isAuthed = Boolean(req.auth);
  const program = getTierProgram();
  if (!program.enabled) {
    res.json({ enabled: false, rates_hidden: !isAuthed, tiers: [], my_tier: null });
    return;
  }

  const sanitizedTiers = program.tiers
    .filter((t: any) => t.active !== false)
    .map((t: any) => ({
      code: t.code,
      name: t.name,
      min_bookings: Number(t.min_bookings),
      share_pct: isAuthed ? String(t.share_pct) : null,
      reward_type: t.reward_type,
      reward_title: t.reward_title,
      reward_details: t.reward_details,
      active: t.active !== false,
    }));

  let myTier = null;
  if (req.auth) {
    const partnerId = getPartnerIdForUser(req.auth.user_id);
    if (partnerId) {
      const bookingsCount = getPartnerConfirmedBookings(partnerId);
      const resolved = resolvePartnerTier(bookingsCount, program);
      myTier = {
        bookings_count: bookingsCount,
        current_code: resolved.current?.code || null,
        current_name: resolved.current?.name || null,
        current_share_pct: resolved.current ? String(resolved.current.share_pct) : null,
        next_code: resolved.next?.code || null,
        next_name: resolved.next?.name || null,
        next_min_bookings: resolved.next ? Number(resolved.next.min_bookings) : null,
        remaining_bookings: resolved.remaining,
      };
    }
  }

  res.json({
    enabled: true,
    rates_hidden: !isAuthed,
    tiers: sanitizedTiers,
    my_tier: myTier,
  });
});

apiRouter.get('/master/tiers', requireAuth, requireMaster, (_req, res) => {
  res.json({ tier_program: getTierProgram() });
});

apiRouter.post('/master/tiers', requireAuth, requireMaster, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        enabled: z.boolean(),
        tiers: z
          .array(
            z.object({
              code: z.enum(['SILVER', 'GOLD', 'PLATINUM']),
              name: z.string().trim().min(2).max(40),
              min_bookings: z.number().int().min(0).max(500),
              share_pct: decimalString,
              reward_type: z.enum(['PERK', 'CASH', 'TOUR', 'TOUR_AND_CASH']),
              reward_title: z.string().trim().min(2).max(120),
              reward_details: z.string().trim().max(300).default(''),
              active: z.boolean().default(true),
            })
          )
          .min(1)
          .max(5),
      })
      .parse(req.body);

    const seenCodes = new Set<string>();
    for (const t of body.tiers) {
      if (seenCodes.has(t.code)) {
        res.status(400).json({ error: `Duplicate tier code "${t.code}" in tier program payload.` });
        return;
      }
      seenCodes.add(t.code);
      const val = parseDecimal(t.share_pct);
      if (val <= 0n || val > parseDecimal('100.00')) {
        res.status(400).json({ error: `${t.name} share percentage must be between 0 and 100.` });
        return;
      }
    }

    const sortedTiers = [...body.tiers]
      .map((t) => ({ ...t, share_pct: formatDecimal(parseDecimal(t.share_pct)) }))
      .sort((a, b) => a.min_bookings - b.min_bookings);

    const nextProgram = { enabled: body.enabled, tiers: sortedTiers };
    const db = getDb();
    const nowIso = new Date().toISOString();
    const existing = (db.platform_settings || []).find((s) => s.setting_key === 'global');

    if (existing) {
      await updateDoc(
        'platform_settings',
        (s) => s.setting_key === 'global',
        (s) => ({
          ...s,
          tier_program: nextProgram,
          updated_by: req.auth!.user_id,
          updated_at: nowIso,
        })
      );
    } else {
      await appendDoc('platform_settings', {
        _id: 'global',
        setting_key: 'global',
        show_live_ledger: true,
        tier_program: nextProgram,
        referral_program: DEFAULT_REFERRAL_PROGRAM,
        updated_by: req.auth!.user_id,
        updated_at: nowIso,
      });
    }

    await writeAudit(
      req.auth!.user_id,
      'platform_settings',
      'tier_program',
      'TIER_PROGRAM_UPDATED',
      existing?.tier_program || DEFAULT_TIER_PROGRAM,
      nextProgram
    );

    res.json({ tier_program: nextProgram });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update freelancer tier program.' });
  }
});

// ---------- REFERRAL REWARD PROGRAM ----------

apiRouter.get('/referrals', attachOptionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const isAuthed = Boolean(req.auth);
  const program = getReferralProgram();

  let myReferral = null;
  if (req.auth) {
    const partner = db.partner_profiles.find((p) => p.user_id === req.auth!.user_id);
    if (partner) {
      const referred = db.partner_profiles
        .filter((p) => p.referred_by_partner_id === partner.partner_id)
        .map((p) => ({
          partner_id: p.partner_id,
          display_name: p.display_name,
          kyc_status: p.kyc_status,
          joined_at: p.created_at,
        }));
      myReferral = {
        referral_code: getPartnerReferralCode(partner),
        referrals_count: referred.length,
        referred_partners: referred,
      };
    }
  }

  if (!program.enabled) {
    res.json({
      enabled: false,
      rates_hidden: !isAuthed,
      program: null,
      my_referral: myReferral,
    });
    return;
  }

  res.json({
    enabled: true,
    rates_hidden: !isAuthed,
    program: {
      reward_type: program.reward_type,
      reward_title: program.reward_title,
      reward_details: program.reward_details,
      reward_amount: isAuthed ? program.reward_amount : null,
    },
    my_referral: myReferral,
  });
});

apiRouter.get('/master/referrals', requireAuth, requireMaster, (_req, res) => {
  const db = getDb();
  const referrals = db.partner_profiles
    .filter((p) => Boolean(p.referred_by_partner_id))
    .map((p) => {
      const referrer = db.partner_profiles.find((rp) => rp.partner_id === p.referred_by_partner_id);
      return {
        partner_id: p.partner_id,
        partner_name: p.display_name,
        referred_by_name: referrer?.display_name || 'Partner',
        kyc_status: p.kyc_status,
        joined_at: p.created_at,
      };
    });
  res.json({
    referral_program: getReferralProgram(),
    total_referrals: referrals.length,
    referrals,
  });
});

apiRouter.post('/master/referrals', requireAuth, requireMaster, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        enabled: z.boolean(),
        reward_type: z.enum(['CASH', 'TOUR', 'PERK']),
        reward_amount: decimalString.default('0.00'),
        reward_title: z.string().trim().min(2).max(120),
        reward_details: z.string().trim().max(300).default(''),
      })
      .parse(req.body);

    const nextProgram = {
      enabled: body.enabled,
      reward_type: body.reward_type,
      reward_amount: formatDecimal(parseDecimal(body.reward_amount)),
      reward_title: body.reward_title,
      reward_details: body.reward_details,
    };

    const db = getDb();
    const nowIso = new Date().toISOString();
    const existing = (db.platform_settings || []).find((s) => s.setting_key === 'global');
    if (existing) {
      await updateDoc(
        'platform_settings',
        (s) => s.setting_key === 'global',
        (s) => ({
          ...s,
          referral_program: nextProgram,
          updated_by: req.auth!.user_id,
          updated_at: nowIso,
        })
      );
    } else {
      await appendDoc('platform_settings', {
        _id: 'global',
        setting_key: 'global',
        show_live_ledger: true,
        tier_program: DEFAULT_TIER_PROGRAM,
        referral_program: nextProgram,
        updated_by: req.auth!.user_id,
        updated_at: nowIso,
      });
    }

    await writeAudit(
      req.auth!.user_id,
      'platform_settings',
      'referral_program',
      'REFERRAL_PROGRAM_UPDATED',
      existing?.referral_program || DEFAULT_REFERRAL_PROGRAM,
      nextProgram
    );

    res.json({ referral_program: nextProgram });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update referral reward program.' });
  }
});

// ---------- PARTNER SCHEMES & CUSTOM OFFERS ----------

const PARTNER_OFFER_THEMES = ['GOLD', 'RED', 'TEAL', 'NAVY'] as const;
const PARTNER_OFFER_MODES = ['BANNER', 'POPUP', 'BOTH'] as const;
const PARTNER_OFFER_AUDIENCES = ['PARTNER_PORTAL', 'HOME_PAGE', 'BOTH'] as const;
const PARTNER_OFFER_TARGETS = ['NONE', 'PROJECTS', 'COMMISSION', 'MYSALE', 'LEADERBOARD', 'ACCOUNT'] as const;

const partnerOfferInputSchema = z.object({
  badge_label: z.string().trim().min(2).max(40).default('Special Scheme'),
  title: z.string().trim().min(3).max(120),
  message: z.string().trim().min(4).max(360),
  highlight_value: z.string().trim().max(40).default(''),
  theme: z.enum(PARTNER_OFFER_THEMES).default('GOLD'),
  display_mode: z.enum(PARTNER_OFFER_MODES).default('BOTH'),
  audience: z.enum(PARTNER_OFFER_AUDIENCES).default('PARTNER_PORTAL'),
  cta_label: z.string().trim().max(40).default(''),
  cta_target: z.enum(PARTNER_OFFER_TARGETS).default('NONE'),
  valid_until: z
    .string()
    .trim()
    .regex(/^$|^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format or leave blank')
    .default(''),
  is_active: z.boolean().default(true),
});

function canManagePartnerOffers(userId: string): boolean {
  const roles = getUserRoles(userId);
  return (
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    (roles.includes('ADMIN') && userHasPermission(userId, 'manage_policies'))
  );
}

function getPartnerOffers(): Array<Record<string, any>> {
  const db = getDb();
  const row = (db.platform_settings || []).find((s) => s.setting_key === 'global');
  return Array.isArray(row?.partner_offers) ? (row.partner_offers as Array<Record<string, any>>) : [];
}

function normalizeOfferAudience(raw: unknown): (typeof PARTNER_OFFER_AUDIENCES)[number] {
  return PARTNER_OFFER_AUDIENCES.includes(raw as (typeof PARTNER_OFFER_AUDIENCES)[number])
    ? (raw as (typeof PARTNER_OFFER_AUDIENCES)[number])
    : 'PARTNER_PORTAL';
}

function formatPublicOffer(o: Record<string, any>) {
  return {
    offer_id: String(o.offer_id),
    badge_label: String(o.badge_label || 'Special Scheme'),
    title: String(o.title || ''),
    message: String(o.message || ''),
    highlight_value: String(o.highlight_value || ''),
    theme: (PARTNER_OFFER_THEMES.includes(o.theme) ? o.theme : 'GOLD') as (typeof PARTNER_OFFER_THEMES)[number],
    display_mode: (PARTNER_OFFER_MODES.includes(o.display_mode) ? o.display_mode : 'BOTH') as (typeof PARTNER_OFFER_MODES)[number],
    audience: normalizeOfferAudience(o.audience),
    cta_label: String(o.cta_label || ''),
    cta_target: (PARTNER_OFFER_TARGETS.includes(o.cta_target) ? o.cta_target : 'NONE') as (typeof PARTNER_OFFER_TARGETS)[number],
    valid_until: o.valid_until ? String(o.valid_until) : null,
    is_active: true,
    updated_at: String(o.updated_at || o.created_at || ''),
  };
}

async function savePartnerOffers(nextOffers: Array<Record<string, any>>, userId: string): Promise<void> {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const existing = (db.platform_settings || []).find((s) => s.setting_key === 'global');
  if (existing) {
    await updateDoc(
      'platform_settings',
      (s) => s.setting_key === 'global',
      (s) => ({
        ...s,
        partner_offers: nextOffers,
        updated_by: userId,
        updated_at: nowIso,
      })
    );
  } else {
    await appendDoc('platform_settings', {
      _id: 'global',
      setting_key: 'global',
      show_live_ledger: true,
      tier_program: DEFAULT_TIER_PROGRAM,
      referral_program: DEFAULT_REFERRAL_PROGRAM,
      partner_offers: nextOffers,
      updated_by: userId,
      updated_at: nowIso,
    });
  }
}

function isPartnerOfferCurrentlyLive(offer: Record<string, any>): boolean {
  if (!offer || !offer.is_active) return false;
  const until = String(offer.valid_until || '').trim();
  if (!until) return true;
  const endMs = new Date(`${until}T23:59:59.999Z`).getTime();
  return Number.isFinite(endMs) && endMs >= Date.now();
}

apiRouter.get('/public/offers', (_req, res) => {
  const live = getPartnerOffers()
    .filter((o) => {
      if (!isPartnerOfferCurrentlyLive(o)) return false;
      const audience = normalizeOfferAudience(o.audience);
      return audience === 'HOME_PAGE' || audience === 'BOTH';
    })
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.created_at || 0).getTime() -
        new Date(a.updated_at || a.created_at || 0).getTime()
    )
    .map(formatPublicOffer);

  res.json({
    banner_offers: live.filter((o) => o.display_mode === 'BANNER' || o.display_mode === 'BOTH'),
    popup_offers: live.filter((o) => o.display_mode === 'POPUP' || o.display_mode === 'BOTH'),
  });
});

apiRouter.get('/admin/partner-offers', requireAuth, (req: AuthedRequest, res) => {
  if (!canManagePartnerOffers(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to manage partner offers.' });
    return;
  }
  const offers = [...getPartnerOffers()]
    .sort(
      (a, b) => new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime()
    )
    .map((o) => ({ ...o, audience: normalizeOfferAudience(o.audience) }));
  res.json({ offers });
});

apiRouter.post('/admin/partner-offers', requireAuth, async (req: AuthedRequest, res) => {
  if (!canManagePartnerOffers(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to create partner offers.' });
    return;
  }
  try {
    const body = partnerOfferInputSchema.parse(req.body);
    const nowIso = new Date().toISOString();
    const offerId = crypto.randomUUID();
    const offer = {
      offer_id: offerId,
      ...body,
      valid_until: body.valid_until || null,
      created_by: req.auth!.user_id,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const nextOffers = [offer, ...getPartnerOffers()];
    await savePartnerOffers(nextOffers, req.auth!.user_id);
    await writeAudit(req.auth!.user_id, 'platform_settings', offerId, 'PARTNER_OFFER_CREATED', null, offer);
    res.status(201).json({ offer, offers: nextOffers });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to create partner offer.' });
  }
});

apiRouter.patch('/admin/partner-offers/:offerId', requireAuth, async (req: AuthedRequest, res) => {
  if (!canManagePartnerOffers(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to update partner offers.' });
    return;
  }
  try {
    const current = getPartnerOffers();
    const existing = current.find((o) => o.offer_id === req.params.offerId);
    if (!existing) {
      res.status(404).json({ error: 'Partner offer not found.' });
      return;
    }
    const patch = partnerOfferInputSchema.partial().parse(req.body);
    const nowIso = new Date().toISOString();
    const updated = {
      ...existing,
      ...patch,
      audience: normalizeOfferAudience(patch.audience ?? existing.audience),
      valid_until:
        patch.valid_until !== undefined ? patch.valid_until || null : existing.valid_until || null,
      updated_at: nowIso,
    };
    const nextOffers = current.map((o) => (o.offer_id === existing.offer_id ? updated : o));
    await savePartnerOffers(nextOffers, req.auth!.user_id);
    await writeAudit(req.auth!.user_id, 'platform_settings', existing.offer_id, 'PARTNER_OFFER_UPDATED', existing, updated);
    res.json({ offer: updated, offers: nextOffers });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update partner offer.' });
  }
});

apiRouter.delete('/admin/partner-offers/:offerId', requireAuth, async (req: AuthedRequest, res) => {
  if (!canManagePartnerOffers(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to delete partner offers.' });
    return;
  }
  try {
    const current = getPartnerOffers();
    const existing = current.find((o) => o.offer_id === req.params.offerId);
    if (!existing) {
      res.status(404).json({ error: 'Partner offer not found.' });
      return;
    }
    const nextOffers = current.filter((o) => o.offer_id !== existing.offer_id);
    await savePartnerOffers(nextOffers, req.auth!.user_id);
    await writeAudit(req.auth!.user_id, 'platform_settings', existing.offer_id, 'PARTNER_OFFER_DELETED', existing, null);
    res.json({ deleted: true, offers: nextOffers });
  } catch {
    res.status(500).json({ error: 'Failed to delete partner offer.' });
  }
});

apiRouter.get('/partners/offers', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const partnerId = getPartnerIdForUser(req.auth!.user_id);
  if (!partnerId) {
    res.json({ banner_offers: [], popup_offers: [] });
    return;
  }
  const partner = db.partner_profiles.find((p) => p.partner_id === partnerId);
  const seenIds = new Set<string>(
    Array.isArray(partner?.seen_offer_ids)
      ? partner.seen_offer_ids.map((id: unknown) => String(id))
      : []
  );

  const live = getPartnerOffers()
    .filter((o) => {
      if (!isPartnerOfferCurrentlyLive(o)) return false;
      const audience = normalizeOfferAudience(o.audience);
      return audience === 'PARTNER_PORTAL' || audience === 'BOTH';
    })
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.created_at || 0).getTime() -
        new Date(a.updated_at || a.created_at || 0).getTime()
    )
    .map(formatPublicOffer);

  res.json({
    banner_offers: live.filter((o) => o.display_mode === 'BANNER' || o.display_mode === 'BOTH'),
    popup_offers: live.filter(
      (o) => (o.display_mode === 'POPUP' || o.display_mode === 'BOTH') && !seenIds.has(o.offer_id)
    ),
  });
});

apiRouter.post('/partners/offers/:offerId/dismiss', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const partnerId = getPartnerIdForUser(req.auth!.user_id);
    if (!partnerId) {
      res.status(403).json({ error: 'Partner account required.' });
      return;
    }
    const exists = getPartnerOffers().some((o) => o.offer_id === req.params.offerId);
    if (!exists) {
      res.status(404).json({ error: 'Offer not found.' });
      return;
    }
    await updateDoc(
      'partner_profiles',
      (p) => p.partner_id === partnerId,
      (p) => {
        const existing: string[] = Array.isArray(p.seen_offer_ids)
          ? p.seen_offer_ids.map((id: unknown) => String(id))
          : [];
        return {
          ...p,
          seen_offer_ids: Array.from(new Set([...existing, String(req.params.offerId)])),
        };
      }
    );
    res.json({ dismissed: true });
  } catch {
    res.status(500).json({ error: 'Failed to dismiss offer.' });
  }
});

// ---------- DYNAMIC WEBSITE POLICIES ----------

apiRouter.get('/policies', (_req, res) => {
  res.json({ policies: getPolicies() });
});

apiRouter.get('/policies/:slug', (req, res) => {
  const policy = getPolicies().find((p) => p.slug === req.params.slug);
  if (!policy) {
    res.status(404).json({ error: 'Policy not found.' });
    return;
  }
  res.json({ policy });
});

apiRouter.put(
  '/policies/:slug',
  requireAuth,
  requirePerm('manage_policies', 'OPS'),
  async (req: AuthedRequest, res) => {
    try {
      const slug = req.params.slug;
      const defaultPolicy = DEFAULT_POLICIES.find((p) => p.slug === slug);
      if (!defaultPolicy) {
        res.status(404).json({ error: 'Policy not found.' });
        return;
      }

      const body = z
        .object({
          title: z.string().trim().min(2).max(120),
          content: z.string().trim().min(10).max(50000),
        })
        .parse(req.body);

      const db = getDb();
      const nowIso = new Date().toISOString();
      const currentList = getPolicies();
      const prevPolicy = currentList.find((p) => p.slug === slug) || defaultPolicy;
      const updatedPolicy: PolicyEntry = {
        slug: defaultPolicy.slug,
        label: defaultPolicy.label,
        title: body.title,
        content: body.content.replace(/\r\n/g, '\n').replace(/\r/g, '\n'),
        updated_at: nowIso,
        updated_by: req.auth!.user_id,
      };

      const nextList = currentList.map((p) => (p.slug === slug ? updatedPolicy : p));
      const existing = (db.platform_settings || []).find((s) => s.setting_key === 'global');

      if (existing) {
        await updateDoc(
          'platform_settings',
          (s) => s.setting_key === 'global',
          (s) => ({
            ...s,
            policies: nextList,
            updated_by: req.auth!.user_id,
            updated_at: nowIso,
          })
        );
      } else {
        await appendDoc('platform_settings', {
          _id: 'global',
          setting_key: 'global',
          show_live_ledger: true,
          tier_program: DEFAULT_TIER_PROGRAM,
          referral_program: DEFAULT_REFERRAL_PROGRAM,
          policies: nextList,
          updated_by: req.auth!.user_id,
          updated_at: nowIso,
        });
      }

      await writeAudit(
        req.auth!.user_id,
        'platform_settings',
        `policy:${slug}`,
        'POLICY_UPDATED',
        { title: prevPolicy.title, length: prevPolicy.content.length },
        { title: updatedPolicy.title, length: updatedPolicy.content.length }
      );

      res.json({ policy: updatedPolicy, policies: nextList });
    } catch (err) {
      if (handleZodError(err, res)) return;
      res.status(500).json({ error: 'Failed to update policy.' });
    }
  }
);

apiRouter.post(
  '/policies/:slug/reset',
  requireAuth,
  requirePerm('manage_policies', 'OPS'),
  async (req: AuthedRequest, res) => {
    try {
      const slug = req.params.slug;
      const defaultPolicy = DEFAULT_POLICIES.find((p) => p.slug === slug);
      if (!defaultPolicy) {
        res.status(404).json({ error: 'Policy not found.' });
        return;
      }

      const db = getDb();
      const nowIso = new Date().toISOString();
      const currentList = getPolicies();
      const resetEntry: PolicyEntry = {
        ...defaultPolicy,
        updated_at: nowIso,
        updated_by: req.auth!.user_id,
      };
      const nextList = currentList.map((p) => (p.slug === slug ? resetEntry : p));
      const existing = (db.platform_settings || []).find((s) => s.setting_key === 'global');

      if (existing) {
        await updateDoc(
          'platform_settings',
          (s) => s.setting_key === 'global',
          (s) => ({
            ...s,
            policies: nextList,
            updated_by: req.auth!.user_id,
            updated_at: nowIso,
          })
        );
      } else {
        await appendDoc('platform_settings', {
          _id: 'global',
          setting_key: 'global',
          show_live_ledger: true,
          tier_program: DEFAULT_TIER_PROGRAM,
          referral_program: DEFAULT_REFERRAL_PROGRAM,
          policies: nextList,
          updated_by: req.auth!.user_id,
          updated_at: nowIso,
        });
      }

      await writeAudit(
        req.auth!.user_id,
        'platform_settings',
        `policy:${slug}`,
        'POLICY_RESET',
        null,
        { title: resetEntry.title }
      );

      res.json({ policy: resetEntry, policies: nextList });
    } catch {
      res.status(500).json({ error: 'Failed to reset policy.' });
    }
  }
);

// ---------- OVERVIEW ----------

apiRouter.get('/overview', attachOptionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const isAuthed = Boolean(req.auth);
  const isMaster = req.auth ? getUserRoles(req.auth.user_id).includes('MASTER') : false;
  const settings = getGlobalSettings();
  const revealLedger = settings.show_live_ledger || isMaster;
  const revealRates = isAuthed;

  const activeProjects = db.projects.filter((p) => isProjectPubliclyLive(p, db));
  const pendingProjectsCount = db.projects.filter((p) => p.status === 'PENDING_APPROVAL').length;
  const citiesCovered = new Set(activeProjects.map((p) => String(p.city || '').trim().toLowerCase()).filter(Boolean)).size;
  const staleProjects = activeProjects.filter((p) => {
    const latest = db.inventory_snapshots
      .filter((s) => s.project_id === p.project_id)
      .sort((a, b) => new Date(b.as_of_at).getTime() - new Date(a.as_of_at).getTime())[0];
    return latest ? isSnapshotStale(latest.as_of_at) : true;
  });

  const grossBooked =
    revealLedger && revealRates
      ? sumDec(db.bookings.filter((b) => b.status !== 'CANCELLED').map((b) => b.sale_value))
      : null;
  const totalCommission =
    revealLedger && revealRates
      ? sumDec(db.commission_records.map((c) => c.gross_commission))
      : null;
  const totalReceived =
    revealLedger && revealRates
      ? sumDec(db.builder_receipts.map((r) => r.amount_received))
      : null;
  const totalPaidOut =
    revealLedger && revealRates
      ? sumDec(db.payout_transactions.filter((t) => t.status === 'SETTLED').map((t) => t.amount))
      : null;

  const statusOrder = ['SUBMITTED', 'DUPLICATE_REVIEW', 'ACCEPTED', 'VISIT_SCHEDULED', 'BOOKED'];
  const funnel = statusOrder.map((st) => ({
    status: st,
    count: db.leads.filter((l) => l.status === st).length,
  }));

  res.json({
    db_mode: getPersistenceMode(),
    authenticated: isAuthed,
    rates_hidden: !revealRates,
    show_live_ledger: settings.show_live_ledger,
    contact_email: PUBLIC_CONTACT_EMAIL,
    counts: {
      entities: ERD_ENTITIES.length,
      relationships: ERD_RELATIONSHIPS.length,
      projects: activeProjects.length,
      pending_projects: pendingProjectsCount,
      cities_covered: citiesCovered,
      stale_inventory_projects: staleProjects.length,
      builders: db.builders.length,
      partners: db.partner_profiles.length,
      leads: db.leads.length,
      open_duplicates: db.duplicate_cases.filter((d) => d.resolution === 'OPEN').length,
      bookings: db.bookings.length,
      open_tickets: db.support_tickets.filter((t) => t.status !== 'RESOLVED').length,
      pending_project_changes: (db.project_change_requests || []).filter((r) => r.status === 'PENDING').length,
      pending_verifications:
        db.partner_profiles.filter((p) => p.kyc_status === 'PENDING').length +
        db.builders.filter((b) => b.verification_status === 'PENDING').length +
        db.agencies.filter((a) => a.verification_status === 'PENDING').length +
        pendingProjectsCount +
        (db.project_change_requests || []).filter((r) => r.status === 'PENDING').length,
    },
    financials: {
      currency: 'INR',
      gross_booked_value: grossBooked,
      gross_commission_entitlement: totalCommission,
      builder_receipts_verified: totalReceived,
      partner_payouts_settled: totalPaidOut,
    },
    funnel,
    featured_projects: activeProjects
      .map((p) => hydrateProjectCard(p, revealRates))
      .sort((a, b) => {
        if (Boolean(a.is_new_project) !== Boolean(b.is_new_project)) {
          return a.is_new_project ? -1 : 1;
        }
        return (
          new Date(b.announced_at || b.approved_at || b.created_at || 0).getTime() -
          new Date(a.announced_at || a.approved_at || a.created_at || 0).getTime()
        );
      }),
    recent_audit:
      req.auth &&
      (getUserRoles(req.auth.user_id).some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
        userHasPermission(req.auth.user_id, 'view_audit'))
        ? [...db.audit_logs]
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .slice(0, 6)
            .map((a) => ({
              audit_id: a.audit_id,
              entity_type: a.entity_type,
              action: a.action,
              entity_id: a.entity_id,
              created_at: a.created_at,
            }))
        : [],
  });
});

// ---------- PROJECTS, INVENTORY SNAPSHOTS & MANDATE VERSIONS ----------

function isBuilderOnlyUser(userId: string): boolean {
  const roles = getUserRoles(userId);
  if (!roles.includes('BUILDER')) return false;
  const isStaff =
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    roles.includes('FINANCE') ||
    (roles.includes('ADMIN') &&
      (userHasPermission(userId, 'manage_projects') ||
        userHasPermission(userId, 'manage_verifications')));
  return !isStaff;
}

apiRouter.get('/projects', attachOptionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const isAuthed = Boolean(req.auth);
  const roles = req.auth ? getUserRoles(req.auth.user_id) : [];
  const canSeeAll =
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    (req.auth &&
      (userHasPermission(req.auth.user_id, 'manage_projects') ||
        userHasPermission(req.auth.user_id, 'manage_verifications')));
  const builderIds = req.auth ? getBuilderIdsForUser(req.auth.user_id) : [];
  const builderOnly = req.auth ? isBuilderOnlyUser(req.auth.user_id) : false;

  const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().toUpperCase() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  const filtered = db.projects.filter((p) => {
    const isOwnProject =
      Boolean(req.auth) &&
      (p.submitted_by === req.auth!.user_id || builderIds.includes(p.builder_id));
    // Builder companies can strictly see ONLY their own projects (never other builders' projects)
    if (builderOnly && !isOwnProject) return false;
    // Only approved ACTIVE projects from VERIFIED builders are visible publicly; builders see their own pending submissions
    if (!isProjectPubliclyLive(p, db)) {
      if (!canSeeAll && !isOwnProject) return false;
    }
    if (city && city !== 'all' && p.city.toLowerCase() !== city) return false;
    if (category && category !== 'ALL' && p.category !== category) return false;
    if (
      q &&
      !p.project_name.toLowerCase().includes(q) &&
      !p.rera_ref.toLowerCase().includes(q) &&
      !p.city.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const buildersOut = builderOnly
    ? db.builders.filter((b) => builderIds.includes(b.builder_id))
    : db.builders;

  res.json({
    rates_hidden: !isAuthed,
    projects: filtered
      .map((p) => {
        const card = hydrateProjectCard(p, isAuthed);
        const isOwnProject =
          Boolean(req.auth) &&
          (p.submitted_by === req.auth!.user_id || builderIds.includes(p.builder_id));
        if (isOwnProject || canSeeAll) {
          return {
            ...card,
            pending_change_request: getPendingChangeSummary(p.project_id, db),
          };
        }
        return card;
      })
      .sort((a, b) => {
        if (Boolean(a.is_new_project) !== Boolean(b.is_new_project)) {
          return a.is_new_project ? -1 : 1;
        }
        return (
          new Date(b.announced_at || b.approved_at || b.created_at || 0).getTime() -
          new Date(a.announced_at || a.approved_at || a.created_at || 0).getTime()
        );
      }),
    builders: buildersOut.map((b) => ({
      builder_id: b.builder_id,
      brand_name: b.brand_name,
      verification_status: b.verification_status,
    })),
  });
});

apiRouter.get('/projects/:id', attachOptionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const isAuthed = Boolean(req.auth);
  const project = db.projects.find((p) => p.project_id === req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  const roles = req.auth ? getUserRoles(req.auth.user_id) : [];
  const canSeeAll =
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    (req.auth &&
      (userHasPermission(req.auth.user_id, 'manage_projects') ||
        userHasPermission(req.auth.user_id, 'manage_verifications')));
  const builderIds = req.auth ? getBuilderIdsForUser(req.auth.user_id) : [];
  const builderOnly = req.auth ? isBuilderOnlyUser(req.auth.user_id) : false;
  const isOwnSubmission =
    Boolean(req.auth) &&
    (project.submitted_by === req.auth!.user_id || builderIds.includes(project.builder_id));

  if (builderOnly && !isOwnSubmission) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }

  if (!isProjectPubliclyLive(project, db)) {
    if (!canSeeAll && !isOwnSubmission) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
  }

  const builder = db.builders.find((b) => b.builder_id === project.builder_id);
  const snapshots = db.inventory_snapshots
    .filter((s) => s.project_id === project.project_id)
    .sort((a, b) => new Date(b.as_of_at).getTime() - new Date(a.as_of_at).getTime())
    .map((s) => redactSnapshot({ ...s, is_stale: isSnapshotStale(s.as_of_at) }, isAuthed));
  const documents = db.project_documents.filter((d) => d.project_id === project.project_id);
  const media = db.project_media.filter((m) => m.project_id === project.project_id);
  const mandates = db.commission_mandates
    .filter((m) => m.project_id === project.project_id)
    .map((m) => {
      const agreement = db.builder_agreements.find((a) => a.agreement_id === m.agreement_id);
      const versions = db.mandate_versions
        .filter((v) => v.mandate_id === m.mandate_id)
        .sort((a, b) => b.version_no - a.version_no)
        .map((v) => ({
          ...redactMandateVersion(v, isAuthed),
          locked_lead_count: db.leads.filter((l) => l.mandate_version_id === v.mandate_version_id).length,
        }));
      return { ...m, agreement_ref: agreement?.reference_code || null, versions };
    });

  const baseCard = hydrateProjectCard(project, isAuthed);
  const projectOut =
    isOwnSubmission || canSeeAll
      ? {
          ...baseCard,
          pending_change_request: getPendingChangeSummary(project.project_id, db),
        }
      : baseCard;

  res.json({
    rates_hidden: !isAuthed,
    project: projectOut,
    builder,
    inventory_snapshots: snapshots,
    documents,
    media,
    mandates,
  });
});

// ---------- PROJECT ASSET UPLOADS (PICTURES & BROCHURES) ----------

apiRouter.post(
  '/uploads/project-asset',
  requireAuth,
  requirePerm('manage_projects', 'OPS', 'BUILDER'),
  async (req: AuthedRequest, res) => {
    try {
      const body = z
        .object({
          filename: z.string().trim().min(1).max(160),
          mime_type: z.string().trim().min(3).max(80),
          content_base64: z.string().min(4),
        })
        .parse(req.body);

      const mime = body.mime_type.toLowerCase();
      const spec = ALLOWED_UPLOAD_MIMES[mime];
      if (!spec) {
        res.status(400).json({ error: 'Only JPG, PNG, WebP images and PDF brochures are allowed.' });
        return;
      }

      const rawBase64 = body.content_base64.replace(/^data:[^;]+;base64,/, '').trim();
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.length === 0) {
        res.status(400).json({ error: 'Uploaded file is empty.' });
        return;
      }
      if (buffer.length > spec.maxBytes) {
        const maxMb = Math.round(spec.maxBytes / (1024 * 1024));
        res.status(413).json({ error: `File exceeds the ${maxMb} MB limit.` });
        return;
      }
      if (!hasValidMagicBytes(buffer, mime)) {
        res.status(400).json({ error: 'File content does not match the declared file type.' });
        return;
      }

      const safeName = `${crypto.randomUUID()}${spec.ext}`;
      await storeUploadedFile('projects', safeName, buffer, mime);

      const cleanOriginalName = path.basename(body.filename).replace(/[^\w.\- ()]/g, '_').slice(0, 120);
      res.status(201).json({
        url: `/api/uploads/${safeName}`,
        mime_type: mime,
        size_bytes: buffer.length,
        original_name: cleanOriginalName,
        kind: spec.kind,
      });
    } catch (err) {
      if (handleZodError(err, res)) return;
      res.status(500).json({ error: 'Failed to store uploaded file.' });
    }
  }
);

apiRouter.get('/uploads/:filename', async (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|pdf)$/i.test(filename)) {
    res.status(400).json({ error: 'Invalid file identifier.' });
    return;
  }
  try {
    const file = await readUploadedFile('projects', filename);
    if (!file) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const mime = EXT_TO_MIME[ext] || file.contentType || 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    if (ext === '.pdf') {
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    }
    res.send(file.buffer);
  } catch {
    res.status(500).json({ error: 'Unable to retrieve file.' });
  }
});

// ---------- PRIVATE PARTNER KYC DOCUMENT UPLOADS ----------

function canManagePartnerKyc(userId: string): boolean {
  const roles = getUserRoles(userId);
  return (
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    userHasPermission(userId, 'manage_verifications')
  );
}

function canViewPartnerKyc(userId: string): boolean {
  const roles = getUserRoles(userId);
  return (
    canManagePartnerKyc(userId) ||
    roles.includes('FINANCE') ||
    userHasPermission(userId, 'manage_leads') ||
    userHasPermission(userId, 'manage_bookings') ||
    userHasPermission(userId, 'view_audit')
  );
}

apiRouter.post('/uploads/kyc-doc', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const userId = req.auth!.user_id;
    const isPartner = Boolean(getPartnerIdForUser(userId));
    if (!isPartner && !canManagePartnerKyc(userId)) {
      res.status(403).json({ error: 'Only partners or verification staff can upload KYC documents.' });
      return;
    }

    const body = z
      .object({
        filename: z.string().trim().min(1).max(160),
        mime_type: z.string().trim().min(3).max(80),
        content_base64: z.string().min(4),
      })
      .parse(req.body);

    const mime = body.mime_type.toLowerCase();
    const spec = ALLOWED_UPLOAD_MIMES[mime];
    if (!spec) {
      res.status(400).json({ error: 'Only JPG, PNG, WebP images and PDF files are allowed for KYC documents.' });
      return;
    }

    const rawBase64 = body.content_base64.replace(/^data:[^;]+;base64,/, '').trim();
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0) {
      res.status(400).json({ error: 'Uploaded file is empty.' });
      return;
    }
    if (buffer.length > spec.maxBytes) {
      const maxMb = Math.round(spec.maxBytes / (1024 * 1024));
      res.status(413).json({ error: `File exceeds the ${maxMb} MB limit.` });
      return;
    }
    if (!hasValidMagicBytes(buffer, mime)) {
      res.status(400).json({ error: 'File content does not match the declared file type.' });
      return;
    }

    const safeName = `${crypto.randomUUID()}${spec.ext}`;
    await storeUploadedFile('kyc', safeName, buffer, mime);

    const cleanOriginalName = path.basename(body.filename).replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    res.status(201).json({
      filename: safeName,
      url: `/api/kyc-files/${safeName}`,
      mime_type: mime,
      size_bytes: buffer.length,
      original_name: cleanOriginalName,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to store KYC document.' });
  }
});

apiRouter.get('/kyc-files/:filename', requireAuth, async (req: AuthedRequest, res) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|pdf)$/i.test(filename)) {
    res.status(400).json({ error: 'Invalid file identifier.' });
    return;
  }

  const userId = req.auth!.user_id;
  const db = getDb();
  const isStaff = canViewPartnerKyc(userId);
  if (!isStaff) {
    const ownPartner = db.partner_profiles.find((p) => p.user_id === userId);
    const ownsFile = Boolean(
      ownPartner &&
        Array.isArray(ownPartner.kyc_documents) &&
        ownPartner.kyc_documents.some(
          (d: Record<string, any>) =>
            d?.filename === filename || d?.url === `/api/kyc-files/${filename}`
        )
    );
    if (!ownsFile) {
      res.status(403).json({ error: 'You do not have access to this KYC document.' });
      return;
    }
  }

  try {
    const file = await readUploadedFile('kyc', filename);
    if (!file) {
      res.status(404).json({ error: 'KYC document file not found.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const mime = EXT_TO_MIME[ext] || file.contentType || 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (ext === '.pdf') {
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    }
    res.send(file.buffer);
  } catch {
    res.status(500).json({ error: 'Unable to retrieve KYC document.' });
  }
});

// Payment receipt proof upload & authenticated serving
apiRouter.post('/uploads/payment-proof', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const userId = req.auth!.user_id;
    const roles = getUserRoles(userId);
    const isPartner = Boolean(getPartnerIdForUser(userId));
    const isBuilder = roles.includes('BUILDER') || getBuilderIdsForUser(userId).length > 0;
    const isStaff =
      roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
      userHasPermission(userId, 'manage_bookings') ||
      userHasPermission(userId, 'manage_finance');

    if (!isPartner && !isBuilder && !isStaff) {
      res.status(403).json({ error: 'Only partners, builders, or booking staff can upload payment proofs.' });
      return;
    }

    const body = z
      .object({
        filename: z.string().trim().min(1).max(160),
        mime_type: z.string().trim().min(3).max(80),
        content_base64: z.string().min(4),
      })
      .parse(req.body);

    const mime = body.mime_type.toLowerCase();
    const spec = ALLOWED_UPLOAD_MIMES[mime];
    if (!spec) {
      res.status(400).json({ error: 'Only JPG, PNG, WebP images and PDF files are allowed for payment proofs.' });
      return;
    }

    const rawBase64 = body.content_base64.replace(/^data:[^;]+;base64,/, '').trim();
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0) {
      res.status(400).json({ error: 'Uploaded file is empty.' });
      return;
    }
    if (buffer.length > spec.maxBytes) {
      const maxMb = Math.round(spec.maxBytes / (1024 * 1024));
      res.status(413).json({ error: `File exceeds the ${maxMb} MB limit.` });
      return;
    }
    if (!hasValidMagicBytes(buffer, mime)) {
      res.status(400).json({ error: 'File content does not match the declared file type.' });
      return;
    }

    const safeName = `${crypto.randomUUID()}${spec.ext}`;
    await storeUploadedFile('payments', safeName, buffer, mime);

    const cleanOriginalName = path.basename(body.filename).replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    res.status(201).json({
      filename: safeName,
      url: `/api/payment-proofs/${safeName}`,
      mime_type: mime,
      size_bytes: buffer.length,
      original_name: cleanOriginalName,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to store payment proof.' });
  }
});

apiRouter.get('/payment-proofs/:filename', requireAuth, async (req: AuthedRequest, res) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|pdf)$/i.test(filename)) {
    res.status(400).json({ error: 'Invalid file identifier.' });
    return;
  }

  const userId = req.auth!.user_id;
  const db = getDb();
  const roles = getUserRoles(userId);
  const isStaff =
    roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
    userHasPermission(userId, 'manage_bookings') ||
    userHasPermission(userId, 'manage_finance') ||
    userHasPermission(userId, 'view_audit');

  if (!isStaff) {
    const partnerId = getPartnerIdForUser(userId);
    const builderIds = getBuilderIdsForUser(userId);
    const matchingBooking = db.bookings.find(
      (b) =>
        Array.isArray(b.payment_history) &&
        b.payment_history.some(
          (ph: Record<string, any>) =>
            ph?.proof_filename === filename || ph?.proof_url === `/api/payment-proofs/${filename}`
        )
    );
    if (!matchingBooking) {
      res.status(404).json({ error: 'Payment proof not found.' });
      return;
    }
    const lead = db.leads.find((l) => l.lead_id === matchingBooking.lead_id);
    const project = db.projects.find((p) => p.project_id === matchingBooking.project_id);
    const ownsAsPartner = Boolean(
      partnerId && (lead?.partner_id === partnerId || matchingBooking.booked_by_partner_id === partnerId)
    );
    const ownsAsBuilder = Boolean(project && builderIds.includes(project.builder_id));
    if (!ownsAsPartner && !ownsAsBuilder) {
      res.status(403).json({ error: 'You do not have access to this payment proof.' });
      return;
    }
  }

  try {
    const file = await readUploadedFile('payments', filename);
    if (!file) {
      res.status(404).json({ error: 'Payment proof file not found.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const mime = EXT_TO_MIME[ext] || file.contentType || 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (ext === '.pdf') {
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    }
    res.send(file.buffer);
  } catch {
    res.status(500).json({ error: 'Unable to retrieve payment proof.' });
  }
});

apiRouter.post('/partners/kyc-documents', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        partner_id: z.string().min(1).optional(),
        pan_ref: z.string().trim().max(40).optional(),
        gst_ref: z.string().trim().max(40).optional(),
        rera_ref: z.string().trim().max(80).optional(),
        documents: z
          .array(
            z.object({
              doc_type: z.enum(['PAN_CARD', 'AADHAAR_ID', 'RERA_CERT', 'BANK_CHEQUE', 'GST_CERT', 'OTHER']),
              title: z.string().trim().min(1).max(120),
              filename: z.string().regex(/^[a-f0-9-]+\.(jpg|jpeg|png|webp|pdf)$/i),
              mime_type: z.string().trim().min(3).max(80),
            })
          )
          .max(12)
          .default([]),
      })
      .parse(req.body);

    const userId = req.auth!.user_id;
    const db = getDb();
    const isStaff = canManagePartnerKyc(userId);
    const targetPartnerId = body.partner_id && isStaff ? body.partner_id : getPartnerIdForUser(userId);
    if (!targetPartnerId) {
      res.status(403).json({ error: 'Partner profile not found for this account.' });
      return;
    }

    const existingPartner = db.partner_profiles.find((p) => p.partner_id === targetPartnerId);
    if (!existingPartner) {
      res.status(404).json({ error: 'Partner not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const newDocs = body.documents.map((d) => ({
      doc_id: crypto.randomUUID(),
      doc_type: d.doc_type,
      title: d.title,
      filename: d.filename,
      url: `/api/kyc-files/${d.filename}`,
      mime_type: d.mime_type,
      uploaded_by: userId,
      uploaded_at: nowIso,
    }));

    const existingDocs = Array.isArray(existingPartner.kyc_documents) ? existingPartner.kyc_documents : [];
    const mergedDocs = [...existingDocs, ...newDocs];

    const updated = await updateDoc(
      'partner_profiles',
      (p) => p.partner_id === targetPartnerId,
      (p) => ({
        ...p,
        pan_ref: body.pan_ref !== undefined ? (body.pan_ref.trim().toUpperCase() || null) : p.pan_ref,
        gst_ref: body.gst_ref !== undefined ? (body.gst_ref.trim().toUpperCase() || null) : p.gst_ref,
        rera_ref: body.rera_ref !== undefined ? (body.rera_ref.trim() || null) : p.rera_ref,
        kyc_documents: mergedDocs,
      })
    );

    await writeAudit(userId, 'partner_profiles', targetPartnerId, 'KYC_DOCUMENTS_UPDATED', null, {
      added_count: newDocs.length,
      total_docs: mergedDocs.length,
    });

    res.status(201).json({
      partner: updated,
      kyc_documents: mergedDocs,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to save KYC documents.' });
  }
});

apiRouter.post('/partners/submit-kyc', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        pan_ref: z.string().trim().max(40).optional(),
        gst_ref: z.string().trim().max(40).optional(),
        rera_ref: z.string().trim().max(80).optional(),
      })
      .parse(req.body || {});

    const userId = req.auth!.user_id;
    const db = getDb();
    const partnerId = getPartnerIdForUser(userId);
    if (!partnerId) {
      res.status(403).json({ error: 'Partner profile not found for this account.' });
      return;
    }

    const partner = db.partner_profiles.find((p) => p.partner_id === partnerId);
    if (!partner) {
      res.status(404).json({ error: 'Partner not found.' });
      return;
    }

    const docs = Array.isArray(partner.kyc_documents) ? partner.kyc_documents : [];
    if (docs.length === 0) {
      res.status(400).json({ error: 'Please upload at least one KYC document before submitting for verification.' });
      return;
    }

    if (partner.kyc_status === 'VERIFIED') {
      res.status(409).json({ error: 'Your KYC is already verified.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updated = await updateDoc(
      'partner_profiles',
      (p) => p.partner_id === partnerId,
      (p) => ({
        ...p,
        pan_ref: body.pan_ref !== undefined ? (body.pan_ref.trim().toUpperCase() || p.pan_ref || null) : p.pan_ref,
        gst_ref: body.gst_ref !== undefined ? (body.gst_ref.trim().toUpperCase() || p.gst_ref || null) : p.gst_ref,
        rera_ref: body.rera_ref !== undefined ? (body.rera_ref.trim() || p.rera_ref || null) : p.rera_ref,
        kyc_status: 'PENDING',
        kyc_submitted_at: nowIso,
      })
    );

    // Notify Master/Admin verification staff
    const staffUserIds = Array.from(
      new Set(
        db.users
          .filter((u) => {
            const roles = getUserRoles(u.user_id);
            return roles.includes('MASTER') || roles.includes('OPS') || userHasPermission(u.user_id, 'manage_verifications');
          })
          .map((u) => u.user_id)
      )
    );
    for (const staffId of staffUserIds) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: staffId,
        channel: 'PUSH',
        template_code: 'KYC_SUBMITTED',
        summary: `${partner.display_name} submitted ${docs.length} KYC document(s) for verification review.`,
        status: 'SENT',
        sent_at: nowIso,
      });
    }

    await writeAudit(
      userId,
      'partner_profiles',
      partnerId,
      'KYC_SUBMITTED_FOR_REVIEW',
      { kyc_status: partner.kyc_status },
      { kyc_status: 'PENDING', kyc_submitted_at: nowIso, doc_count: docs.length }
    );

    res.json({
      partner: updated,
      kyc_status: 'PENDING',
      kyc_submitted_at: nowIso,
      tds_info: resolvePartnerTdsInfo(updated),
      message: 'KYC submitted to Admin Verification Queue for review.',
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to submit KYC for verification.' });
  }
});

// ---------- PARTNER ACCOUNT, DIRECT INVENTORY BOOKING & PROJECTED INCOME ----------

function getActiveMandateForProject(projectId: string, db = getDb()) {
  const mandate =
    db.commission_mandates.find((m) => m.project_id === projectId && m.status === 'ACTIVE') ||
    null;
  const activeVersion = mandate
    ? db.mandate_versions
        .filter((mv) => mv.mandate_id === mandate.mandate_id)
        .sort((a, b) => Number(b.version_no) - Number(a.version_no))
        .find((mv) => mv.status === 'ACTIVE') || null
    : null;
  return { mandate, activeVersion };
}

function buildTierStatus(partnerId: string) {
  const tierProgram = getTierProgram();
  const bookingsCount = getPartnerConfirmedBookings(partnerId);
  const { current, next, remaining } = resolvePartnerTier(bookingsCount, tierProgram);
  return {
    tierProgram,
    tier: {
      enabled: tierProgram.enabled,
      bookings_count: bookingsCount,
      current_code: current?.code || null,
      current_name: current?.name || null,
      current_share_pct: current?.share_pct ? String(current.share_pct) : null,
      next_code: next?.code || null,
      next_name: next?.name || null,
      next_min_bookings: next ? Number(next.min_bookings) : null,
      remaining_bookings: remaining,
    },
    currentTier: current,
  };
}

function resolvePartnerTdsInfo(partner: Record<string, any> | null | undefined) {
  const hasPanRef = Boolean(partner?.pan_ref && String(partner.pan_ref).trim().length >= 5);
  const hasPanDoc = Boolean(
    partner &&
      Array.isArray(partner.kyc_documents) &&
      partner.kyc_documents.some((d: Record<string, any>) => d?.doc_type === 'PAN_CARD')
  );
  const panAttached = hasPanRef || hasPanDoc;
  const kycApproved = partner?.kyc_status === 'VERIFIED';
  const eligible5 = panAttached && kycApproved;
  return {
    tds_pct: eligible5 ? '5.00' : '20.00',
    pan_attached: panAttached,
    kyc_approved: kycApproved,
    pan_verified_for_5pct: eligible5,
    reason: eligible5
      ? 'PAN attached & KYC approved — 5% TDS applies automatically'
      : !panAttached
      ? 'PAN card not submitted — 20% TDS applies automatically'
      : 'PAN submitted & pending approval — 20% TDS applies until approved',
  };
}

function computePartnerBookingIncome(
  booking: Record<string, any>,
  lead: Record<string, any> | undefined,
  db = getDb(),
  precomputedTier?: ReturnType<typeof buildTierStatus>
) {
  const lockedMv = lead
    ? db.mandate_versions.find((v) => v.mandate_version_id === lead.mandate_version_id)
    : null;
  const rateType = (lockedMv?.rate_type || lead?.snapshot_rate_type || 'PERCENTAGE') as
    | 'PERCENTAGE'
    | 'FIXED'
    | 'PER_SQYD'
    | 'PER_UNIT';
  const rateValue = String(lockedMv?.rate_value || lead?.snapshot_rate_value || '0');
  const calculationBasis = (lockedMv?.calculation_basis || lead?.snapshot_basis || 'BOOKING_VALUE') as
    | 'BOOKING_VALUE'
    | 'AMOUNT_COLLECTED'
    | 'REGISTERED_VALUE'
    | 'AREA'
    | 'UNIT';

  const existingCommission = db.commission_records.find((c) => c.booking_id === booking.booking_id) || null;
  const partnerId = lead?.partner_id || booking.booked_by_partner_id || '';
  const partner = partnerId
    ? db.partner_profiles.find((p) => p.partner_id === partnerId)
    : null;
  const tdsPct = resolvePartnerTdsInfo(partner).tds_pct;
  const tierInfo = precomputedTier || (partnerId ? buildTierStatus(partnerId) : null);

  if (existingCommission) {
    const partnerAmt = String(existingCommission.partner_amount);
    const tdsWithheld = pctOf(partnerAmt, tdsPct);
    const netPartner = subDec(partnerAmt, tdsWithheld);
    const tierCode = existingCommission.applied_tier_code || tierInfo?.currentTier?.code || null;
    const tierMatch = tierCode
      ? tierInfo?.tierProgram.tiers.find((t: any) => t.code === tierCode)
      : null;
    return {
      locked_mandate_version_no: lockedMv?.version_no || null,
      rate_type: rateType,
      rate_value: rateValue,
      calculation_basis: calculationBasis,
      applied_tier_code: tierCode,
      applied_tier_name: tierMatch?.name || (tierCode ? String(tierCode) : null),
      applied_partner_share_pct: String(
        existingCommission.applied_partner_share_pct ||
          tierInfo?.currentTier?.share_pct ||
          lockedMv?.partner_share_pct ||
          lead?.snapshot_partner_share_pct ||
          '85.00'
      ),
      gross_commission: String(existingCommission.gross_commission),
      partner_amount: partnerAmt,
      platform_amount: String(existingCommission.platform_amount),
      tds_pct: tdsPct,
      tds_withheld: tdsWithheld,
      net_partner_payable: netPartner,
      commission_finalized: true,
    };
  }

  let partnerSharePct = String(
    lockedMv?.partner_share_pct || lead?.snapshot_partner_share_pct || '85.00'
  );
  let platformFeePct = String(
    lockedMv?.platform_fee_pct || lead?.snapshot_platform_fee_pct || '15.00'
  );
  let appliedTierCode: string | null = null;
  let appliedTierName: string | null = null;

  if (tierInfo?.tierProgram.enabled && tierInfo.currentTier?.share_pct) {
    appliedTierCode = tierInfo.currentTier.code;
    appliedTierName = tierInfo.currentTier.name;
    partnerSharePct = String(tierInfo.currentTier.share_pct);
    platformFeePct = formatDecimal(parseDecimal('100.00') - parseDecimal(partnerSharePct));
  }

  const snapshot = calculateCommissionSnapshot({
    rate_type: rateType,
    rate_value: rateValue,
    calculation_basis: calculationBasis,
    partner_share_pct: partnerSharePct,
    platform_fee_pct: platformFeePct,
    eligible_base: String(booking.sale_value || '0'),
    area_sqyd: String(booking.area_sqyd || '1'),
    units: '1',
    tds_pct: tdsPct,
  });

  return {
    locked_mandate_version_no: lockedMv?.version_no || null,
    rate_type: rateType,
    rate_value: rateValue,
    calculation_basis: calculationBasis,
    applied_tier_code: appliedTierCode,
    applied_tier_name: appliedTierName,
    applied_partner_share_pct: partnerSharePct,
    gross_commission: snapshot.gross_commission,
    partner_amount: snapshot.partner_amount,
    platform_amount: snapshot.platform_amount,
    tds_pct: tdsPct,
    tds_withheld: snapshot.tds_withheld,
    net_partner_payable: snapshot.net_partner_payable,
    commission_finalized: false,
  };
}

apiRouter.get('/partners/me', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const userId = req.auth!.user_id;
  const user = db.users.find((u) => u.user_id === userId);
  const partner = db.partner_profiles.find((p) => p.user_id === userId);
  if (!user || !partner) {
    res.status(404).json({ error: 'No partner profile found for this account.' });
    return;
  }

  const tierStatus = buildTierStatus(partner.partner_id);
  const partnerLeadIds = new Set(
    db.leads.filter((l) => l.partner_id === partner.partner_id).map((l) => l.lead_id)
  );

  const bookings = db.bookings
    .filter(
      (b) =>
        b.status !== 'CANCELLED' &&
        (partnerLeadIds.has(b.lead_id) || b.booked_by_partner_id === partner.partner_id)
    )
    .sort((a, b) => new Date(b.booked_at).getTime() - new Date(a.booked_at).getTime())
    .map((b) => {
      const lead = db.leads.find((l) => l.lead_id === b.lead_id);
      const project = db.projects.find((p) => p.project_id === b.project_id);
      const customer = lead ? db.customers.find((c) => c.customer_id === lead.customer_id) : null;
      const paymentStatus: 'PENDING' | 'PAID' =
        b.payment_status === 'PAID' || b.status === 'SOLD' ? 'PAID' : 'PENDING';
      let inventoryStatus: 'AVAILABLE' | 'REQUESTED' | 'BOOKED' | 'SOLD' =
        paymentStatus === 'PAID' || b.status === 'SOLD' ? 'SOLD' : 'BOOKED';

      if (b.inventory_kind === 'PLOT' && b.inventory_id) {
        const pl = (db.plot_units || []).find((x) => x.plot_id === b.inventory_id);
        if (pl?.status) inventoryStatus = pl.status;
      } else if (b.inventory_kind === 'UNIT' && b.inventory_id) {
        const tu = (db.tower_units || []).find((x) => x.unit_id === b.inventory_id);
        if (tu?.status) inventoryStatus = tu.status;
      }

      const income = computePartnerBookingIncome(b, lead, db, tierStatus);
      const paymentMetrics = resolveBookingPaymentMetrics(b, project);

      return {
        booking_id: b.booking_id,
        booking_ref: b.booking_ref,
        lead_id: b.lead_id,
        lead_ref: lead?.lead_ref || '',
        project_id: b.project_id,
        project_name: project?.project_name || 'Project',
        project_city: project?.city || '',
        customer_name: customer?.full_name || 'Client',
        unit_ref: b.unit_ref,
        area_sqyd: String(b.area_sqyd || '0.00'),
        inventory_kind: b.inventory_kind || null,
        inventory_id: b.inventory_id || null,
        booked_at: b.booked_at,
        sale_value: String(b.sale_value || '0.00'),
        currency: b.currency || 'INR',
        status: b.status,
        inventory_status: inventoryStatus,
        payment_status: paymentStatus,
        paid_at: b.paid_at || null,
        ...paymentMetrics,
        ...income,
        assigned_managers: project
          ? resolveAssignedManagersForProject(project.builder_id, project.project_id, db)
          : [],
        payment_history: Array.isArray(b.payment_history) ? b.payment_history : [],
      };
    });

  const pendingBookings = bookings.filter((b) => b.payment_status !== 'PAID' && b.inventory_status !== 'SOLD');
  const soldBookings = bookings.filter((b) => b.payment_status === 'PAID' || b.inventory_status === 'SOLD');

  const incomeSummary = {
    booked_count: pendingBookings.length,
    sold_count: soldBookings.length,
    total_sale_value: sumDec(bookings.map((b) => b.sale_value)),
    projected_pending_partner: sumDec(pendingBookings.map((b) => b.partner_amount)),
    projected_pending_net: sumDec(pendingBookings.map((b) => b.net_partner_payable)),
    sold_confirmed_partner: sumDec(soldBookings.map((b) => b.partner_amount)),
    sold_confirmed_net: sumDec(soldBookings.map((b) => b.net_partner_payable)),
    total_partner_income: sumDec(bookings.map((b) => b.partner_amount)),
    total_net_income: sumDec(bookings.map((b) => b.net_partner_payable)),
  };

  const consentRequests = (db.booking_consent_requests || [])
    .filter((cr) => cr.partner_id === partner.partner_id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((cr) => {
      const isExpired =
        cr.status === 'PENDING' && new Date(cr.expires_at).getTime() < Date.now();
      return {
        consent_request_id: cr.consent_request_id,
        project_id: cr.project_id,
        project_name: cr.project_name,
        project_city: cr.project_city || '',
        inventory_kind: cr.inventory_kind,
        inventory_id: cr.inventory_id,
        unit_ref: cr.unit_ref,
        size_label: cr.size_label,
        customer_name: cr.customer_name,
        customer_email: cr.customer_email,
        status: isExpired ? 'EXPIRED' : cr.status,
        email_delivery_mode: cr.email_delivery_mode || 'preview',
        booking_ref: cr.booking_ref || null,
        created_at: cr.created_at,
        expires_at: cr.expires_at,
        confirmed_at: cr.confirmed_at || null,
        declined_at: cr.declined_at || null,
        last_sent_at: cr.last_sent_at || cr.created_at,
      };
    });

  res.json({
    user: {
      user_id: user.user_id,
      full_name: user.full_name,
      email: user.email,
      mobile: user.mobile || null,
      status: user.status,
    },
    partner: {
      partner_id: partner.partner_id,
      display_name: partner.display_name,
      partner_type: partner.partner_type,
      kyc_status: partner.kyc_status,
      kyc_submitted_at: partner.kyc_submitted_at || null,
      pan_ref: partner.pan_ref || null,
      gst_ref: partner.gst_ref || null,
      rera_ref: partner.rera_ref || null,
      referral_code: getPartnerReferralCode(partner),
      created_at: partner.created_at,
      kyc_documents: Array.isArray(partner.kyc_documents) ? partner.kyc_documents : [],
    },
    tier: tierStatus.tier,
    tds_info: resolvePartnerTdsInfo(partner),
    income_summary: incomeSummary,
    bookings,
    consent_requests: consentRequests,
  });
});

function resolveBookingPaymentMetrics(booking: Record<string, any>, project?: Record<string, any> | null) {
  const releaseRaw = Number(booking.commission_release_pct ?? project?.commission_release_pct ?? 25);
  const commission_release_pct = Number.isFinite(releaseRaw)
    ? Math.max(1, Math.min(100, Math.round(releaseRaw)))
    : 25;
  const saleVal = Number(booking.sale_value || 0);
  const isPaid = booking.payment_status === 'PAID' || booking.status === 'SOLD';
  const rawPaid = isPaid ? saleVal : Number(booking.client_paid_amount || 0);
  const safePaid = Number.isFinite(rawPaid) && rawPaid > 0 ? Math.min(saleVal > 0 ? saleVal : rawPaid, rawPaid) : 0;
  const client_paid_pct =
    isPaid
      ? 100
      : saleVal > 0
      ? Math.min(100, Math.round((safePaid / saleVal) * 10000) / 100)
      : 0;
  const client_paid_amount = formatDecimal(parseDecimal(safePaid.toFixed(2)));
  const commission_release_eligible = Boolean(
    booking.commission_release_eligible || client_paid_pct >= commission_release_pct
  );

  return {
    commission_release_pct,
    client_paid_amount,
    client_paid_pct,
    commission_release_eligible,
    commission_release_reached_at: booking.commission_release_reached_at || null,
  };
}

apiRouter.get('/partners/commission-alerts', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const partnerId = getPartnerIdForUser(req.auth!.user_id);
  if (!partnerId) {
    res.json({ alerts: [] });
    return;
  }

  const tierStatus = buildTierStatus(partnerId);
  const partnerLeadIds = new Set(
    db.leads.filter((l) => l.partner_id === partnerId).map((l) => l.lead_id)
  );

  const alerts = db.bookings
    .filter((b) => {
      if (b.status === 'CANCELLED') return false;
      if (!partnerLeadIds.has(b.lead_id) && b.booked_by_partner_id !== partnerId) return false;
      if (b.commission_release_popup_seen_at) return false;
      const project = db.projects.find((p) => p.project_id === b.project_id);
      const metrics = resolveBookingPaymentMetrics(b, project);
      return metrics.commission_release_eligible;
    })
    .sort(
      (a, b) =>
        new Date(b.commission_release_reached_at || b.booked_at).getTime() -
        new Date(a.commission_release_reached_at || a.booked_at).getTime()
    )
    .map((b) => {
      const lead = db.leads.find((l) => l.lead_id === b.lead_id);
      const project = db.projects.find((p) => p.project_id === b.project_id);
      const customer = lead ? db.customers.find((c) => c.customer_id === lead.customer_id) : null;
      const metrics = resolveBookingPaymentMetrics(b, project);
      const income = computePartnerBookingIncome(b, lead, db, tierStatus);
      return {
        booking_id: b.booking_id,
        booking_ref: b.booking_ref,
        project_name: project?.project_name || 'Project',
        project_city: project?.city || '',
        unit_ref: b.unit_ref,
        customer_name: customer?.full_name || 'Client',
        client_paid_amount: metrics.client_paid_amount,
        sale_value: String(b.sale_value || '0.00'),
        client_paid_pct: metrics.client_paid_pct,
        commission_release_pct: metrics.commission_release_pct,
        partner_amount: income.partner_amount,
        net_partner_payable: income.net_partner_payable,
        applied_tier_name: income.applied_tier_name,
        applied_partner_share_pct: income.applied_partner_share_pct,
        reached_at: metrics.commission_release_reached_at || b.paid_at || b.booked_at,
      };
    });

  res.json({ alerts });
});

apiRouter.post('/partners/commission-alerts/:bookingId/dismiss', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const partnerId = getPartnerIdForUser(req.auth!.user_id);
    if (!partnerId) {
      res.status(403).json({ error: 'Partner account required.' });
      return;
    }
    const booking = db.bookings.find((b) => b.booking_id === req.params.bookingId);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const lead = db.leads.find((l) => l.lead_id === booking.lead_id);
    if (lead?.partner_id !== partnerId && booking.booked_by_partner_id !== partnerId) {
      res.status(403).json({ error: 'Not authorized for this booking.' });
      return;
    }
    const nowIso = new Date().toISOString();
    await updateDoc(
      'bookings',
      (b) => b.booking_id === booking.booking_id,
      (b) => ({
        ...b,
        commission_release_popup_seen_at: nowIso,
      })
    );
    res.json({ dismissed: true });
  } catch {
    res.status(500).json({ error: 'Failed to dismiss alert.' });
  }
});

apiRouter.get('/partners/new-project-alerts', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const partnerId = getPartnerIdForUser(req.auth!.user_id);
  if (!partnerId) {
    res.json({ alerts: [] });
    return;
  }
  const partner = db.partner_profiles.find((p) => p.partner_id === partnerId);
  const seenIds = new Set<string>(
    Array.isArray(partner?.seen_project_alert_ids)
      ? partner.seen_project_alert_ids.map((id: unknown) => String(id))
      : []
  );

  const alerts = db.projects
    .filter((p) => {
      if (!p.announce_to_partners) return false;
      if (seenIds.has(String(p.project_id))) return false;
      return isProjectPubliclyLive(p, db);
    })
    .sort(
      (a, b) =>
        new Date(b.announced_at || b.approved_at || b.created_at).getTime() -
        new Date(a.announced_at || a.approved_at || a.created_at).getTime()
    )
    .map((p) => {
      const builder = db.builders.find((b) => b.builder_id === p.builder_id);
      const { activeVersion } = getActiveMandateForProject(p.project_id, db);
      const availableUnits =
        p.category === 'PLOTS'
          ? (db.plot_units || []).filter((pl) => pl.project_id === p.project_id && pl.status === 'AVAILABLE').length
          : (db.tower_units || []).filter((tu) => tu.project_id === p.project_id && tu.status === 'AVAILABLE').length;
      const resolvedMrp = p.mrp_per_sqyd ?? p.price_per_sqyd ?? null;
      return {
        project_id: p.project_id,
        project_name: p.project_name,
        builder_name: builder?.brand_name || 'Verified Developer',
        city: p.city || '',
        address: p.address || '',
        category: p.category,
        build_type: resolveProjectBuildType(p),
        rera_ref: p.rera_ref || '',
        cover_image_url: p.cover_image_url || '',
        summary: p.summary || '',
        price_per_sqyd: resolvedMrp ? String(resolvedMrp) : null,
        freelancer_rate_per_sqyd: p.freelancer_rate_per_sqyd ? String(p.freelancer_rate_per_sqyd) : null,
        available_units: availableUnits,
        commission_rate_type: activeVersion?.rate_type || null,
        commission_rate_value: activeVersion?.rate_value ? String(activeVersion.rate_value) : null,
        commission_basis: activeVersion?.calculation_basis || null,
        partner_share_pct: activeVersion?.partner_share_pct ? String(activeVersion.partner_share_pct) : null,
        protection_days: activeVersion?.protection_days ? Number(activeVersion.protection_days) : null,
        approved_at: p.announced_at || p.approved_at || p.created_at,
      };
    });

  res.json({ alerts });
});

apiRouter.post('/partners/new-project-alerts/:projectId/dismiss', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const partnerId = getPartnerIdForUser(req.auth!.user_id);
    if (!partnerId) {
      res.status(403).json({ error: 'Partner account required.' });
      return;
    }
    const project = db.projects.find((p) => p.project_id === req.params.projectId);
    if (!project || !isProjectPubliclyLive(project, db)) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    await updateDoc(
      'partner_profiles',
      (p) => p.partner_id === partnerId,
      (p) => {
        const existing: string[] = Array.isArray(p.seen_project_alert_ids)
          ? p.seen_project_alert_ids.map((id: unknown) => String(id))
          : [];
        return {
          ...p,
          seen_project_alert_ids: Array.from(new Set([...existing, String(project.project_id)])),
        };
      }
    );
    res.json({ dismissed: true });
  } catch {
    res.status(500).json({ error: 'Failed to dismiss project alert.' });
  }
});

apiRouter.patch('/partners/me', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        full_name: z.string().trim().min(2).max(120).optional(),
        display_name: z.string().trim().min(2).max(120).optional(),
        mobile: z.string().trim().max(18).optional().or(z.literal('')),
        partner_type: z.enum(['FREELANCER', 'CONSULTANT', 'DEALER']).optional(),
        pan_ref: z.string().trim().max(40).optional().or(z.literal('')),
        gst_ref: z.string().trim().max(40).optional().or(z.literal('')),
        rera_ref: z.string().trim().max(80).optional().or(z.literal('')),
      })
      .parse(req.body);

    const db = getDb();
    const userId = req.auth!.user_id;
    const user = db.users.find((u) => u.user_id === userId);
    const partner = db.partner_profiles.find((p) => p.user_id === userId);
    if (!user || !partner) {
      res.status(404).json({ error: 'No partner profile found for this account.' });
      return;
    }

    let nextMobile: string | null = user.mobile || null;
    if (body.mobile !== undefined) {
      const cleaned = body.mobile.trim();
      if (cleaned) {
        const norm = normalizeMobile(cleaned);
        if (norm.length < 10) {
          res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
          return;
        }
        const conflict = db.users.find(
          (u) => u.user_id !== userId && u.mobile && normalizeMobile(u.mobile) === norm
        );
        if (conflict) {
          res.status(409).json({ error: 'Another account already uses this mobile number.' });
          return;
        }
        nextMobile = cleaned;
      } else {
        nextMobile = null;
      }
    }

    const updatedUser = await updateDoc(
      'users',
      (u) => u.user_id === userId,
      (u) => ({
        ...u,
        full_name: body.full_name ?? u.full_name,
        mobile: nextMobile,
      })
    );

    const updatedPartner = await updateDoc(
      'partner_profiles',
      (p) => p.partner_id === partner.partner_id,
      (p) => ({
        ...p,
        display_name: body.display_name ?? body.full_name ?? p.display_name,
        partner_type: body.partner_type ?? p.partner_type,
        pan_ref: body.pan_ref !== undefined ? (body.pan_ref.trim().toUpperCase() || null) : p.pan_ref,
        gst_ref: body.gst_ref !== undefined ? (body.gst_ref.trim().toUpperCase() || null) : p.gst_ref,
        rera_ref: body.rera_ref !== undefined ? (body.rera_ref.trim() || null) : p.rera_ref,
      })
    );

    await writeAudit(
      userId,
      'partner_profiles',
      partner.partner_id,
      'PARTNER_PROFILE_UPDATED',
      {
        full_name: user.full_name,
        mobile: user.mobile || null,
        display_name: partner.display_name,
        partner_type: partner.partner_type,
        pan_ref: partner.pan_ref || null,
        gst_ref: partner.gst_ref || null,
        rera_ref: partner.rera_ref || null,
      },
      {
        full_name: updatedUser?.full_name,
        mobile: updatedUser?.mobile || null,
        display_name: updatedPartner?.display_name,
        partner_type: updatedPartner?.partner_type,
        pan_ref: updatedPartner?.pan_ref || null,
        gst_ref: updatedPartner?.gst_ref || null,
        rera_ref: updatedPartner?.rera_ref || null,
      }
    );

    res.json({
      user: {
        user_id: updatedUser?.user_id,
        full_name: updatedUser?.full_name,
        email: updatedUser?.email,
        mobile: updatedUser?.mobile || null,
        status: updatedUser?.status,
      },
      partner: updatedPartner,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update partner profile.' });
  }
});

function hashConsentToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function buildConsentBaseUrl(req: AuthedRequest): string {
  if (env.appUrl) return env.appUrl;
  const protoHeader = req.get('x-forwarded-proto');
  const proto = protoHeader ? protoHeader.split(',')[0].trim() : req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${env.port}`;
  return `${proto}://${host}`;
}

function buildInventorySizeLabel(kind: 'PLOT' | 'UNIT', item: Record<string, any>): string {
  if (kind === 'PLOT') {
    return `${Number(item.size_sqyd)} sq yd`;
  }
  const area = String(item.area_sqft || '').trim();
  return area || `${item.phase} · ${item.tower} · ${item.unit_no}`;
}

apiRouter.post('/partners/book-inventory', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        inventory_kind: z.enum(['PLOT', 'UNIT']),
        inventory_id: z.string().min(1),
        customer_name: z.string().trim().min(2).max(120),
        customer_mobile: z.string().trim().min(10).max(18),
        customer_email: z.string().trim().email('Please enter a valid customer email address.').max(160),
      })
      .parse(req.body);

    const db = getDb();
    const userId = req.auth!.user_id;
    const partnerId = getPartnerIdForUser(userId);
    if (!partnerId) {
      res.status(403).json({ error: 'Only registered partner accounts can request inventory bookings.' });
      return;
    }

    const isPlot = body.inventory_kind === 'PLOT';
    const item = isPlot
      ? (db.plot_units || []).find((pl) => pl.plot_id === body.inventory_id)
      : (db.tower_units || []).find((tu) => tu.unit_id === body.inventory_id);

    if (!item) {
      res.status(404).json({ error: isPlot ? 'Plot not found.' : 'Unit not found.' });
      return;
    }
    if (item.status !== 'AVAILABLE') {
      res.status(409).json({
        error: `This ${isPlot ? 'plot' : 'unit'} is no longer available (current status: ${item.status}).`,
      });
      return;
    }

    const project = db.projects.find((p) => p.project_id === item.project_id);
    if (!project || !isProjectPubliclyLive(project, db)) {
      res.status(409).json({
        error: 'Bookings are allowed only on approved live projects from verified builders.',
      });
      return;
    }

    const { mandate, activeVersion } = getActiveMandateForProject(project.project_id, db);
    if (!mandate || !activeVersion) {
      res.status(409).json({
        error: 'No active commission mandate is configured for this project yet.',
      });
      return;
    }

    // Verify authoritative pricing exists server-side (never sent to customer in consent email!)
    let areaSqyd = '0.00';
    let unitRef = '';
    if (isPlot) {
      if (!project.price_per_sqyd || parseDecimal(project.price_per_sqyd) <= 0n) {
        res.status(409).json({
          error: 'The builder has not set a price per sq yd for this plotting project yet.',
        });
        return;
      }
      areaSqyd = formatDecimal(parseDecimal(item.size_sqyd));
      unitRef = `Plot ${item.plot_no}`;
    } else {
      if (!item.selling_price || parseDecimal(item.selling_price) <= 0n) {
        res.status(409).json({
          error: 'The builder has not set a selling price for this unit yet.',
        });
        return;
      }
      unitRef = `${item.phase} · ${item.tower} · ${item.unit_no}`;
    }

    const sizeLabel = buildInventorySizeLabel(body.inventory_kind, item);
    const emailNorm = normalizeEmail(body.customer_email);
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + 72 * 3_600_000).toISOString();
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashConsentToken(rawToken);
    const consentUrl = `${buildConsentBaseUrl(req)}/?consent=${rawToken}`;

    const emailResult = await sendBookingConsentEmail({
      to: emailNorm,
      customerName: body.customer_name,
      projectName: project.project_name,
      unitRef,
      sizeLabel,
      consentUrl,
      expiresAtIso,
    });

    const requestId = crypto.randomUUID();
    const consentDoc = await appendDoc('booking_consent_requests', {
      _id: requestId,
      consent_request_id: requestId,
      token_hash: tokenHash,
      partner_id: partnerId,
      partner_user_id: userId,
      project_id: project.project_id,
      project_name: project.project_name,
      project_city: project.city || '',
      inventory_kind: body.inventory_kind,
      inventory_id: body.inventory_id,
      unit_ref: unitRef,
      size_label: sizeLabel,
      area_sqyd: areaSqyd,
      customer_name: body.customer_name,
      customer_mobile: body.customer_mobile,
      customer_email: emailNorm,
      status: 'PENDING',
      email_delivery_mode: emailResult.mode,
      booking_id: null,
      booking_ref: null,
      created_at: nowIso,
      expires_at: expiresAtIso,
      confirmed_at: null,
      declined_at: null,
      last_sent_at: nowIso,
    });

    await appendDoc('notifications', {
      _id: crypto.randomUUID(),
      notification_id: crypto.randomUUID(),
      user_id: userId,
      channel: 'EMAIL',
      template_code: 'BOOKING_CONSENT_SENT',
      summary: `Consent form prepared for ${emailNorm} (${project.project_name} · ${unitRef} · ${sizeLabel}). Inventory will be booked once customer confirms.`,
      status: emailResult.delivered ? 'SENT' : 'QUEUED',
      sent_at: nowIso,
    });

    await writeAudit(userId, 'booking_consent_requests', requestId, 'BOOKING_CONSENT_REQUESTED', null, {
      project_id: project.project_id,
      inventory_kind: body.inventory_kind,
      inventory_id: body.inventory_id,
      unit_ref: unitRef,
      size_label: sizeLabel,
      customer_email: emailNorm,
      email_delivery_mode: emailResult.mode,
    });

    res.status(201).json({
      consent_request: {
        consent_request_id: consentDoc.consent_request_id,
        project_name: consentDoc.project_name,
        project_city: consentDoc.project_city,
        unit_ref: consentDoc.unit_ref,
        size_label: consentDoc.size_label,
        customer_name: consentDoc.customer_name,
        customer_email: consentDoc.customer_email,
        status: consentDoc.status,
        expires_at: consentDoc.expires_at,
        email_delivery_mode: emailResult.mode,
      },
      email_delivered: emailResult.delivered,
      email_mode: emailResult.mode,
      email_error: emailResult.error || null,
      consent_url: emailResult.mode === 'preview' ? consentUrl : null,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to send booking consent form.' });
  }
});

apiRouter.post('/partners/consent-requests/:id/resend', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const userId = req.auth!.user_id;
    const partnerId = getPartnerIdForUser(userId);
    const existing = (db.booking_consent_requests || []).find(
      (cr) => cr.consent_request_id === req.params.id
    );
    if (!existing) {
      res.status(404).json({ error: 'Consent request not found.' });
      return;
    }
    if (existing.partner_id !== partnerId && existing.partner_user_id !== userId) {
      res.status(403).json({ error: 'You can only resend your own consent requests.' });
      return;
    }
    if (existing.status !== 'PENDING') {
      res.status(409).json({ error: `This consent request is already ${existing.status.toLowerCase()}.` });
      return;
    }

    const item =
      existing.inventory_kind === 'PLOT'
        ? (db.plot_units || []).find((pl) => pl.plot_id === existing.inventory_id)
        : (db.tower_units || []).find((tu) => tu.unit_id === existing.inventory_id);
    if (!item || item.status !== 'AVAILABLE') {
      res.status(409).json({ error: 'This inventory is no longer available.' });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashConsentToken(rawToken);
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + 72 * 3_600_000).toISOString();
    const consentUrl = `${buildConsentBaseUrl(req)}/?consent=${rawToken}`;

    const emailResult = await sendBookingConsentEmail({
      to: existing.customer_email,
      customerName: existing.customer_name,
      projectName: existing.project_name,
      unitRef: existing.unit_ref,
      sizeLabel: existing.size_label,
      consentUrl,
      expiresAtIso,
    });

    await updateDoc(
      'booking_consent_requests',
      (cr) => cr.consent_request_id === existing.consent_request_id,
      (cr) => ({
        ...cr,
        token_hash: tokenHash,
        expires_at: expiresAtIso,
        last_sent_at: nowIso,
        email_delivery_mode: emailResult.mode,
      })
    );

    res.json({
      resent: true,
      email_delivered: emailResult.delivered,
      email_mode: emailResult.mode,
      email_error: emailResult.error || null,
      consent_url: emailResult.mode === 'preview' ? consentUrl : null,
      expires_at: expiresAtIso,
    });
  } catch {
    res.status(500).json({ error: 'Failed to resend consent form.' });
  }
});

// Public tokenized customer consent endpoints — strictly ZERO price, rate, or commission fields!
apiRouter.get('/booking-consents/:token', (req, res) => {
  const rawToken = String(req.params.token || '').trim();
  if (rawToken.length < 32) {
    res.status(400).json({ error: 'Invalid consent link.' });
    return;
  }
  const tokenHash = hashConsentToken(rawToken);
  const db = getDb();
  const cr = (db.booking_consent_requests || []).find((x) => x.token_hash === tokenHash);
  if (!cr) {
    res.status(404).json({ error: 'This booking consent link is invalid or has been replaced by a newer email.' });
    return;
  }

  const isExpired = cr.status === 'PENDING' && new Date(cr.expires_at).getTime() < Date.now();
  const item =
    cr.inventory_kind === 'PLOT'
      ? (db.plot_units || []).find((pl) => pl.plot_id === cr.inventory_id)
      : (db.tower_units || []).find((tu) => tu.unit_id === cr.inventory_id);

  res.json({
    project_name: cr.project_name,
    project_city: cr.project_city || '',
    unit_ref: cr.unit_ref,
    size_label: cr.size_label,
    customer_name: cr.customer_name,
    status: isExpired ? 'EXPIRED' : cr.status,
    expires_at: cr.expires_at,
    confirmed_at: cr.confirmed_at || null,
    declined_at: cr.declined_at || null,
    booking_ref: cr.booking_ref || null,
    inventory_available: Boolean(item && item.status === 'AVAILABLE'),
  });
});

apiRouter.post('/booking-consents/:token/confirm', async (req, res) => {
  try {
    const rawToken = String(req.params.token || '').trim();
    if (rawToken.length < 32) {
      res.status(400).json({ error: 'Invalid consent link.' });
      return;
    }
    const tokenHash = hashConsentToken(rawToken);
    const db = getDb();
    const cr = (db.booking_consent_requests || []).find((x) => x.token_hash === tokenHash);
    if (!cr) {
      res.status(404).json({ error: 'Consent request not found or link has been replaced.' });
      return;
    }
    if (cr.status === 'CONFIRMED') {
      res.json({
        confirmed: true,
        already_confirmed: true,
        booking_ref: cr.booking_ref,
        project_name: cr.project_name,
        unit_ref: cr.unit_ref,
        size_label: cr.size_label,
        status: 'BOOKED',
        confirmed_at: cr.confirmed_at,
      });
      return;
    }
    if (cr.status === 'DECLINED') {
      res.status(409).json({ error: 'This booking consent request was already declined.' });
      return;
    }
    if (new Date(cr.expires_at).getTime() < Date.now()) {
      await updateDoc(
        'booking_consent_requests',
        (x) => x.consent_request_id === cr.consent_request_id,
        (x) => ({ ...x, status: 'EXPIRED' })
      );
      res.status(410).json({ error: 'This consent link has expired. Please ask your partner to resend it.' });
      return;
    }

    const isPlot = cr.inventory_kind === 'PLOT';
    const item = isPlot
      ? (db.plot_units || []).find((pl) => pl.plot_id === cr.inventory_id)
      : (db.tower_units || []).find((tu) => tu.unit_id === cr.inventory_id);

    if (!item || item.status !== 'AVAILABLE') {
      res.status(409).json({
        error: `Sorry, ${cr.unit_ref} is no longer available for booking.`,
      });
      return;
    }

    const project = db.projects.find((p) => p.project_id === cr.project_id);
    if (!project || !isProjectPubliclyLive(project, db)) {
      res.status(409).json({
        error: 'This project is currently not open for bookings.',
      });
      return;
    }

    const { mandate, activeVersion } = getActiveMandateForProject(project.project_id, db);
    if (!mandate || !activeVersion) {
      res.status(409).json({
        error: 'This project mandate is currently unavailable. Please contact info@dealkarta.com.',
      });
      return;
    }

    // Compute authoritative sale value server-side for internal booking/commission ledger (never returned to customer)
    let saleValue = '0.00';
    let areaSqyd = '0.00';
    if (isPlot) {
      if (!project.price_per_sqyd || parseDecimal(project.price_per_sqyd) <= 0n) {
        res.status(409).json({ error: 'Project pricing is currently unavailable. Please contact support.' });
        return;
      }
      areaSqyd = formatDecimal(parseDecimal(item.size_sqyd));
      saleValue = mulDec(String(item.size_sqyd), String(project.price_per_sqyd));
    } else {
      if (!item.selling_price || parseDecimal(item.selling_price) <= 0n) {
        res.status(409).json({ error: 'Unit pricing is currently unavailable. Please contact support.' });
        return;
      }
      saleValue = formatDecimal(parseDecimal(item.selling_price));
    }

    const nowIso = new Date().toISOString();
    const mobileNorm = normalizeMobile(cr.customer_mobile);
    const emailNorm = normalizeEmail(cr.customer_email);

    let customer = db.customers.find((c) => c.mobile_normalized === mobileNorm);
    if (!customer) {
      const custId = crypto.randomUUID();
      customer = await appendDoc('customers', {
        _id: custId,
        customer_id: custId,
        full_name: cr.customer_name,
        mobile_normalized: mobileNorm,
        email_normalized: emailNorm,
        created_at: nowIso,
      });
    }

    const agencyMembership = db.agency_members.find((m) => m.user_id === cr.partner_user_id);
    const leadId = crypto.randomUUID();
    const leadRef = generateRef('PNX');
    const protectionExpires = new Date(
      Date.now() + Number(activeVersion.protection_days || 45) * 86_400_000
    ).toISOString();

    const lead = await appendDoc('leads', {
      _id: leadId,
      lead_id: leadId,
      lead_ref: leadRef,
      customer_id: customer!.customer_id,
      project_id: project.project_id,
      partner_id: cr.partner_id,
      agency_id: agencyMembership?.agency_id || null,
      mandate_version_id: activeVersion.mandate_version_id,
      route: mandate.route,
      snapshot_rate_type: activeVersion.rate_type,
      snapshot_rate_value: String(activeVersion.rate_value),
      snapshot_basis: activeVersion.calculation_basis,
      snapshot_partner_share_pct: String(activeVersion.partner_share_pct),
      snapshot_platform_fee_pct: String(activeVersion.platform_fee_pct),
      snapshot_trigger_code: activeVersion.trigger_code,
      submitted_at: nowIso,
      protection_expires_at: protectionExpires,
      status: 'BOOKED',
      budget_estimate: saleValue,
      unit_interest: cr.unit_ref,
    });

    await appendDoc('customer_consents', {
      _id: crypto.randomUUID(),
      consent_id: crypto.randomUUID(),
      customer_id: customer!.customer_id,
      lead_id: leadId,
      purpose: 'Email-verified booking consent (project and size confirmed, pricing excluded)',
      notice_version: 'DPDP-2026.2',
      status: 'GRANTED',
      captured_at: nowIso,
      source: 'CUSTOMER_EMAIL_CONSENT',
    });

    const bookingId = crypto.randomUUID();
    const bookingRef = generateRef('BKG');
    const booking = await appendDoc('bookings', {
      _id: bookingId,
      booking_id: bookingId,
      lead_id: leadId,
      project_id: project.project_id,
      unit_ref: cr.unit_ref,
      booking_ref: bookingRef,
      area_sqyd: areaSqyd,
      booked_at: nowIso,
      sale_value: saleValue,
      currency: 'INR',
      status: 'CONFIRMED',
      inventory_kind: cr.inventory_kind,
      inventory_id: cr.inventory_id,
      booked_by_partner_id: cr.partner_id,
      payment_status: 'PENDING',
      paid_at: null,
      commission_release_pct: Number(project.commission_release_pct ?? 25),
      client_paid_amount: '0.00',
      commission_release_eligible: false,
      commission_release_reached_at: null,
      commission_release_popup_seen_at: null,
      payment_history: [],
    });

    if (isPlot) {
      await updateDoc(
        'plot_units',
        (pl) => pl.plot_id === cr.inventory_id,
        (pl) => ({
          ...pl,
          status: 'BOOKED',
          booked_by_partner_id: cr.partner_id,
          booking_id: bookingId,
          updated_at: nowIso,
        })
      );
    } else {
      await updateDoc(
        'tower_units',
        (tu) => tu.unit_id === cr.inventory_id,
        (tu) => ({
          ...tu,
          status: 'BOOKED',
          booked_by_partner_id: cr.partner_id,
          booking_id: bookingId,
          updated_at: nowIso,
        })
      );
    }

    await updateDoc(
      'booking_consent_requests',
      (x) => x.consent_request_id === cr.consent_request_id,
      (x) => ({
        ...x,
        status: 'CONFIRMED',
        confirmed_at: nowIso,
        booking_id: bookingId,
        booking_ref: bookingRef,
      })
    );

    await appendDoc('lead_events', {
      _id: crypto.randomUUID(),
      event_id: crypto.randomUUID(),
      lead_id: leadId,
      actor_user_id: customer!.customer_id,
      event_type: 'BOOKED',
      from_status: 'CONSENT_PENDING',
      to_status: 'BOOKED',
      note: `Customer confirmed email consent for ${cr.unit_ref} (${cr.size_label}). Booking ${bookingRef} is now live everywhere.`,
      created_at: nowIso,
    });

    const tierStatus = buildTierStatus(cr.partner_id);
    const currentDb = getDb();
    const income = computePartnerBookingIncome(booking, lead, currentDb, tierStatus);
    const assignedManagers = resolveAssignedManagersForProject(
      project.builder_id,
      project.project_id,
      currentDb
    );
    const managerSummary =
      assignedManagers.length > 0
        ? ` Assigned manager(s): ${assignedManagers.map((m) => `${m.full_name} (${m.mobile})`).join(', ')}.`
        : '';

    await appendDoc('notifications', {
      _id: crypto.randomUUID(),
      notification_id: crypto.randomUUID(),
      user_id: cr.partner_user_id,
      channel: 'PUSH',
      template_code: 'CUSTOMER_CONSENT_CONFIRMED',
      summary: `${cr.customer_name} confirmed consent for ${cr.unit_ref} at ${cr.project_name} (${bookingRef}). Projected earnings: INR ${income.partner_amount}.${managerSummary}`,
      status: 'SENT',
      sent_at: nowIso,
    });

    await writeAudit(customer!.customer_id, 'bookings', bookingId, 'CUSTOMER_CONSENT_CONFIRMED_BOOKED', null, {
      consent_request_id: cr.consent_request_id,
      booking_ref: bookingRef,
      project_id: project.project_id,
      inventory_kind: cr.inventory_kind,
      inventory_id: cr.inventory_id,
      partner_id: cr.partner_id,
    });

    // Response strictly excludes any price / rate / commission data
    res.json({
      confirmed: true,
      booking_ref: bookingRef,
      project_name: cr.project_name,
      unit_ref: cr.unit_ref,
      size_label: cr.size_label,
      status: 'BOOKED',
      confirmed_at: nowIso,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Unable to confirm booking consent.' });
  }
});

apiRouter.post('/booking-consents/:token/decline', async (req, res) => {
  try {
    const rawToken = String(req.params.token || '').trim();
    if (rawToken.length < 32) {
      res.status(400).json({ error: 'Invalid consent link.' });
      return;
    }
    const tokenHash = hashConsentToken(rawToken);
    const db = getDb();
    const cr = (db.booking_consent_requests || []).find((x) => x.token_hash === tokenHash);
    if (!cr) {
      res.status(404).json({ error: 'Consent request not found.' });
      return;
    }
    if (cr.status === 'CONFIRMED') {
      res.status(409).json({ error: 'This booking consent has already been confirmed.' });
      return;
    }
    if (cr.status === 'DECLINED') {
      res.json({ declined: true, status: 'DECLINED', declined_at: cr.declined_at });
      return;
    }

    const nowIso = new Date().toISOString();
    await updateDoc(
      'booking_consent_requests',
      (x) => x.consent_request_id === cr.consent_request_id,
      (x) => ({ ...x, status: 'DECLINED', declined_at: nowIso })
    );

    await appendDoc('notifications', {
      _id: crypto.randomUUID(),
      notification_id: crypto.randomUUID(),
      user_id: cr.partner_user_id,
      channel: 'PUSH',
      template_code: 'CUSTOMER_CONSENT_DECLINED',
      summary: `${cr.customer_name} declined the consent form for ${cr.unit_ref} at ${cr.project_name}. The inventory remains Available.`,
      status: 'SENT',
      sent_at: nowIso,
    });

    await writeAudit(cr.customer_email, 'booking_consent_requests', cr.consent_request_id, 'CUSTOMER_CONSENT_DECLINED', { status: cr.status }, { status: 'DECLINED' });

    res.json({ declined: true, status: 'DECLINED', declined_at: nowIso });
  } catch {
    res.status(500).json({ error: 'Unable to decline booking consent.' });
  }
});

apiRouter.post('/projects', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        builder_id: z.string().min(1),
        project_name: z.string().trim().min(3).max(140),
        category: z.enum(['RESIDENTIAL', 'COMMERCIAL', 'PLOTS', 'VILLAS']),
        build_type: z.enum(['HIGH_RISE', 'LOW_RISE', 'PLOTS', 'COMMERCIAL', 'VILLAS']).optional(),
        city: z.string().trim().min(2).max(60),
        address: z.string().trim().min(5).max(220),
        rera_ref: z.string().trim().min(4).max(100),
        summary: z.string().trim().max(400).optional(),
        cover_image_url: z.string().trim().max(300).optional(),
        photo_urls: z
          .array(
            z.object({
              url: z.string().trim().min(1).max(300),
              title: z.string().trim().max(120).optional(),
            })
          )
          .max(12)
          .optional(),
        brochure: z
          .object({
            url: z.string().trim().min(1).max(300),
            title: z.string().trim().max(120).optional(),
          })
          .optional()
          .nullable(),
        price_per_sqyd: decimalString.optional().or(z.literal('')),
        mrp_per_sqyd: decimalString.optional().or(z.literal('')),
        freelancer_rate_per_sqyd: decimalString.optional().or(z.literal('')),
        commission_release_pct: z.coerce.number().int().min(1).max(100).default(25),
        route: z.enum(['DIRECT_BUILDER', 'PLATFORM_MEDIATED']).default('PLATFORM_MEDIATED'),
        rate_type: z.enum(['PERCENTAGE', 'FIXED', 'PER_SQYD', 'PER_UNIT']).default('PERCENTAGE'),
        rate_value: decimalString.default('3.00'),
        partner_share_pct: decimalString.default('90.00'),
        protection_days: z.number().int().min(7).max(365).default(90),
      })
      .parse(req.body);

    const db = getDb();
    const builder = db.builders.find((b) => b.builder_id === body.builder_id);
    if (!builder) {
      res.status(404).json({ error: 'Selected builder does not exist.' });
      return;
    }
    if (body.cover_image_url && !isSafeMediaUrl(body.cover_image_url)) {
      res.status(400).json({ error: 'Invalid cover image URL scheme.' });
      return;
    }
    const uploadedPhotos = body.photo_urls || [];
    for (const ph of uploadedPhotos) {
      if (!isSafeMediaUrl(ph.url)) {
        res.status(400).json({ error: 'Invalid project picture URL.' });
        return;
      }
    }
    if (body.brochure && !isSafeMediaUrl(body.brochure.url)) {
      res.status(400).json({ error: 'Invalid project brochure URL.' });
      return;
    }

    const callerRoles = getUserRoles(req.auth!.user_id);
    const autoApprove =
      callerRoles.includes('MASTER') ||
      callerRoles.includes('OPS') ||
      userHasPermission(req.auth!.user_id, 'manage_projects');
    if (!autoApprove) {
      const builderIds = getBuilderIdsForUser(req.auth!.user_id);
      if (builderIds.length > 0 && !builderIds.includes(body.builder_id)) {
        res.status(403).json({ error: 'You can only submit projects under your assigned builder organisation.' });
        return;
      }
    }
    const sharePctVal = parseDecimal(body.partner_share_pct);
    if (sharePctVal <= 0n || sharePctVal > parseDecimal('100.00')) {
      res.status(400).json({ error: 'Partner share percentage must be between 0 and 100.' });
      return;
    }

    const mrpRawCreate = body.mrp_per_sqyd?.trim() || body.price_per_sqyd?.trim() || '';
    const freeRawCreate = body.freelancer_rate_per_sqyd?.trim() || '';
    let effectiveRateType = body.rate_type;
    let effectiveRateValue = formatDecimal(parseDecimal(body.rate_value));
    let effectiveCalcBasis =
      body.rate_type === 'FIXED' ? 'UNIT' : body.rate_type === 'PER_SQYD' ? 'AREA' : 'BOOKING_VALUE';

    if (body.category === 'PLOTS' && mrpRawCreate && freeRawCreate) {
      const mrpDec = parseDecimal(mrpRawCreate);
      const freeDec = parseDecimal(freeRawCreate);
      if (mrpDec <= 0n || freeDec <= 0n) {
        res.status(400).json({ error: 'MRP and freelancer rate per sq yd must be greater than zero.' });
        return;
      }
      if (mrpDec <= freeDec) {
        res.status(400).json({
          error: 'MRP per sq yd must be greater than the freelancer rate per sq yd.',
        });
        return;
      }
      effectiveRateType = 'PER_SQYD';
      effectiveCalcBasis = 'AREA';
      effectiveRateValue = formatDecimal(mrpDec - freeDec);
    }

    const projectId = crypto.randomUUID();
    const mandateId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    const existingAgr = db.builder_agreements.find((a) => a.builder_id === builder.builder_id);
    const agreementId = existingAgr?.agreement_id || crypto.randomUUID();

    if (!existingAgr) {
      await appendDoc('builder_agreements', {
        _id: agreementId,
        agreement_id: agreementId,
        builder_id: builder.builder_id,
        agreement_type: 'MASTER_DISTRIBUTION',
        reference_code: generateRef('MDA'),
        signed_at: new Date().toISOString(),
        starts_at: new Date().toISOString(),
        ends_at: new Date(Date.now() + 365 * 86_400_000).toISOString(),
        document_key: `contracts/${agreementId}.pdf`,
        status: 'ACTIVE',
      });
    }

    const canGoLiveNow = autoApprove && builder.verification_status === 'VERIFIED';
    const initialStatus = canGoLiveNow ? 'ACTIVE' : 'PENDING_APPROVAL';
    const nowIso = new Date().toISOString();

    const project = await appendDoc('projects', {
      _id: projectId,
      project_id: projectId,
      builder_id: body.builder_id,
      project_name: body.project_name,
      category: body.category,
      build_type:
        body.category === 'PLOTS'
          ? 'PLOTS'
          : body.build_type || (body.category === 'VILLAS' ? 'LOW_RISE' : 'HIGH_RISE'),
      city: body.city,
      address: body.address,
      rera_ref: body.rera_ref,
      cover_image_url:
        body.cover_image_url ||
        uploadedPhotos[0]?.url ||
        '/src/assets/images/hero_skyline_towers_1798364279436.jpg',
      summary: body.summary || '',
      price_per_sqyd: (() => {
        const mrpRaw = body.mrp_per_sqyd?.trim() || body.price_per_sqyd?.trim() || '';
        return mrpRaw ? formatDecimal(parseDecimal(mrpRaw)) : null;
      })(),
      mrp_per_sqyd: (() => {
        const mrpRaw = body.mrp_per_sqyd?.trim() || body.price_per_sqyd?.trim() || '';
        return mrpRaw ? formatDecimal(parseDecimal(mrpRaw)) : null;
      })(),
      freelancer_rate_per_sqyd:
        body.freelancer_rate_per_sqyd && body.freelancer_rate_per_sqyd.trim()
          ? formatDecimal(parseDecimal(body.freelancer_rate_per_sqyd))
          : null,
      commission_release_pct: Number(body.commission_release_pct || 25),
      status: initialStatus,
      submitted_by: req.auth!.user_id,
      approved_by: canGoLiveNow ? req.auth!.user_id : null,
      approved_at: canGoLiveNow ? nowIso : null,
      announce_to_partners: canGoLiveNow,
      announced_at: canGoLiveNow ? nowIso : null,
      approval_note: '',
      approval_checklist: canGoLiveNow
        ? {
            agreement_signed: true,
            brochure_uploaded: Boolean(body.brochure),
            payment_done: true,
            checked_by: req.auth!.user_id,
            checked_at: nowIso,
          }
        : null,
      created_at: nowIso,
    });

    for (let i = 0; i < uploadedPhotos.length; i += 1) {
      const ph = uploadedPhotos[i];
      const mediaId = crypto.randomUUID();
      await appendDoc('project_media', {
        _id: mediaId,
        media_id: mediaId,
        project_id: projectId,
        media_type: 'PHOTO',
        title: ph.title || `Project photo ${i + 1}`,
        storage_key: ph.url,
        asset_url: ph.url,
        approval_status: canGoLiveNow ? 'APPROVED' : 'PENDING',
        valid_until: '2028-12-31',
        created_at: nowIso,
      });
    }
    if (body.brochure) {
      const mediaId = crypto.randomUUID();
      await appendDoc('project_media', {
        _id: mediaId,
        media_id: mediaId,
        project_id: projectId,
        media_type: 'BROCHURE',
        title: body.brochure.title || `${body.project_name} Brochure`,
        storage_key: body.brochure.url,
        asset_url: body.brochure.url,
        approval_status: canGoLiveNow ? 'APPROVED' : 'PENDING',
        valid_until: '2028-12-31',
        created_at: nowIso,
      });
    }

    await appendDoc('commission_mandates', {
      _id: mandateId,
      mandate_id: mandateId,
      project_id: projectId,
      agreement_id: agreementId,
      route: body.route,
      status: 'ACTIVE',
    });

    const platformPct = formatDecimal(parseDecimal('100.00') - parseDecimal(body.partner_share_pct));
    await appendDoc('mandate_versions', {
      _id: versionId,
      mandate_version_id: versionId,
      mandate_id: mandateId,
      version_no: 1,
      rate_type: effectiveRateType,
      rate_value: effectiveRateValue,
      calculation_basis: effectiveCalcBasis,
      partner_share_pct: formatDecimal(parseDecimal(body.partner_share_pct)),
      platform_fee_pct: platformPct,
      tds_pct: '5.00',
      trigger_code: 'BOOKING',
      protection_days: body.protection_days,
      effective_from: nowIso,
      effective_to: null,
      status: 'ACTIVE',
      approved_by: req.auth!.user_id,
      note: 'Initial mandate version on project onboarding',
      created_at: nowIso,
    });

    await writeAudit(
      req.auth!.user_id,
      'projects',
      projectId,
      canGoLiveNow ? 'PROJECT_CREATED_LIVE' : 'PROJECT_SUBMITTED_FOR_APPROVAL',
      null,
      {
        project_name: body.project_name,
        rera_ref: body.rera_ref,
        status: initialStatus,
        mandate_version_id: versionId,
        photos_uploaded: uploadedPhotos.length,
        brochure_uploaded: Boolean(body.brochure),
      }
    );

    res.status(201).json({
      project: hydrateProjectCard(project, true),
      pending_approval: initialStatus === 'PENDING_APPROVAL',
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to create project.' });
  }
});

apiRouter.post('/projects/:id/approval', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const userId = req.auth!.user_id;
    const roles = getUserRoles(userId);
    const allowed =
      roles.includes('MASTER') ||
      roles.includes('OPS') ||
      userHasPermission(userId, 'manage_projects') ||
      userHasPermission(userId, 'manage_verifications');
    if (!allowed) {
      res.status(403).json({ error: 'Approval rights required to publish or reject projects.' });
      return;
    }

    const body = z
      .object({
        status: z.enum(['ACTIVE', 'REJECTED']),
        note: z.string().trim().max(300).optional(),
        checklist: approvalChecklistSchema.optional(),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    if (body.status === 'ACTIVE') {
      const builder = db.builders.find((b) => b.builder_id === project.builder_id);
      if (!builder || builder.verification_status !== 'VERIFIED') {
        res.status(409).json({
          error: 'Verify the builder organisation first before approving this project live.',
        });
        return;
      }
      const cl = body.checklist;
      if (!cl || !cl.agreement_signed || !cl.brochure_uploaded || !cl.payment_done) {
        res.status(400).json({
          error:
            'Please check Agreement signed, Brochure uploaded, and Payment done before approving this project live.',
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const checklistPayload = body.checklist
      ? {
          agreement_signed: Boolean(body.checklist.agreement_signed),
          brochure_uploaded: Boolean(body.checklist.brochure_uploaded),
          payment_done: Boolean(body.checklist.payment_done),
          checked_by: userId,
          checked_at: nowIso,
        }
      : project.approval_checklist || null;

    const updated = await updateDoc(
      'projects',
      (p) => p.project_id === project.project_id,
      (p) => ({
        ...p,
        status: body.status,
        approved_by: userId,
        approved_at: nowIso,
        ...(body.status === 'ACTIVE'
          ? {
              announce_to_partners: true,
              announced_at: nowIso,
            }
          : {}),
        approval_note: body.note || '',
        approval_checklist: checklistPayload,
      })
    );

    // Sync project media approval status with the project decision
    const projectMediaRows = db.project_media.filter((m) => m.project_id === project.project_id);
    if (projectMediaRows.length > 0) {
      const nextMediaStatus = body.status === 'ACTIVE' ? 'APPROVED' : 'REJECTED';
      for (const m of projectMediaRows) {
        m.approval_status = nextMediaStatus;
      }
      await saveCollections('project_media');
    }

    await writeAudit(
      userId,
      'projects',
      project.project_id,
      body.status === 'ACTIVE' ? 'PROJECT_APPROVED_LIVE' : 'PROJECT_REJECTED',
      { status: project.status },
      { status: body.status, note: body.note || '', checklist: checklistPayload }
    );

    if (project.submitted_by) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: project.submitted_by,
        channel: 'EMAIL',
        template_code: body.status === 'ACTIVE' ? 'PROJECT_APPROVED' : 'PROJECT_REJECTED',
        summary:
          body.status === 'ACTIVE'
            ? `Your project "${project.project_name}" has been approved and is now live.`
            : `Your project "${project.project_name}" was rejected${body.note ? `: ${body.note}` : '.'}`,
        status: 'SENT',
        sent_at: nowIso,
      });
    }

    res.json({ project: updated ? hydrateProjectCard(updated, true) : null });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update project approval status.' });
  }
});

apiRouter.post('/projects/:id/inventory', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const project = db.projects.find((p) => p.project_id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const callerRoles = getUserRoles(req.auth!.user_id);
    const isStaff =
      callerRoles.includes('MASTER') ||
      callerRoles.includes('OPS') ||
      userHasPermission(req.auth!.user_id, 'manage_projects');
    if (!isStaff) {
      const builderIds = getBuilderIdsForUser(req.auth!.user_id);
      const isOwner =
        project.submitted_by === req.auth!.user_id || builderIds.includes(project.builder_id);
      if (!isOwner) {
        res.status(403).json({ error: 'You can only update inventory for your own builder projects.' });
        return;
      }
    }

    const body = z
      .object({
        unit_type: z.string().trim().min(2).max(80),
        available_units: z.number().int().min(0).max(5000),
        area_sqft: z.string().trim().min(2).max(60),
        price_from: decimalString,
        price_to: decimalString,
        currency: z.string().trim().length(3).default('INR'),
      })
      .parse(req.body);

    const invId = crypto.randomUUID();
    const snapshot = await appendDoc('inventory_snapshots', {
      _id: invId,
      inventory_id: invId,
      project_id: project.project_id,
      unit_type: body.unit_type,
      available_units: body.available_units,
      area_sqft: body.area_sqft,
      price_from: formatDecimal(parseDecimal(body.price_from)),
      price_to: formatDecimal(parseDecimal(body.price_to)),
      currency: body.currency.toUpperCase(),
      as_of_at: new Date().toISOString(),
    });

    await writeAudit(req.auth!.user_id, 'inventory_snapshots', invId, 'SNAPSHOT_APPENDED', null, snapshot);
    res.status(201).json({ snapshot: { ...snapshot, is_stale: false } });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to append inventory snapshot.' });
  }
});

// ---------- PLOT-BY-PLOT INVENTORY (FOR PLOTTING PROJECTS) ----------

function canUserManageProjectPlots(userId: string, project: Record<string, any>): boolean {
  const roles = getUserRoles(userId);
  if (
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    userHasPermission(userId, 'manage_projects')
  ) {
    return true;
  }
  if (roles.includes('BUILDER')) {
    const builderIds = getBuilderIdsForUser(userId);
    return project.submitted_by === userId || builderIds.includes(project.builder_id);
  }
  return false;
}

apiRouter.get('/plots', attachOptionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const isAuthed = Boolean(req.auth);
  const roles = req.auth ? getUserRoles(req.auth.user_id) : [];
  const canSeeAll =
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    (req.auth &&
      (userHasPermission(req.auth.user_id, 'manage_projects') ||
        userHasPermission(req.auth.user_id, 'manage_verifications')));
  const builderIds = req.auth ? getBuilderIdsForUser(req.auth.user_id) : [];
  const builderOnly = req.auth ? isBuilderOnlyUser(req.auth.user_id) : false;
  const projectFilter = typeof req.query.project_id === 'string' ? req.query.project_id.trim() : '';
  const includeBookedSoldForBuilder =
    req.query.scope === 'builder' && Boolean(req.auth) && (builderOnly || Boolean(canSeeAll));

  const plottingProjects = db.projects.filter((p) => {
    if (p.category !== 'PLOTS') return false;
    if (projectFilter && p.project_id !== projectFilter) return false;
    const isOwnProject =
      Boolean(req.auth) &&
      (p.submitted_by === req.auth!.user_id || builderIds.includes(p.builder_id));
    if (builderOnly && !isOwnProject) return false;
    if (!isProjectPubliclyLive(p, db)) {
      if (!canSeeAll && !isOwnProject) return false;
    }
    return true;
  });

  const partnerId = req.auth ? getPartnerIdForUser(req.auth.user_id) : null;
  const projectLiveMap = new Map<string, boolean>();
  for (const p of plottingProjects) {
    projectLiveMap.set(p.project_id, isProjectPubliclyLive(p, db));
  }

  const allowedProjectIds = new Set(plottingProjects.map((p) => p.project_id));
  const plots = (db.plot_units || [])
    .filter((pl) => {
      if (!allowedProjectIds.has(pl.project_id)) return false;
      if (includeBookedSoldForBuilder) return true;
      return pl.status !== 'BOOKED' && pl.status !== 'SOLD';
    })
    .sort((a, b) =>
      String(a.plot_no).localeCompare(String(b.plot_no), undefined, { numeric: true, sensitivity: 'base' })
    )
    .map((pl) => {
      const bookedByMe = Boolean(partnerId && pl.booked_by_partner_id === partnerId);
      const linkedBooking =
        bookedByMe && pl.booking_id
          ? db.bookings.find((b) => b.booking_id === pl.booking_id)
          : null;
      return {
        plot_id: pl.plot_id,
        project_id: pl.project_id,
        plot_no: pl.plot_no,
        size_sqyd: Number(pl.size_sqyd),
        status: pl.status,
        booked_by_me: bookedByMe,
        can_book: Boolean(
          partnerId && projectLiveMap.get(pl.project_id) && pl.status === 'AVAILABLE'
        ),
        booking_payment_status: linkedBooking
          ? linkedBooking.payment_status === 'PAID' || linkedBooking.status === 'SOLD'
            ? 'PAID'
            : 'PENDING'
          : null,
        updated_at: pl.updated_at || pl.created_at,
      };
    });

  const currentPartner = req.auth
    ? db.partner_profiles.find((pt) => pt.user_id === req.auth!.user_id)
    : null;
  const autoPlotTdsPct = currentPartner ? resolvePartnerTdsInfo(currentPartner).tds_pct : null;

  const projectsOut = plottingProjects.map((p) => {
    const { activeVersion } = getActiveMandateForProject(p.project_id, db);
    const resolvedMrp = p.mrp_per_sqyd ?? p.price_per_sqyd ?? null;
    const resolvedFreelancerRate = p.freelancer_rate_per_sqyd ?? null;
    return {
      project_id: p.project_id,
      project_name: p.project_name,
      builder_name: db.builders.find((b) => b.builder_id === p.builder_id)?.brand_name || 'Developer',
      city: p.city,
      status: p.status,
      is_live: projectLiveMap.get(p.project_id) || false,
      price_per_sqyd: isAuthed ? resolvedMrp : null,
      mrp_per_sqyd: isAuthed ? resolvedMrp : null,
      freelancer_rate_per_sqyd: isAuthed ? resolvedFreelancerRate : null,
      commission_release_pct: Number(p.commission_release_pct ?? 25),
      can_manage: req.auth ? canUserManageProjectPlots(req.auth.user_id, p) : false,
      commission_rate_type: isAuthed ? activeVersion?.rate_type || null : null,
      commission_rate_value: isAuthed ? (activeVersion?.rate_value ? String(activeVersion.rate_value) : null) : null,
      commission_basis: isAuthed ? activeVersion?.calculation_basis || null : null,
      tds_pct: isAuthed ? (autoPlotTdsPct || '20.00') : null,
    };
  });

  res.json({
    rates_hidden: !isAuthed,
    projects: projectsOut,
    plots,
  });
});

apiRouter.post('/plots', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        project_id: z.string().min(1),
        plot_no: z.string().trim().min(1).max(32),
        size_sqyd: z.coerce.number().positive().max(100000),
        status: z.enum(['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD']).default('AVAILABLE'),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === body.project_id);
    if (!project || project.category !== 'PLOTS') {
      res.status(404).json({ error: 'Plotting project not found.' });
      return;
    }
    if (!canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only manage plots for your own projects.' });
      return;
    }
    if (body.status !== 'AVAILABLE' && !isProjectPubliclyLive(project, db)) {
      res.status(409).json({
        error: 'Plots on pending or unverified projects must remain Available until both builder and project are approved.',
      });
      return;
    }

    const exists = (db.plot_units || []).some(
      (pl) =>
        pl.project_id === project.project_id &&
        String(pl.plot_no).toLowerCase() === body.plot_no.toLowerCase()
    );
    if (exists) {
      res.status(409).json({ error: `Plot "${body.plot_no}" already exists in ${project.project_name}.` });
      return;
    }

    const nowIso = new Date().toISOString();
    const plotId = crypto.randomUUID();
    const plot = await appendDoc('plot_units', {
      _id: plotId,
      plot_id: plotId,
      project_id: project.project_id,
      plot_no: body.plot_no,
      size_sqyd: Number(body.size_sqyd),
      status: body.status,
      created_by: req.auth!.user_id,
      created_at: nowIso,
      updated_at: nowIso,
    });

    await writeAudit(req.auth!.user_id, 'plot_units', plotId, 'PLOT_ADDED', null, {
      project_id: project.project_id,
      plot_no: body.plot_no,
      size_sqyd: Number(body.size_sqyd),
      status: body.status,
    });

    res.status(201).json({ plot });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to add plot.' });
  }
});

apiRouter.post('/plots/bulk', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        project_id: z.string().min(1),
        plots: z
          .array(
            z.object({
              plot_no: z.string().trim().min(1).max(32),
              size_sqyd: z.coerce.number().positive().max(100000),
              status: z.enum(['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD']).default('AVAILABLE'),
            })
          )
          .min(1)
          .max(500),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === body.project_id);
    if (!project || project.category !== 'PLOTS') {
      res.status(404).json({ error: 'Plotting project not found.' });
      return;
    }
    if (!canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only upload plots for your own projects.' });
      return;
    }
    if (
      !isProjectPubliclyLive(project, db) &&
      body.plots.some((item) => item.status !== 'AVAILABLE')
    ) {
      res.status(409).json({
        error: 'Plots on pending or unverified projects must remain Available until both builder and project are approved.',
      });
      return;
    }

    const existingNos = new Set(
      (db.plot_units || [])
        .filter((pl) => pl.project_id === project.project_id)
        .map((pl) => String(pl.plot_no).toLowerCase())
    );

    const nowIso = new Date().toISOString();
    const added: Record<string, any>[] = [];
    let skipped = 0;

    for (const item of body.plots) {
      const key = item.plot_no.toLowerCase();
      if (existingNos.has(key)) {
        skipped += 1;
        continue;
      }
      existingNos.add(key);
      const plotId = crypto.randomUUID();
      const doc = {
        _id: plotId,
        plot_id: plotId,
        project_id: project.project_id,
        plot_no: item.plot_no,
        size_sqyd: Number(item.size_sqyd),
        status: item.status,
        created_by: req.auth!.user_id,
        created_at: nowIso,
        updated_at: nowIso,
      };
      await appendDoc('plot_units', doc);
      added.push(doc);
    }

    await writeAudit(req.auth!.user_id, 'plot_units', project.project_id, 'PLOTS_BULK_UPLOADED', null, {
      added_count: added.length,
      skipped_duplicates: skipped,
    });

    res.status(201).json({ added_count: added.length, skipped_duplicates: skipped, plots: added });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to upload plots CSV.' });
  }
});

apiRouter.patch('/plots/:plotId', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const existing = (db.plot_units || []).find((pl) => pl.plot_id === req.params.plotId);
    if (!existing) {
      res.status(404).json({ error: 'Plot not found.' });
      return;
    }
    const project = db.projects.find((p) => p.project_id === existing.project_id);
    if (!project || !canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only update plots for your own projects.' });
      return;
    }

    const body = z
      .object({
        status: z.enum(['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD']).optional(),
        size_sqyd: z.coerce.number().positive().max(100000).optional(),
      })
      .parse(req.body);

    if (body.status && body.status !== 'AVAILABLE' && !isProjectPubliclyLive(project, db)) {
      res.status(409).json({
        error: 'Plots on pending or unverified projects cannot be marked Requested, Booked, or Sold until both builder and project are approved.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const updated = await updateDoc(
      'plot_units',
      (pl) => pl.plot_id === existing.plot_id,
      (pl) => ({
        ...pl,
        status: body.status ?? pl.status,
        size_sqyd: body.size_sqyd !== undefined ? Number(body.size_sqyd) : pl.size_sqyd,
        booked_by_partner_id: body.status === 'AVAILABLE' ? null : pl.booked_by_partner_id,
        booking_id: body.status === 'AVAILABLE' ? null : pl.booking_id,
        updated_at: nowIso,
      })
    );

    if (existing.booking_id && body.status === 'SOLD') {
      await updateDoc(
        'bookings',
        (b) => b.booking_id === existing.booking_id,
        (b) => ({
          ...b,
          status: 'SOLD',
          payment_status: 'PAID',
          paid_at: b.paid_at || nowIso,
        })
      );
    }

    await writeAudit(
      req.auth!.user_id,
      'plot_units',
      existing.plot_id,
      'PLOT_STATUS_UPDATED',
      { plot_no: existing.plot_no, status: existing.status },
      { plot_no: existing.plot_no, status: updated?.status }
    );

    res.json({ plot: updated });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update plot.' });
  }
});

apiRouter.delete('/plots/:plotId', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const existing = (db.plot_units || []).find((pl) => pl.plot_id === req.params.plotId);
    if (!existing) {
      res.status(404).json({ error: 'Plot not found.' });
      return;
    }
    const project = db.projects.find((p) => p.project_id === existing.project_id);
    if (!project || !canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only delete plots for your own projects.' });
      return;
    }

    await removeDoc('plot_units', (pl) => pl.plot_id === existing.plot_id);
    await writeAudit(req.auth!.user_id, 'plot_units', existing.plot_id, 'PLOT_DELETED', {
      project_id: existing.project_id,
      plot_no: existing.plot_no,
      size_sqyd: existing.size_sqyd,
    }, null);

    res.json({ deleted: true, plot_id: existing.plot_id });
  } catch {
    res.status(500).json({ error: 'Failed to delete plot.' });
  }
});

// ---------- TOWER / UNIT INVENTORY (FOR HIGH-RISE & LOW-RISE PROJECTS) ----------

function resolveProjectBuildType(project: Record<string, any>): string {
  if (project.build_type) return String(project.build_type);
  if (project.category === 'PLOTS') return 'PLOTS';
  if (project.category === 'VILLAS') return 'LOW_RISE';
  return 'HIGH_RISE';
}

apiRouter.get('/tower-units', attachOptionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const isAuthed = Boolean(req.auth);
  const roles = req.auth ? getUserRoles(req.auth.user_id) : [];
  const canSeeAll =
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    (req.auth &&
      (userHasPermission(req.auth.user_id, 'manage_projects') ||
        userHasPermission(req.auth.user_id, 'manage_verifications')));
  const builderIds = req.auth ? getBuilderIdsForUser(req.auth.user_id) : [];
  const builderOnly = req.auth ? isBuilderOnlyUser(req.auth.user_id) : false;
  const projectFilter = typeof req.query.project_id === 'string' ? req.query.project_id.trim() : '';
  const includeBookedSoldForBuilder =
    req.query.scope === 'builder' && Boolean(req.auth) && (builderOnly || Boolean(canSeeAll));

  const nonPlotProjects = db.projects.filter((p) => {
    if (p.category === 'PLOTS') return false;
    if (projectFilter && p.project_id !== projectFilter) return false;
    const isOwnProject =
      Boolean(req.auth) &&
      (p.submitted_by === req.auth!.user_id || builderIds.includes(p.builder_id));
    if (builderOnly && !isOwnProject) return false;
    if (!isProjectPubliclyLive(p, db)) {
      if (!canSeeAll && !isOwnProject) return false;
    }
    return true;
  });

  const partnerId = req.auth ? getPartnerIdForUser(req.auth.user_id) : null;
  const projectLiveMap = new Map<string, boolean>();
  for (const p of nonPlotProjects) {
    projectLiveMap.set(p.project_id, isProjectPubliclyLive(p, db));
  }

  const allowedProjectIds = new Set(nonPlotProjects.map((p) => p.project_id));
  const units = (db.tower_units || [])
    .filter((tu) => {
      if (!allowedProjectIds.has(tu.project_id)) return false;
      if (includeBookedSoldForBuilder) return true;
      return tu.status !== 'BOOKED' && tu.status !== 'SOLD';
    })
    .sort((a, b) => {
      const phaseCmp = String(a.phase).localeCompare(String(b.phase), undefined, { numeric: true, sensitivity: 'base' });
      if (phaseCmp !== 0) return phaseCmp;
      const towerCmp = String(a.tower).localeCompare(String(b.tower), undefined, { numeric: true, sensitivity: 'base' });
      if (towerCmp !== 0) return towerCmp;
      return String(a.unit_no).localeCompare(String(b.unit_no), undefined, { numeric: true, sensitivity: 'base' });
    })
    .map((tu) => {
      const bookedByMe = Boolean(partnerId && tu.booked_by_partner_id === partnerId);
      const linkedBooking =
        bookedByMe && tu.booking_id
          ? db.bookings.find((b) => b.booking_id === tu.booking_id)
          : null;
      return {
        unit_id: tu.unit_id,
        project_id: tu.project_id,
        phase: tu.phase,
        tower: tu.tower,
        unit_no: tu.unit_no,
        selling_price: isAuthed ? String(tu.selling_price) : null,
        area_sqft: tu.area_sqft || '',
        status: tu.status,
        booked_by_me: bookedByMe,
        can_book: Boolean(
          partnerId && projectLiveMap.get(tu.project_id) && tu.status === 'AVAILABLE'
        ),
        booking_payment_status: linkedBooking
          ? linkedBooking.payment_status === 'PAID' || linkedBooking.status === 'SOLD'
            ? 'PAID'
            : 'PENDING'
          : null,
        updated_at: tu.updated_at || tu.created_at,
      };
    });

  const currentTowerPartner = req.auth
    ? db.partner_profiles.find((pt) => pt.user_id === req.auth!.user_id)
    : null;
  const autoTowerTdsPct = currentTowerPartner ? resolvePartnerTdsInfo(currentTowerPartner).tds_pct : null;

  const projectsOut = nonPlotProjects.map((p) => {
    const { activeVersion } = getActiveMandateForProject(p.project_id, db);
    return {
      project_id: p.project_id,
      project_name: p.project_name,
      builder_name: db.builders.find((b) => b.builder_id === p.builder_id)?.brand_name || 'Developer',
      city: p.city,
      category: p.category,
      build_type: resolveProjectBuildType(p),
      status: p.status,
      is_live: projectLiveMap.get(p.project_id) || false,
      commission_release_pct: Number(p.commission_release_pct ?? 25),
      can_manage: req.auth ? canUserManageProjectPlots(req.auth.user_id, p) : false,
      commission_rate_type: isAuthed ? activeVersion?.rate_type || null : null,
      commission_rate_value: isAuthed ? (activeVersion?.rate_value ? String(activeVersion.rate_value) : null) : null,
      commission_basis: isAuthed ? activeVersion?.calculation_basis || null : null,
      tds_pct: isAuthed ? (autoTowerTdsPct || '20.00') : null,
    };
  });

  res.json({
    rates_hidden: !isAuthed,
    projects: projectsOut,
    units,
  });
});

apiRouter.post('/tower-units', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        project_id: z.string().min(1),
        phase: z.string().trim().min(1).max(60),
        tower: z.string().trim().min(1).max(60),
        unit_no: z.string().trim().min(1).max(40),
        selling_price: decimalString,
        area_sqft: z.string().trim().max(40).optional().default(''),
        status: z.enum(['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD']).default('AVAILABLE'),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === body.project_id);
    if (!project || project.category === 'PLOTS') {
      res.status(404).json({ error: 'High-rise or low-rise project not found.' });
      return;
    }
    if (!canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only manage inventory for your own projects.' });
      return;
    }
    if (body.status !== 'AVAILABLE' && !isProjectPubliclyLive(project, db)) {
      res.status(409).json({
        error: 'Units on pending or unverified projects must remain Available until both builder and project are approved.',
      });
      return;
    }

    const exists = (db.tower_units || []).some(
      (tu) =>
        tu.project_id === project.project_id &&
        String(tu.phase).toLowerCase() === body.phase.toLowerCase() &&
        String(tu.tower).toLowerCase() === body.tower.toLowerCase() &&
        String(tu.unit_no).toLowerCase() === body.unit_no.toLowerCase()
    );
    if (exists) {
      res.status(409).json({
        error: `Unit "${body.unit_no}" already exists in ${body.phase} · ${body.tower} of ${project.project_name}.`,
      });
      return;
    }

    const formattedPrice = formatDecimal(parseDecimal(body.selling_price));
    const nowIso = new Date().toISOString();
    const unitId = crypto.randomUUID();
    const unit = await appendDoc('tower_units', {
      _id: unitId,
      unit_id: unitId,
      project_id: project.project_id,
      phase: body.phase,
      tower: body.tower,
      unit_no: body.unit_no,
      selling_price: formattedPrice,
      area_sqft: body.area_sqft || '',
      status: body.status,
      created_by: req.auth!.user_id,
      created_at: nowIso,
      updated_at: nowIso,
    });

    await writeAudit(req.auth!.user_id, 'tower_units', unitId, 'TOWER_UNIT_ADDED', null, {
      project_id: project.project_id,
      phase: body.phase,
      tower: body.tower,
      unit_no: body.unit_no,
      selling_price: formattedPrice,
      status: body.status,
    });

    res.status(201).json({ unit });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to add unit.' });
  }
});

apiRouter.post('/tower-units/bulk', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        project_id: z.string().min(1),
        units: z
          .array(
            z.object({
              phase: z.string().trim().min(1).max(60),
              tower: z.string().trim().min(1).max(60),
              unit_no: z.string().trim().min(1).max(40),
              selling_price: decimalString,
              area_sqft: z.string().trim().max(40).optional().default(''),
              status: z.enum(['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD']).default('AVAILABLE'),
            })
          )
          .min(1)
          .max(500),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === body.project_id);
    if (!project || project.category === 'PLOTS') {
      res.status(404).json({ error: 'High-rise or low-rise project not found.' });
      return;
    }
    if (!canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only upload units for your own projects.' });
      return;
    }
    if (
      !isProjectPubliclyLive(project, db) &&
      body.units.some((item) => item.status !== 'AVAILABLE')
    ) {
      res.status(409).json({
        error: 'Units on pending or unverified projects must remain Available until both builder and project are approved.',
      });
      return;
    }

    const existingKeys = new Set(
      (db.tower_units || [])
        .filter((tu) => tu.project_id === project.project_id)
        .map((tu) =>
          `${String(tu.phase).toLowerCase()}::${String(tu.tower).toLowerCase()}::${String(tu.unit_no).toLowerCase()}`
        )
    );

    const nowIso = new Date().toISOString();
    const added: Record<string, any>[] = [];
    let skipped = 0;

    for (const item of body.units) {
      const key = `${item.phase.toLowerCase()}::${item.tower.toLowerCase()}::${item.unit_no.toLowerCase()}`;
      if (existingKeys.has(key)) {
        skipped += 1;
        continue;
      }
      existingKeys.add(key);
      const unitId = crypto.randomUUID();
      const doc = {
        _id: unitId,
        unit_id: unitId,
        project_id: project.project_id,
        phase: item.phase,
        tower: item.tower,
        unit_no: item.unit_no,
        selling_price: formatDecimal(parseDecimal(item.selling_price)),
        area_sqft: item.area_sqft || '',
        status: item.status,
        created_by: req.auth!.user_id,
        created_at: nowIso,
        updated_at: nowIso,
      };
      await appendDoc('tower_units', doc);
      added.push(doc);
    }

    await writeAudit(req.auth!.user_id, 'tower_units', project.project_id, 'TOWER_UNITS_BULK_UPLOADED', null, {
      added_count: added.length,
      skipped_duplicates: skipped,
    });

    res.status(201).json({ added_count: added.length, skipped_duplicates: skipped, units: added });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to upload units CSV.' });
  }
});

apiRouter.patch('/tower-units/:unitId', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const existing = (db.tower_units || []).find((tu) => tu.unit_id === req.params.unitId);
    if (!existing) {
      res.status(404).json({ error: 'Unit not found.' });
      return;
    }
    const project = db.projects.find((p) => p.project_id === existing.project_id);
    if (!project || !canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only update units for your own projects.' });
      return;
    }

    const body = z
      .object({
        status: z.enum(['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD']).optional(),
        selling_price: decimalString.optional(),
        phase: z.string().trim().min(1).max(60).optional(),
        tower: z.string().trim().min(1).max(60).optional(),
        area_sqft: z.string().trim().max(40).optional(),
      })
      .parse(req.body);

    if (body.status && body.status !== 'AVAILABLE' && !isProjectPubliclyLive(project, db)) {
      res.status(409).json({
        error: 'Units on pending or unverified projects cannot be marked Requested, Booked, or Sold until both builder and project are approved.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const updated = await updateDoc(
      'tower_units',
      (tu) => tu.unit_id === existing.unit_id,
      (tu) => ({
        ...tu,
        status: body.status ?? tu.status,
        selling_price: body.selling_price !== undefined ? formatDecimal(parseDecimal(body.selling_price)) : tu.selling_price,
        phase: body.phase ?? tu.phase,
        tower: body.tower ?? tu.tower,
        area_sqft: body.area_sqft !== undefined ? body.area_sqft : tu.area_sqft,
        booked_by_partner_id: body.status === 'AVAILABLE' ? null : tu.booked_by_partner_id,
        booking_id: body.status === 'AVAILABLE' ? null : tu.booking_id,
        updated_at: nowIso,
      })
    );

    if (existing.booking_id && body.status === 'SOLD') {
      await updateDoc(
        'bookings',
        (b) => b.booking_id === existing.booking_id,
        (b) => ({
          ...b,
          status: 'SOLD',
          payment_status: 'PAID',
          paid_at: b.paid_at || nowIso,
        })
      );
    }

    await writeAudit(
      req.auth!.user_id,
      'tower_units',
      existing.unit_id,
      'TOWER_UNIT_UPDATED',
      { unit_no: existing.unit_no, tower: existing.tower, status: existing.status, selling_price: existing.selling_price },
      { unit_no: existing.unit_no, tower: updated?.tower, status: updated?.status, selling_price: updated?.selling_price }
    );

    res.json({ unit: updated });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update unit.' });
  }
});

apiRouter.delete('/tower-units/:unitId', requireAuth, requirePerm('manage_projects', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const existing = (db.tower_units || []).find((tu) => tu.unit_id === req.params.unitId);
    if (!existing) {
      res.status(404).json({ error: 'Unit not found.' });
      return;
    }
    const project = db.projects.find((p) => p.project_id === existing.project_id);
    if (!project || !canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only delete units for your own projects.' });
      return;
    }

    await removeDoc('tower_units', (tu) => tu.unit_id === existing.unit_id);
    await writeAudit(
      req.auth!.user_id,
      'tower_units',
      existing.unit_id,
      'TOWER_UNIT_DELETED',
      {
        project_id: existing.project_id,
        phase: existing.phase,
        tower: existing.tower,
        unit_no: existing.unit_no,
      },
      null
    );

    res.json({ deleted: true, unit_id: existing.unit_id });
  } catch {
    res.status(500).json({ error: 'Failed to delete unit.' });
  }
});

apiRouter.post('/projects/:id/mandate-versions', requireAuth, requirePerm('manage_mandates', 'FINANCE', 'OPS'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const project = db.projects.find((p) => p.project_id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const mandate = db.commission_mandates.find((m) => m.project_id === project.project_id);
    if (!mandate) {
      res.status(404).json({ error: 'No commission mandate configured for this project.' });
      return;
    }

    const body = z
      .object({
        rate_type: z.enum(['PERCENTAGE', 'FIXED', 'PER_SQYD', 'PER_UNIT']),
        rate_value: decimalString,
        calculation_basis: z.enum(['BOOKING_VALUE', 'AMOUNT_COLLECTED', 'REGISTERED_VALUE', 'AREA', 'UNIT']),
        partner_share_pct: decimalString,
        tds_pct: decimalString.default('5.00'),
        trigger_code: z.enum(['BOOKING', 'COLLECTION_THRESHOLD', 'REGISTRATION']),
        protection_days: z.number().int().min(7).max(365),
        note: z.string().trim().min(3).max(240),
      })
      .parse(req.body);

    const shareVal = parseDecimal(body.partner_share_pct);
    if (shareVal <= 0n || shareVal > parseDecimal('100.00')) {
      res.status(400).json({ error: 'Partner share percentage must be between 0 and 100.' });
      return;
    }

    const existingVersions = db.mandate_versions.filter((v) => v.mandate_id === mandate.mandate_id);
    const maxNo = existingVersions.reduce((acc, v) => Math.max(acc, v.version_no), 0);
    const nowIso = new Date().toISOString();
    const prevActive = existingVersions.find((v) => v.status === 'ACTIVE');

    if (prevActive) {
      await updateDoc(
        'mandate_versions',
        (v) => v.mandate_version_id === prevActive.mandate_version_id,
        (v) => ({ ...v, status: 'SUPERSEDED', effective_to: nowIso })
      );
    }

    const newVersionId = crypto.randomUUID();
    const platformPct = formatDecimal(parseDecimal('100.00') - shareVal);
    const newVersion = await appendDoc('mandate_versions', {
      _id: newVersionId,
      mandate_version_id: newVersionId,
      mandate_id: mandate.mandate_id,
      version_no: maxNo + 1,
      rate_type: body.rate_type,
      rate_value: formatDecimal(parseDecimal(body.rate_value)),
      calculation_basis: body.calculation_basis,
      partner_share_pct: formatDecimal(shareVal),
      platform_fee_pct: platformPct,
      tds_pct: formatDecimal(parseDecimal(body.tds_pct)),
      trigger_code: body.trigger_code,
      protection_days: body.protection_days,
      effective_from: nowIso,
      effective_to: null,
      status: 'ACTIVE',
      approved_by: req.auth!.user_id,
      note: body.note,
      created_at: nowIso,
    });

    await writeAudit(
      req.auth!.user_id,
      'mandate_versions',
      newVersionId,
      'VERSION_ACTIVATED',
      prevActive ? { mandate_version_id: prevActive.mandate_version_id, version_no: prevActive.version_no, rate_value: prevActive.rate_value } : null,
      { version_no: newVersion.version_no, rate_value: newVersion.rate_value, trigger_code: newVersion.trigger_code }
    );

    res.status(201).json({ mandate_version: newVersion });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to create mandate version.' });
  }
});

// ---------- LEADS, CONSENT, DUPLICATES & SITE VISITS ----------

function canAccessLead(auth: AuthedRequest['auth'], lead: Record<string, any>): boolean {
  if (!auth) return false;
  const roles = getUserRoles(auth.user_id);
  if (roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE')) return true;
  if (roles.includes('ADMIN') && userHasPermission(auth.user_id, 'manage_leads')) return true;
  const db = getDb();
  const partnerId = getPartnerIdForUser(auth.user_id);
  if (partnerId && lead.partner_id === partnerId) return true;
  const agencyIds = getAgencyIdsForUser(auth.user_id);
  if (lead.agency_id && agencyIds.includes(lead.agency_id)) return true;
  const builderIds = getBuilderIdsForUser(auth.user_id);
  const project = db.projects.find((p) => p.project_id === lead.project_id);
  if (project && builderIds.includes(project.builder_id)) return true;
  return false;
}

function shouldRedactLeadForBuilder(auth: AuthedRequest['auth'], lead: Record<string, any>): boolean {
  if (!auth) return true;
  const roles = getUserRoles(auth.user_id);
  if (roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE')) return false;
  if (roles.includes('ADMIN') && userHasPermission(auth.user_id, 'manage_leads')) return false;
  const partnerId = getPartnerIdForUser(auth.user_id);
  if (partnerId && lead.partner_id === partnerId) return false;
  const agencyIds = getAgencyIdsForUser(auth.user_id);
  if (lead.agency_id && agencyIds.includes(lead.agency_id)) return false;
  return true;
}

function hydrateLead(lead: Record<string, any>, opts?: { builderView?: boolean }) {
  const db = getDb();
  const customer = db.customers.find((c) => c.customer_id === lead.customer_id);
  const project = db.projects.find((p) => p.project_id === lead.project_id);
  const partner = db.partner_profiles.find((p) => p.partner_id === lead.partner_id);
  const mv = db.mandate_versions.find((v) => v.mandate_version_id === lead.mandate_version_id);
  const bookings = db.bookings.filter((b) => b.lead_id === lead.lead_id);

  // Builders see client name, stage (status), and unit only so they can register the client without bypassing DealKarta
  if (opts?.builderView) {
    return {
      lead_id: lead.lead_id,
      lead_ref: lead.lead_ref,
      customer_name: customer?.full_name || 'Unknown Client',
      customer_mobile: null,
      customer_email: null,
      project_id: lead.project_id,
      project_name: project?.project_name || 'Unknown',
      project_city: project?.city || '',
      partner_id: null,
      partner_name: 'DealKarta Protected Partner',
      mandate_version_id: null,
      mandate_version_no: null,
      route: lead.route,
      snapshot_rate_type: null,
      snapshot_rate_value: null,
      snapshot_basis: null,
      snapshot_partner_share_pct: null,
      snapshot_platform_fee_pct: null,
      snapshot_trigger_code: null,
      submitted_at: lead.submitted_at,
      protection_expires_at: lead.protection_expires_at,
      status: lead.status,
      budget_estimate: '',
      unit_interest: lead.unit_interest || '',
      consent: undefined,
      events: [],
      visits: [],
      duplicate_case: null,
      booking_count: bookings.length,
      builder_restricted: true,
    };
  }

  const consent = db.customer_consents.find((c) => c.lead_id === lead.lead_id);
  const events = db.lead_events
    .filter((e) => e.lead_id === lead.lead_id)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map((e) => ({
      ...e,
      actor_name: db.users.find((u) => u.user_id === e.actor_user_id)?.full_name || 'System User',
    }));
  const visits = db.site_visits.filter((v) => v.lead_id === lead.lead_id);
  const duplicate = db.duplicate_cases.find((d) => d.lead_id === lead.lead_id) || null;

  return {
    ...lead,
    customer_name: customer?.full_name || 'Unknown',
    customer_mobile: customer?.mobile_normalized || '',
    customer_email: customer?.email_normalized || '',
    project_name: project?.project_name || 'Unknown',
    project_city: project?.city || '',
    partner_name: partner?.display_name || 'Partner',
    mandate_version_no: mv?.version_no || null,
    consent,
    events,
    visits,
    duplicate_case: duplicate,
    booking_count: bookings.length,
    builder_restricted: false,
  };
}

apiRouter.get('/builder/leads', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const roles = getUserRoles(req.auth!.user_id);
  const builderIds = getBuilderIdsForUser(req.auth!.user_id);
  const isStaff =
    roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
    (roles.includes('ADMIN') && userHasPermission(req.auth!.user_id, 'manage_leads'));

  if (!isStaff && !roles.includes('BUILDER') && builderIds.length === 0) {
    res.status(403).json({ error: 'Builder portal access required.' });
    return;
  }

  const scoped = db.leads
    .filter((l) => {
      if (isStaff) return true;
      const project = db.projects.find((p) => p.project_id === l.project_id);
      return Boolean(project && builderIds.includes(project.builder_id));
    })
    .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())
    .map((l) => hydrateLead(l, { builderView: true }));

  res.json({
    builder_restricted: true,
    leads: scoped,
  });
});

apiRouter.get('/builder/projects', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const roles = getUserRoles(req.auth!.user_id);
  const builderIds = getBuilderIdsForUser(req.auth!.user_id);
  const isStaff =
    roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
    (roles.includes('ADMIN') && userHasPermission(req.auth!.user_id, 'manage_projects'));

  if (!isStaff && !roles.includes('BUILDER') && builderIds.length === 0) {
    res.status(403).json({ error: 'Builder portal access required.' });
    return;
  }

  const projects = db.projects
    .filter((p) =>
      isStaff ? true : builderIds.includes(p.builder_id) || p.submitted_by === req.auth!.user_id
    )
    .map((p) => {
      const builder = db.builders.find((b) => b.builder_id === p.builder_id);
      const bookedCount = db.bookings.filter((b) => b.project_id === p.project_id && b.status !== 'CANCELLED').length;
      const statuses =
        p.category === 'PLOTS'
          ? (db.plot_units || []).filter((pl) => pl.project_id === p.project_id).map((pl) => String(pl.status))
          : (db.tower_units || []).filter((tu) => tu.project_id === p.project_id).map((tu) => String(tu.status));
      const resolvedMrp = p.mrp_per_sqyd ?? p.price_per_sqyd ?? null;
      const { mandate: activeMandate, activeVersion } = getActiveMandateForProject(p.project_id, db);
      return {
        project_id: p.project_id,
        project_name: p.project_name,
        builder_name: builder?.brand_name || 'Developer',
        city: p.city,
        address: p.address || '',
        rera_ref: p.rera_ref || '',
        summary: p.summary || '',
        category: p.category,
        build_type: p.build_type || (p.category === 'PLOTS' ? 'PLOTS' : p.category === 'VILLAS' ? 'LOW_RISE' : 'HIGH_RISE'),
        status: p.status,
        commission_release_pct: Number(p.commission_release_pct ?? 25),
        price_per_sqyd: resolvedMrp ? String(resolvedMrp) : null,
        mrp_per_sqyd: resolvedMrp ? String(resolvedMrp) : null,
        freelancer_rate_per_sqyd: p.freelancer_rate_per_sqyd ? String(p.freelancer_rate_per_sqyd) : null,
        route: activeMandate?.route || 'PLATFORM_MEDIATED',
        rate_type: activeVersion?.rate_type || 'PERCENTAGE',
        rate_value: activeVersion?.rate_value ? String(activeVersion.rate_value) : '0.00',
        calculation_basis: activeVersion?.calculation_basis || 'BOOKING_VALUE',
        partner_share_pct: activeVersion?.partner_share_pct ? String(activeVersion.partner_share_pct) : '90.00',
        trigger_code: activeVersion?.trigger_code || 'BOOKING',
        protection_days: Number(activeVersion?.protection_days ?? 90),
        booked_count: bookedCount,
        available_inventory_count: statuses.filter((s) => s === 'AVAILABLE').length,
        booked_inventory_count: statuses.filter((s) => s === 'BOOKED').length,
        sold_inventory_count: statuses.filter((s) => s === 'SOLD').length,
        pending_change_request: getPendingChangeSummary(p.project_id, db),
      };
    });

  res.json({ projects });
});

function resolveAssignedManagersForProject(
  builderId: string,
  projectId: string,
  db = getDb()
) {
  return (db.builder_managers || [])
    .filter((m) => {
      if (!m || m.is_active === false) return false;
      if (m.builder_id !== builderId) return false;
      const scoped: string[] = Array.isArray(m.project_ids) ? m.project_ids : [];
      return scoped.length === 0 || scoped.includes(projectId);
    })
    .map((m) => ({
      manager_id: String(m.manager_id),
      builder_id: String(m.builder_id),
      full_name: String(m.full_name),
      designation: String(m.designation || 'Sales & Closing Manager'),
      mobile: String(m.mobile),
      email: String(m.email),
    }));
}

function canManageBuilderManagers(userId: string) {
  const roles = getUserRoles(userId);
  const builderIds = getBuilderIdsForUser(userId);
  const isStaff =
    roles.some((r) => r === 'MASTER' || r === 'OPS') ||
    (roles.includes('ADMIN') && userHasPermission(userId, 'manage_projects'));
  return { isStaff, builderIds, allowed: isStaff || roles.includes('BUILDER') || builderIds.length > 0 };
}

apiRouter.get('/builder/managers', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const access = canManageBuilderManagers(req.auth!.user_id);
  if (!access.allowed) {
    res.status(403).json({ error: 'Builder portal access required.' });
    return;
  }

  const buildersOut = db.builders
    .filter((b) => access.isStaff || access.builderIds.includes(b.builder_id))
    .map((b) => ({
      builder_id: b.builder_id,
      brand_name: b.brand_name,
      city: b.city,
    }))
    .sort((a, b) => a.brand_name.localeCompare(b.brand_name));

  const allowedBuilderIds = new Set(buildersOut.map((b) => b.builder_id));
  const projectsOut = db.projects
    .filter((p) => allowedBuilderIds.has(p.builder_id))
    .map((p) => ({
      project_id: p.project_id,
      builder_id: p.builder_id,
      project_name: p.project_name,
      city: p.city,
    }))
    .sort((a, b) => a.project_name.localeCompare(b.project_name));

  const projectNameMap = new Map(projectsOut.map((p) => [p.project_id, p.project_name]));
  const builderNameMap = new Map(buildersOut.map((b) => [b.builder_id, b.brand_name]));

  const managers = (db.builder_managers || [])
    .filter((m) => allowedBuilderIds.has(m.builder_id))
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
    .map((m) => {
      const pids: string[] = Array.isArray(m.project_ids) ? m.project_ids : [];
      return {
        manager_id: m.manager_id,
        builder_id: m.builder_id,
        builder_name: builderNameMap.get(m.builder_id) || 'Builder',
        project_ids: pids,
        project_names: pids.map((pid) => projectNameMap.get(pid)).filter(Boolean),
        full_name: m.full_name,
        designation: m.designation || 'Sales & Closing Manager',
        mobile: m.mobile,
        email: m.email,
        is_active: m.is_active !== false,
        created_at: m.created_at,
        updated_at: m.updated_at || m.created_at,
      };
    });

  res.json({
    managers,
    builders: buildersOut,
    projects: projectsOut,
  });
});

apiRouter.post('/builder/managers', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        builder_id: z.string().min(1).optional(),
        project_ids: z.array(z.string().min(1)).max(50).default([]),
        full_name: z.string().trim().min(2).max(100),
        designation: z.string().trim().min(2).max(80).default('Sales & Closing Manager'),
        mobile: z.string().trim().min(10).max(18),
        email: z.string().trim().email().max(160),
      })
      .parse(req.body);

    const db = getDb();
    const access = canManageBuilderManagers(req.auth!.user_id);
    if (!access.allowed) {
      res.status(403).json({ error: 'Builder portal access required.' });
      return;
    }

    const targetBuilderId =
      body.builder_id ||
      (access.builderIds.length > 0 ? access.builderIds[0] : undefined);
    if (!targetBuilderId) {
      res.status(400).json({ error: 'Please select a builder to assign this manager to.' });
      return;
    }
    const builder = db.builders.find((b) => b.builder_id === targetBuilderId);
    if (!builder) {
      res.status(404).json({ error: 'Builder not found.' });
      return;
    }
    if (!access.isStaff && !access.builderIds.includes(targetBuilderId)) {
      res.status(403).json({ error: 'You can only assign managers for your own builder account.' });
      return;
    }

    const validProjectIds = Array.from(new Set(body.project_ids)).filter((pid) =>
      db.projects.some((p) => p.project_id === pid && p.builder_id === targetBuilderId)
    );
    const nowIso = new Date().toISOString();
    const managerId = crypto.randomUUID();

    const doc = await appendDoc('builder_managers', {
      _id: managerId,
      manager_id: managerId,
      builder_id: targetBuilderId,
      project_ids: validProjectIds,
      full_name: body.full_name,
      designation: body.designation || 'Sales & Closing Manager',
      mobile: normalizeMobile(body.mobile),
      email: normalizeEmail(body.email),
      is_active: true,
      assigned_by_user_id: req.auth!.user_id,
      created_at: nowIso,
      updated_at: nowIso,
    });

    const staffUsers = db.users.filter((u) => {
      const uRoles = getUserRoles(u.user_id);
      return uRoles.includes('MASTER') || uRoles.includes('OPS');
    });
    const scopeText =
      validProjectIds.length === 0
        ? 'all projects'
        : `${validProjectIds.length} project(s)`;
    for (const staff of staffUsers) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: staff.user_id,
        channel: 'PUSH',
        template_code: 'BUILDER_MANAGER_ASSIGNED',
        summary: `${builder.brand_name} assigned manager ${body.full_name} (${body.mobile}) for ${scopeText} to assist partners & clients on bookings.`,
        status: 'SENT',
        sent_at: nowIso,
      });
    }

    await writeAudit(req.auth!.user_id, 'builder_managers', managerId, 'MANAGER_ASSIGNED', null, {
      builder_id: targetBuilderId,
      full_name: body.full_name,
      mobile: doc.mobile,
      email: doc.email,
      project_ids: validProjectIds,
    });

    res.status(201).json({
      manager: {
        ...doc,
        builder_name: builder.brand_name,
      },
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to assign manager.' });
  }
});

apiRouter.patch('/builder/managers/:managerId', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        full_name: z.string().trim().min(2).max(100).optional(),
        designation: z.string().trim().min(2).max(80).optional(),
        mobile: z.string().trim().min(10).max(18).optional(),
        email: z.string().trim().email().max(160).optional(),
        project_ids: z.array(z.string().min(1)).max(50).optional(),
        is_active: z.boolean().optional(),
      })
      .parse(req.body);

    const db = getDb();
    const existing = (db.builder_managers || []).find((m) => m.manager_id === req.params.managerId);
    if (!existing) {
      res.status(404).json({ error: 'Manager not found.' });
      return;
    }

    const access = canManageBuilderManagers(req.auth!.user_id);
    if (!access.allowed || (!access.isStaff && !access.builderIds.includes(existing.builder_id))) {
      res.status(403).json({ error: 'You can only update managers for your own builder account.' });
      return;
    }

    const nextProjectIds =
      body.project_ids !== undefined
        ? Array.from(new Set(body.project_ids)).filter((pid) =>
            db.projects.some((p) => p.project_id === pid && p.builder_id === existing.builder_id)
          )
        : existing.project_ids;

    const nowIso = new Date().toISOString();
    const updated = await updateDoc(
      'builder_managers',
      (m) => m.manager_id === existing.manager_id,
      (m) => ({
        ...m,
        full_name: body.full_name ?? m.full_name,
        designation: body.designation ?? m.designation,
        mobile: body.mobile ? normalizeMobile(body.mobile) : m.mobile,
        email: body.email ? normalizeEmail(body.email) : m.email,
        project_ids: nextProjectIds,
        is_active: body.is_active ?? m.is_active,
        updated_at: nowIso,
      })
    );

    await writeAudit(req.auth!.user_id, 'builder_managers', existing.manager_id, 'MANAGER_UPDATED', existing, updated);
    res.json({ manager: updated });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update manager.' });
  }
});

apiRouter.delete('/builder/managers/:managerId', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const existing = (db.builder_managers || []).find((m) => m.manager_id === req.params.managerId);
    if (!existing) {
      res.status(404).json({ error: 'Manager not found.' });
      return;
    }
    const access = canManageBuilderManagers(req.auth!.user_id);
    if (!access.allowed || (!access.isStaff && !access.builderIds.includes(existing.builder_id))) {
      res.status(403).json({ error: 'You can only remove managers for your own builder account.' });
      return;
    }
    await removeDoc('builder_managers', (m) => m.manager_id === existing.manager_id);
    await writeAudit(req.auth!.user_id, 'builder_managers', existing.manager_id, 'MANAGER_REMOVED', existing, null);
    res.json({ deleted: true, manager_id: existing.manager_id });
  } catch {
    res.status(500).json({ error: 'Failed to remove manager.' });
  }
});

function getPendingChangeSummary(projectId: string, db = getDb()) {
  const req = (db.project_change_requests || []).find(
    (r) => r.project_id === projectId && r.status === 'PENDING'
  );
  if (!req) return null;
  const changes = req.changes && typeof req.changes === 'object' ? req.changes : {};
  const previous = req.previous && typeof req.previous === 'object' ? req.previous : {};
  return {
    change_request_id: String(req.change_request_id),
    status: 'PENDING' as const,
    changed_fields: Object.keys(changes),
    changes,
    previous,
    submitted_at: String(req.submitted_at || req.updated_at || new Date().toISOString()),
  };
}

function buildProjectEditableSnapshot(project: Record<string, any>, db = getDb()): Record<string, any> {
  const { mandate: activeMandate, activeVersion } = getActiveMandateForProject(project.project_id, db);
  const resolvedMrp = project.mrp_per_sqyd ?? project.price_per_sqyd ?? null;
  return {
    project_name: String(project.project_name || ''),
    category: String(project.category || 'RESIDENTIAL'),
    build_type: project.build_type ? String(project.build_type) : null,
    city: String(project.city || ''),
    address: String(project.address || ''),
    rera_ref: String(project.rera_ref || ''),
    summary: String(project.summary || ''),
    commission_release_pct: Number(project.commission_release_pct ?? 25),
    mrp_per_sqyd: resolvedMrp ? String(resolvedMrp) : null,
    freelancer_rate_per_sqyd: project.freelancer_rate_per_sqyd ? String(project.freelancer_rate_per_sqyd) : null,
    route: activeMandate?.route ? String(activeMandate.route) : 'PLATFORM_MEDIATED',
    rate_type: activeVersion?.rate_type ? String(activeVersion.rate_type) : 'PERCENTAGE',
    rate_value: activeVersion?.rate_value !== undefined && activeVersion?.rate_value !== null ? String(activeVersion.rate_value) : null,
    partner_share_pct: activeVersion?.partner_share_pct !== undefined && activeVersion?.partner_share_pct !== null ? String(activeVersion.partner_share_pct) : '90.00',
    protection_days: Number(activeVersion?.protection_days ?? 90),
    trigger_code: activeVersion?.trigger_code ? String(activeVersion.trigger_code) : 'BOOKING',
  };
}

function normalizeComparable(val: unknown): string {
  if (val === undefined || val === null || val === '') return '';
  return String(val).trim();
}

function filterEffectiveChanges(
  previous: Record<string, any>,
  proposed: Record<string, any>
): Record<string, any> {
  const diff: Record<string, any> = {};
  for (const [key, value] of Object.entries(proposed)) {
    if (value === undefined) continue;
    if (normalizeComparable(previous[key]) !== normalizeComparable(value)) {
      diff[key] = value;
    }
  }
  return diff;
}

function canApproveProjectChanges(userId: string): boolean {
  const roles = getUserRoles(userId);
  return (
    roles.includes('MASTER') ||
    roles.includes('OPS') ||
    userHasPermission(userId, 'manage_projects') ||
    userHasPermission(userId, 'manage_verifications')
  );
}

async function applyProjectChangesToLive(
  project: Record<string, any>,
  changes: Record<string, any>,
  actorUserId: string,
  db = getDb()
) {
  const prevReleasePct = Number(project.commission_release_pct ?? 25);
  const nextCategory = (changes.category || project.category) as string;
  const nextReleasePct =
    changes.commission_release_pct !== undefined
      ? Number(changes.commission_release_pct)
      : prevReleasePct;
  const nextBuildType =
    nextCategory === 'PLOTS'
      ? 'PLOTS'
      : changes.build_type !== undefined
      ? changes.build_type
      : project.build_type || (nextCategory === 'VILLAS' ? 'LOW_RISE' : 'HIGH_RISE');

  const prevMrp = project.mrp_per_sqyd ?? project.price_per_sqyd ?? null;
  const prevFree = project.freelancer_rate_per_sqyd ?? null;
  const nextMrp =
    changes.mrp_per_sqyd !== undefined
      ? changes.mrp_per_sqyd
      : prevMrp
      ? String(prevMrp)
      : null;
  const nextFree =
    changes.freelancer_rate_per_sqyd !== undefined
      ? changes.freelancer_rate_per_sqyd
      : prevFree
      ? String(prevFree)
      : null;

  let plotSpreadRate: string | null = null;
  if (nextCategory === 'PLOTS' && nextMrp && nextFree) {
    const mrpDec = parseDecimal(String(nextMrp));
    const freeDec = parseDecimal(String(nextFree));
    if (mrpDec <= freeDec) {
      throw new Error('MRP per sq yd must be greater than the freelancer rate per sq yd.');
    }
    plotSpreadRate = formatDecimal(mrpDec - freeDec);
  }

  const updatedProject = await updateDoc(
    'projects',
    (p) => p.project_id === project.project_id,
    (p) => ({
      ...p,
      project_name: changes.project_name !== undefined ? changes.project_name : p.project_name,
      category: nextCategory,
      build_type: nextBuildType,
      city: changes.city !== undefined ? changes.city : p.city,
      address: changes.address !== undefined ? changes.address : p.address,
      rera_ref: changes.rera_ref !== undefined ? changes.rera_ref : p.rera_ref,
      summary: changes.summary !== undefined ? changes.summary : p.summary,
      commission_release_pct: nextReleasePct,
      price_per_sqyd: nextCategory === 'PLOTS' ? nextMrp : p.price_per_sqyd,
      mrp_per_sqyd: nextCategory === 'PLOTS' ? nextMrp : p.mrp_per_sqyd,
      freelancer_rate_per_sqyd: nextCategory === 'PLOTS' ? nextFree : p.freelancer_rate_per_sqyd,
    })
  );

  const { mandate: activeMandate, activeVersion } = getActiveMandateForProject(project.project_id, db);
  if (activeMandate && changes.route) {
    await updateDoc(
      'commission_mandates',
      (m) => m.mandate_id === activeMandate.mandate_id,
      (m) => ({ ...m, route: changes.route })
    );
  }

  if (activeVersion) {
    const shouldUpdateMandate =
      plotSpreadRate !== null ||
      changes.rate_type !== undefined ||
      changes.rate_value !== undefined ||
      changes.partner_share_pct !== undefined ||
      changes.protection_days !== undefined ||
      changes.trigger_code !== undefined;

    if (shouldUpdateMandate) {
      const nextRateType = plotSpreadRate
        ? 'PER_SQYD'
        : changes.rate_type || activeVersion.rate_type || 'PERCENTAGE';
      const nextRateValue = plotSpreadRate
        ? plotSpreadRate
        : changes.rate_value !== undefined && changes.rate_value !== null && String(changes.rate_value).trim() !== ''
        ? formatDecimal(parseDecimal(String(changes.rate_value)))
        : String(activeVersion.rate_value);
      const nextCalcBasis = plotSpreadRate
        ? 'AREA'
        : nextRateType === 'FIXED'
        ? 'UNIT'
        : nextRateType === 'PER_SQYD'
        ? 'AREA'
        : 'BOOKING_VALUE';
      const nextShare =
        changes.partner_share_pct !== undefined &&
        changes.partner_share_pct !== null &&
        String(changes.partner_share_pct).trim() !== ''
          ? formatDecimal(parseDecimal(String(changes.partner_share_pct)))
          : String(activeVersion.partner_share_pct || '90.00');
      const nextPlatformPct = formatDecimal(parseDecimal('100.00') - parseDecimal(nextShare));

      await updateDoc(
        'mandate_versions',
        (mv) => mv.mandate_version_id === activeVersion.mandate_version_id,
        (mv) => ({
          ...mv,
          rate_type: nextRateType,
          rate_value: nextRateValue,
          calculation_basis: nextCalcBasis,
          partner_share_pct: nextShare,
          platform_fee_pct: nextPlatformPct,
          protection_days:
            changes.protection_days !== undefined
              ? Number(changes.protection_days)
              : mv.protection_days ?? 90,
          trigger_code: changes.trigger_code ?? mv.trigger_code ?? 'BOOKING',
        })
      );
    }
  }

  // If commission release % changed, sync pending bookings & unlock partner alerts
  if (nextReleasePct !== prevReleasePct) {
    const nowIso = new Date().toISOString();
    const matchingBookings = db.bookings.filter(
      (b) =>
        b.project_id === project.project_id &&
        b.status !== 'CANCELLED' &&
        b.status !== 'SOLD' &&
        b.payment_status !== 'PAID'
    );
    for (const bk of matchingBookings) {
      const saleVal = Number(bk.sale_value || 0);
      const paidVal = Number(bk.client_paid_amount || 0);
      const paidPct = saleVal > 0 ? Math.min(100, Math.round((paidVal / saleVal) * 10000) / 100) : 0;
      const reachedNow = paidPct >= nextReleasePct;
      const newlyEligible = reachedNow && !bk.commission_release_eligible;

      await updateDoc(
        'bookings',
        (b) => b.booking_id === bk.booking_id,
        (b) => ({
          ...b,
          commission_release_pct: nextReleasePct,
          commission_release_eligible: reachedNow ? true : Boolean(b.commission_release_eligible),
          commission_release_reached_at: newlyEligible ? nowIso : b.commission_release_reached_at || null,
          commission_release_popup_seen_at: newlyEligible ? null : b.commission_release_popup_seen_at || null,
        })
      );

      if (newlyEligible) {
        const lead = db.leads.find((l) => l.lead_id === bk.lead_id);
        const partner = lead ? db.partner_profiles.find((p) => p.partner_id === lead.partner_id) : null;
        if (partner?.user_id) {
          await appendDoc('notifications', {
            _id: crypto.randomUUID(),
            notification_id: crypto.randomUUID(),
            user_id: partner.user_id,
            channel: 'PUSH',
            template_code: 'COMMISSION_RELEASE_READY',
            summary: `Commission release milestone (${nextReleasePct}%) reached for ${bk.unit_ref} at ${project.project_name}!`,
            status: 'SENT',
            sent_at: nowIso,
          });
        }
      }
    }
  }

  return { updatedProject, plotSpreadRate, nextReleasePct, actorUserId };
}

async function queueProjectChangeRequest(
  project: Record<string, any>,
  actorUserId: string,
  proposedFields: Record<string, any>,
  db = getDb()
) {
  const previous = buildProjectEditableSnapshot(project, db);
  const existing = (db.project_change_requests || []).find(
    (r) => r.project_id === project.project_id && r.status === 'PENDING'
  );
  const mergedProposed: Record<string, any> = {
    ...(existing?.changes && typeof existing.changes === 'object' ? existing.changes : {}),
    ...Object.fromEntries(Object.entries(proposedFields).filter(([, v]) => v !== undefined)),
  };

  // Keep plotted rate_value strictly synchronized with MRP - Freelancer Rate when plotted
  const effectiveCategory = String(mergedProposed.category || previous.category);
  const effectiveMrp =
    mergedProposed.mrp_per_sqyd !== undefined ? mergedProposed.mrp_per_sqyd : previous.mrp_per_sqyd;
  const effectiveFree =
    mergedProposed.freelancer_rate_per_sqyd !== undefined
      ? mergedProposed.freelancer_rate_per_sqyd
      : previous.freelancer_rate_per_sqyd;
  if (effectiveCategory === 'PLOTS' && effectiveMrp && effectiveFree) {
    const mrpDec = parseDecimal(String(effectiveMrp));
    const freeDec = parseDecimal(String(effectiveFree));
    if (mrpDec > freeDec) {
      mergedProposed.rate_type = 'PER_SQYD';
      mergedProposed.rate_value = formatDecimal(mrpDec - freeDec);
    }
  }

  const effectiveChanges = filterEffectiveChanges(previous, mergedProposed);
  if (Object.keys(effectiveChanges).length === 0) {
    return { noChanges: true as const, changeRequest: null };
  }

  const nowIso = new Date().toISOString();
  let saved: Record<string, any> | null = null;
  if (existing) {
    saved = await updateDoc(
      'project_change_requests',
      (r) => r.change_request_id === existing.change_request_id,
      (r) => ({
        ...r,
        previous,
        changes: effectiveChanges,
        submitted_by: actorUserId,
        submitted_at: nowIso,
        updated_at: nowIso,
      })
    );
  } else {
    const changeReqId = crypto.randomUUID();
    const record = {
      _id: changeReqId,
      change_request_id: changeReqId,
      project_id: project.project_id,
      builder_id: project.builder_id,
      submitted_by: actorUserId,
      status: 'PENDING',
      previous,
      changes: effectiveChanges,
      review_note: '',
      reviewed_by: null,
      reviewed_at: null,
      submitted_at: nowIso,
      updated_at: nowIso,
    };
    saved = await appendDoc('project_change_requests', record);
  }

  await writeAudit(
    actorUserId,
    'project_change_requests',
    saved?.change_request_id || project.project_id,
    'PROJECT_CHANGE_REQUESTED',
    previous,
    effectiveChanges
  );

  return {
    noChanges: false as const,
    changeRequest: saved,
    changedFields: Object.keys(effectiveChanges),
  };
}

apiRouter.patch('/projects/:projectId/commission-release', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        commission_release_pct: z.coerce.number().int().min(1).max(100),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (!canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only update commission release % for your own projects.' });
      return;
    }

    const prevPct = Number(project.commission_release_pct ?? 25);
    const nextPct = body.commission_release_pct;

    if (isBuilderOnlyUser(req.auth!.user_id) && project.status === 'ACTIVE') {
      const queued = await queueProjectChangeRequest(
        project,
        req.auth!.user_id,
        { commission_release_pct: nextPct },
        db
      );
      if (queued.noChanges) {
        res.json({
          pending_approval: false,
          project,
          commission_release_pct: prevPct,
          message: 'No changes detected.',
        });
        return;
      }
      res.status(202).json({
        pending_approval: true,
        change_request: queued.changeRequest,
        project,
        commission_release_pct: prevPct,
        message:
          'Changes sent to admin for approval. Live project details will remain unchanged until approved.',
      });
      return;
    }

    const { updatedProject } = await applyProjectChangesToLive(
      project,
      { commission_release_pct: nextPct },
      req.auth!.user_id,
      db
    );

    await writeAudit(
      req.auth!.user_id,
      'projects',
      project.project_id,
      'COMMISSION_RELEASE_PCT_UPDATED',
      { commission_release_pct: prevPct },
      { commission_release_pct: nextPct }
    );

    res.json({ project: updatedProject, commission_release_pct: nextPct, pending_approval: false });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update commission release percentage.' });
  }
});

apiRouter.patch('/projects/:projectId/plot-pricing', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        mrp_per_sqyd: decimalString.optional().or(z.literal('')).nullable(),
        freelancer_rate_per_sqyd: decimalString.optional().or(z.literal('')).nullable(),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (project.category !== 'PLOTS') {
      res.status(400).json({ error: 'Per sq yd pricing applies only to plotted projects.' });
      return;
    }
    if (!canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only update pricing for your own projects.' });
      return;
    }

    const mrpStr = typeof body.mrp_per_sqyd === 'string' ? body.mrp_per_sqyd.trim() : '';
    const freelancerStr =
      typeof body.freelancer_rate_per_sqyd === 'string' ? body.freelancer_rate_per_sqyd.trim() : '';

    if (mrpStr && parseDecimal(mrpStr) <= 0n) {
      res.status(400).json({ error: 'MRP per sq yd must be greater than zero.' });
      return;
    }
    if (freelancerStr && parseDecimal(freelancerStr) <= 0n) {
      res.status(400).json({ error: 'Freelancer rate per sq yd must be greater than zero.' });
      return;
    }

    const prevMrp = project.mrp_per_sqyd ?? project.price_per_sqyd ?? null;
    const prevFreelancer = project.freelancer_rate_per_sqyd ?? null;
    const nextMrp =
      body.mrp_per_sqyd === undefined
        ? prevMrp
          ? String(prevMrp)
          : null
        : mrpStr
        ? formatDecimal(parseDecimal(mrpStr))
        : null;
    const nextFreelancer =
      body.freelancer_rate_per_sqyd === undefined
        ? prevFreelancer
          ? String(prevFreelancer)
          : null
        : freelancerStr
        ? formatDecimal(parseDecimal(freelancerStr))
        : null;

    const mrpValDec = nextMrp ? parseDecimal(nextMrp) : 0n;
    const freeValDec = nextFreelancer ? parseDecimal(nextFreelancer) : 0n;
    let computedRateValue: string | null = null;
    if (nextMrp && nextFreelancer) {
      if (mrpValDec <= freeValDec) {
        res.status(400).json({
          error: 'MRP per sq yd must be greater than the freelancer rate per sq yd.',
        });
        return;
      }
      computedRateValue = formatDecimal(mrpValDec - freeValDec);
    }

    if (isBuilderOnlyUser(req.auth!.user_id) && project.status === 'ACTIVE') {
      const queued = await queueProjectChangeRequest(
        project,
        req.auth!.user_id,
        {
          mrp_per_sqyd: nextMrp,
          freelancer_rate_per_sqyd: nextFreelancer,
          ...(computedRateValue ? { rate_type: 'PER_SQYD', rate_value: computedRateValue } : {}),
        },
        db
      );
      if (queued.noChanges) {
        res.json({
          pending_approval: false,
          project,
          mrp_per_sqyd: prevMrp,
          freelancer_rate_per_sqyd: prevFreelancer,
          rate_value: computedRateValue,
          message: 'No changes detected.',
        });
        return;
      }
      res.status(202).json({
        pending_approval: true,
        change_request: queued.changeRequest,
        project,
        mrp_per_sqyd: prevMrp,
        freelancer_rate_per_sqyd: prevFreelancer,
        rate_value: computedRateValue,
        message:
          'Plot pricing changes sent to admin for approval. Live prices will remain unchanged until approved.',
      });
      return;
    }

    const { updatedProject } = await applyProjectChangesToLive(
      project,
      {
        mrp_per_sqyd: nextMrp,
        freelancer_rate_per_sqyd: nextFreelancer,
        ...(computedRateValue ? { rate_type: 'PER_SQYD', rate_value: computedRateValue } : {}),
      },
      req.auth!.user_id,
      db
    );

    await writeAudit(
      req.auth!.user_id,
      'projects',
      project.project_id,
      'PLOT_PRICING_UPDATED',
      { mrp_per_sqyd: prevMrp, freelancer_rate_per_sqyd: prevFreelancer },
      { mrp_per_sqyd: nextMrp, freelancer_rate_per_sqyd: nextFreelancer, rate_value: computedRateValue }
    );

    res.json({
      project: updatedProject,
      mrp_per_sqyd: nextMrp,
      freelancer_rate_per_sqyd: nextFreelancer,
      rate_value: computedRateValue,
      pending_approval: false,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update plot pricing.' });
  }
});

apiRouter.patch('/projects/:projectId', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        project_name: z.string().trim().min(3).max(140).optional(),
        category: z.enum(['RESIDENTIAL', 'COMMERCIAL', 'PLOTS', 'VILLAS']).optional(),
        build_type: z.enum(['HIGH_RISE', 'LOW_RISE', 'PLOTS', 'COMMERCIAL', 'VILLAS']).optional().nullable(),
        city: z.string().trim().min(2).max(60).optional(),
        address: z.string().trim().min(5).max(220).optional(),
        rera_ref: z.string().trim().min(4).max(100).optional(),
        summary: z.string().trim().max(400).optional(),
        commission_release_pct: z.coerce.number().int().min(1).max(100).optional(),
        mrp_per_sqyd: decimalString.optional().or(z.literal('')).nullable(),
        freelancer_rate_per_sqyd: decimalString.optional().or(z.literal('')).nullable(),
        route: z.enum(['DIRECT_BUILDER', 'PLATFORM_MEDIATED']).optional(),
        rate_type: z.enum(['PERCENTAGE', 'FIXED', 'PER_SQYD', 'PER_UNIT']).optional(),
        rate_value: decimalString.optional().or(z.literal('')),
        partner_share_pct: decimalString.optional().or(z.literal('')),
        protection_days: z.coerce.number().int().min(7).max(365).optional(),
        trigger_code: z.enum(['BOOKING', 'COLLECTION_THRESHOLD', 'REGISTRATION']).optional(),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === req.params.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (!canUserManageProjectPlots(req.auth!.user_id, project)) {
      res.status(403).json({ error: 'You can only edit details for your own projects.' });
      return;
    }

    const nextCategory = body.category || project.category;
    const prevMrp = project.mrp_per_sqyd ?? project.price_per_sqyd ?? null;
    const prevFree = project.freelancer_rate_per_sqyd ?? null;

    const mrpStr =
      body.mrp_per_sqyd === undefined
        ? prevMrp
          ? String(prevMrp)
          : ''
        : typeof body.mrp_per_sqyd === 'string'
        ? body.mrp_per_sqyd.trim()
        : '';
    const freeStr =
      body.freelancer_rate_per_sqyd === undefined
        ? prevFree
          ? String(prevFree)
          : ''
        : typeof body.freelancer_rate_per_sqyd === 'string'
        ? body.freelancer_rate_per_sqyd.trim()
        : '';

    let nextMrp: string | null = prevMrp ? String(prevMrp) : null;
    let nextFree: string | null = prevFree ? String(prevFree) : null;
    let plotSpreadRate: string | null = null;

    if (nextCategory === 'PLOTS') {
      if (mrpStr && parseDecimal(mrpStr) <= 0n) {
        res.status(400).json({ error: 'MRP per sq yd must be greater than zero.' });
        return;
      }
      if (freeStr && parseDecimal(freeStr) <= 0n) {
        res.status(400).json({ error: 'Freelancer rate per sq yd must be greater than zero.' });
        return;
      }
      nextMrp = mrpStr ? formatDecimal(parseDecimal(mrpStr)) : null;
      nextFree = freeStr ? formatDecimal(parseDecimal(freeStr)) : null;
      if (nextMrp && nextFree) {
        const mrpDec = parseDecimal(nextMrp);
        const freeDec = parseDecimal(nextFree);
        if (mrpDec <= freeDec) {
          res.status(400).json({
            error: 'MRP per sq yd must be greater than the freelancer rate per sq yd.',
          });
          return;
        }
        plotSpreadRate = formatDecimal(mrpDec - freeDec);
      }
    }

    if (body.partner_share_pct && body.partner_share_pct.trim()) {
      const shareDec = parseDecimal(body.partner_share_pct);
      if (shareDec <= 0n || shareDec > parseDecimal('100.00')) {
        res.status(400).json({ error: 'Partner share percentage must be between 0 and 100.' });
        return;
      }
    }

    const beforeSnapshot = buildProjectEditableSnapshot(project, db);
    const nextBuildType =
      nextCategory === 'PLOTS'
        ? 'PLOTS'
        : body.build_type || project.build_type || (nextCategory === 'VILLAS' ? 'LOW_RISE' : 'HIGH_RISE');

    const normalizedProposed: Record<string, any> = {
      ...(body.project_name !== undefined ? { project_name: body.project_name } : {}),
      ...(body.category !== undefined ? { category: nextCategory } : {}),
      ...(body.build_type !== undefined || body.category !== undefined ? { build_type: nextBuildType } : {}),
      ...(body.city !== undefined ? { city: body.city } : {}),
      ...(body.address !== undefined ? { address: body.address } : {}),
      ...(body.rera_ref !== undefined ? { rera_ref: body.rera_ref } : {}),
      ...(body.summary !== undefined ? { summary: body.summary } : {}),
      ...(body.commission_release_pct !== undefined
        ? { commission_release_pct: body.commission_release_pct }
        : {}),
      ...(nextCategory === 'PLOTS' && (body.mrp_per_sqyd !== undefined || body.category === 'PLOTS')
        ? { mrp_per_sqyd: nextMrp }
        : {}),
      ...(nextCategory === 'PLOTS' && (body.freelancer_rate_per_sqyd !== undefined || body.category === 'PLOTS')
        ? { freelancer_rate_per_sqyd: nextFree }
        : {}),
      ...(body.route !== undefined ? { route: body.route } : {}),
      ...(plotSpreadRate !== null
        ? { rate_type: 'PER_SQYD', rate_value: plotSpreadRate }
        : {
            ...(body.rate_type !== undefined ? { rate_type: body.rate_type } : {}),
            ...(body.rate_value !== undefined && body.rate_value.trim() !== ''
              ? { rate_value: formatDecimal(parseDecimal(body.rate_value)) }
              : {}),
          }),
      ...(body.partner_share_pct !== undefined && body.partner_share_pct.trim() !== ''
        ? { partner_share_pct: formatDecimal(parseDecimal(body.partner_share_pct)) }
        : {}),
      ...(body.protection_days !== undefined ? { protection_days: body.protection_days } : {}),
      ...(body.trigger_code !== undefined ? { trigger_code: body.trigger_code } : {}),
    };

    if (isBuilderOnlyUser(req.auth!.user_id) && project.status === 'ACTIVE') {
      const queued = await queueProjectChangeRequest(project, req.auth!.user_id, normalizedProposed, db);
      if (queued.noChanges) {
        res.json({
          pending_approval: false,
          project: hydrateProjectCard(project, true),
          rate_value: plotSpreadRate,
          message: 'No changes detected.',
        });
        return;
      }
      res.status(202).json({
        pending_approval: true,
        change_request: queued.changeRequest,
        project: {
          ...hydrateProjectCard(project, true),
          pending_change_request: getPendingChangeSummary(project.project_id, db),
        },
        rate_value: plotSpreadRate,
        message:
          'Changes sent to admin for approval. Live project details will remain unchanged until approved.',
      });
      return;
    }

    const { updatedProject } = await applyProjectChangesToLive(
      project,
      normalizedProposed,
      req.auth!.user_id,
      db
    );

    await writeAudit(
      req.auth!.user_id,
      'projects',
      project.project_id,
      'PROJECT_UPDATED',
      beforeSnapshot,
      normalizedProposed
    );

    res.json({
      project: updatedProject ? hydrateProjectCard(updatedProject, true) : null,
      rate_value: plotSpreadRate,
      pending_approval: false,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update project details.' });
  }
});

apiRouter.get('/builder/bookings', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const roles = getUserRoles(req.auth!.user_id);
  const builderIds = getBuilderIdsForUser(req.auth!.user_id);
  const isStaff =
    roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
    (roles.includes('ADMIN') && userHasPermission(req.auth!.user_id, 'manage_bookings'));

  if (!isStaff && !roles.includes('BUILDER') && builderIds.length === 0) {
    res.status(403).json({ error: 'Builder portal access required.' });
    return;
  }

  const list = db.bookings
    .filter((b) => {
      if (b.status === 'CANCELLED') return false;
      if (isStaff) return true;
      const project = db.projects.find((p) => p.project_id === b.project_id);
      return Boolean(project && builderIds.includes(project.builder_id));
    })
    .sort((a, b) => new Date(b.booked_at).getTime() - new Date(a.booked_at).getTime())
    .map((b) => {
      const lead = db.leads.find((l) => l.lead_id === b.lead_id);
      const project = db.projects.find((p) => p.project_id === b.project_id);
      const customer = lead ? db.customers.find((c) => c.customer_id === lead.customer_id) : null;
      const metrics = resolveBookingPaymentMetrics(b, project);
      return {
        booking_id: b.booking_id,
        booking_ref: b.booking_ref,
        lead_ref: lead?.lead_ref || '',
        project_id: b.project_id,
        project_name: project?.project_name || 'Project',
        customer_name: customer?.full_name || 'Client',
        unit_ref: b.unit_ref,
        booked_at: b.booked_at,
        sale_value: String(b.sale_value || '0.00'),
        currency: b.currency || 'INR',
        status: b.status,
        payment_status: b.payment_status === 'PAID' || b.status === 'SOLD' ? 'PAID' : 'PENDING',
        paid_at: b.paid_at || null,
        ...metrics,
        payment_history: (Array.isArray(b.payment_history) ? b.payment_history : []).map((ph: Record<string, any>) => ({
          ...ph,
          recorded_by_name: ph?.recorded_by_role === 'PARTNER' ? 'Partner' : ph?.recorded_by_name,
        })),
      };
    });

  res.json({ bookings: list });
});

apiRouter.get('/leads', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
  const scoped = db.leads
    .filter((l) => canAccessLead(req.auth, l))
    .filter((l) => (!status || status === 'ALL' ? true : l.status === status))
    .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime());

  const duplicateCases = db.duplicate_cases
    .map((dc) => {
      const lead = db.leads.find((l) => l.lead_id === dc.lead_id);
      const matched = db.leads.find((l) => l.lead_id === dc.matched_lead_id);
      if (!lead || !canAccessLead(req.auth, lead)) return null;
      return {
        ...dc,
        lead_ref: lead.lead_ref,
        matched_lead_ref: matched?.lead_ref || dc.matched_lead_id,
        project_name: db.projects.find((p) => p.project_id === lead.project_id)?.project_name || '',
        customer_name: db.customers.find((c) => c.customer_id === lead.customer_id)?.full_name || '',
      };
    })
    .filter(Boolean);

  const callerRoles = getUserRoles(req.auth!.user_id);
  const canListAllPartners =
    callerRoles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
    (callerRoles.includes('ADMIN') && userHasPermission(req.auth!.user_id, 'manage_leads'));
  const ownPartnerId = getPartnerIdForUser(req.auth!.user_id);
  const visiblePartners = canListAllPartners
    ? db.partner_profiles
    : ownPartnerId
    ? db.partner_profiles.filter((p) => p.partner_id === ownPartnerId)
    : [];

  res.json({
    leads: scoped.map((l) => hydrateLead(l, { builderView: shouldRedactLeadForBuilder(req.auth, l) })),
    duplicate_cases: duplicateCases,
    partners: visiblePartners.map((p) => ({
      partner_id: p.partner_id,
      display_name: p.display_name,
      kyc_status: p.kyc_status,
    })),
  });
});

apiRouter.post('/leads', requireAuth, requirePerm('manage_leads', 'OPS', 'PARTNER', 'AGENCY_OWNER'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        customer_name: z.string().trim().min(2).max(120),
        customer_mobile: z.string().trim().min(10).max(18),
        customer_email: z.string().trim().email().max(160).optional().or(z.literal('')),
        project_id: z.string().min(1),
        partner_id: z.string().optional(),
        unit_interest: z.string().trim().max(120).optional(),
        budget_estimate: z.string().trim().max(60).optional(),
        consent_granted: z.literal(true, {
          message: 'Customer consent must be captured before submitting a lead.',
        }),
        consent_notice_version: z.string().trim().min(2).max(40).default('DPDP-2026.2'),
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === body.project_id);
    if (!project) {
      res.status(404).json({ error: 'Selected project not found.' });
      return;
    }
    if (!isProjectPubliclyLive(project, db)) {
      res.status(409).json({
        error: 'Leads can only be registered on approved live projects from verified builders.',
      });
      return;
    }

    const mandate = db.commission_mandates.find((m) => m.project_id === project.project_id && m.status === 'ACTIVE');
    const activeVersion = mandate
      ? db.mandate_versions
          .filter((mv) => mv.mandate_id === mandate.mandate_id)
          .sort((a, b) => b.version_no - a.version_no)
          .find((mv) => mv.status === 'ACTIVE')
      : null;

    if (!mandate || !activeVersion) {
      res.status(409).json({ error: 'No active commission mandate version exists for this project.' });
      return;
    }

    // Determine partner profile (Master / delegated Admins can assign any partner; partners use their own)
    let partnerId = getPartnerIdForUser(req.auth!.user_id);
    if (
      !partnerId &&
      (getUserRoles(req.auth!.user_id).some((r) => r === 'MASTER' || r === 'OPS') ||
        userHasPermission(req.auth!.user_id, 'manage_leads'))
    ) {
      partnerId = body.partner_id || db.partner_profiles[0]?.partner_id || null;
    }
    if (!partnerId) {
      res.status(400).json({ error: 'No partner profile linked to this account.' });
      return;
    }

    const mobileNorm = normalizeMobile(body.customer_mobile);
    const emailNorm = body.customer_email ? normalizeEmail(body.customer_email) : null;

    // Non-unique mobile rule: reuse customer record if same mobile+email, never reject cross-project!
    let customer = db.customers.find((c) => c.mobile_normalized === mobileNorm);
    const nowIso = new Date().toISOString();
    if (!customer) {
      const custId = crypto.randomUUID();
      customer = await appendDoc('customers', {
        _id: custId,
        customer_id: custId,
        full_name: body.customer_name,
        mobile_normalized: mobileNorm,
        email_normalized: emailNorm,
        created_at: nowIso,
      });
    }

    // Duplicate check scoped strictly by (project_id, active protection window)
    const matchingPriorLead = db.leads.find((l) => {
      if (l.project_id !== project.project_id) return false;
      if (l.status === 'REJECTED' || l.status === 'EXPIRED') return false;
      const withinWindow = new Date(l.protection_expires_at).getTime() > Date.now();
      return withinWindow && l.customer_id === customer!.customer_id;
    });

    const leadId = crypto.randomUUID();
    const leadRef = generateRef('PNX');
    const agencyMembership = db.agency_members.find(
      (m) => m.user_id === db.partner_profiles.find((p) => p.partner_id === partnerId)?.user_id
    );
    const protectionExpiresAt = new Date(
      Date.now() + Number(activeVersion.protection_days) * 86_400_000
    ).toISOString();

    const status = matchingPriorLead ? 'DUPLICATE_REVIEW' : 'SUBMITTED';

    const lead = await appendDoc('leads', {
      _id: leadId,
      lead_id: leadId,
      lead_ref: leadRef,
      customer_id: customer.customer_id,
      project_id: project.project_id,
      partner_id: partnerId,
      agency_id: agencyMembership?.agency_id || null,
      mandate_version_id: activeVersion.mandate_version_id,
      route: mandate.route,
      snapshot_rate_type: activeVersion.rate_type,
      snapshot_rate_value: activeVersion.rate_value,
      snapshot_basis: activeVersion.calculation_basis,
      snapshot_partner_share_pct: activeVersion.partner_share_pct,
      snapshot_platform_fee_pct: activeVersion.platform_fee_pct,
      snapshot_trigger_code: activeVersion.trigger_code,
      submitted_at: nowIso,
      protection_expires_at: protectionExpiresAt,
      status,
      budget_estimate: body.budget_estimate || '',
      unit_interest: body.unit_interest || '',
    });

    // Separate versioned consent record
    await appendDoc('customer_consents', {
      _id: crypto.randomUUID(),
      consent_id: crypto.randomUUID(),
      customer_id: customer.customer_id,
      lead_id: leadId,
      purpose: 'PROJECT_ENQUIRY_CONTACT',
      notice_version: body.consent_notice_version,
      status: 'GRANTED',
      captured_at: nowIso,
      source: 'PARTNER_PORTAL',
    });

    if (matchingPriorLead) {
      await appendDoc('duplicate_cases', {
        _id: crypto.randomUUID(),
        duplicate_case_id: crypto.randomUUID(),
        lead_id: leadId,
        matched_lead_id: matchingPriorLead.lead_id,
        reason_code: 'SAME_MOBILE_PROJECT_WINDOW',
        resolution: 'OPEN',
        resolution_note: '',
        resolved_by: null,
        created_at: nowIso,
        resolved_at: null,
      });
    }

    await appendDoc('lead_events', {
      _id: crypto.randomUUID(),
      event_id: crypto.randomUUID(),
      lead_id: leadId,
      actor_user_id: req.auth!.user_id,
      event_type: matchingPriorLead ? 'DUPLICATE_FLAGGED' : 'CREATED',
      from_status: null,
      to_status: status,
      note: matchingPriorLead
        ? `Matched active protected lead ${matchingPriorLead.lead_ref} on ${project.project_name}. Preserved for review.`
        : `Registered with locked mandate v${activeVersion.version_no} (${activeVersion.rate_value} ${activeVersion.rate_type}).`,
      created_at: nowIso,
    });

    await appendDoc('notifications', {
      _id: crypto.randomUUID(),
      notification_id: crypto.randomUUID(),
      user_id: req.auth!.user_id,
      channel: 'EMAIL',
      template_code: matchingPriorLead ? 'LEAD_DUPLICATE_FLAGGED' : 'LEAD_SUBMITTED',
      summary: `Lead ${leadRef} for ${project.project_name} recorded (${status}).`,
      status: 'SENT',
      sent_at: nowIso,
    });

    await writeAudit(req.auth!.user_id, 'leads', leadId, 'LEAD_REGISTERED', null, {
      lead_ref: leadRef,
      mandate_version_id: activeVersion.mandate_version_id,
      status,
    });

    res.status(201).json({ lead: hydrateLead(lead), duplicate_detected: Boolean(matchingPriorLead) });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to register lead.' });
  }
});

apiRouter.post('/leads/:id/events', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const lead = db.leads.find((l) => l.lead_id === req.params.id);
    if (!lead || !canAccessLead(req.auth, lead)) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }

    const body = z
      .object({
        to_status: z.enum(['ACCEPTED', 'VISIT_SCHEDULED', 'VISITED', 'REJECTED']).optional(),
        note: z.string().trim().min(2).max(400),
      })
      .parse(req.body);

    const nowIso = new Date().toISOString();
    const prevStatus = lead.status;
    if (body.to_status && body.to_status !== prevStatus) {
      const userId = req.auth!.user_id;
      const roles = getUserRoles(userId);
      const isStaff =
        roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
        (roles.includes('ADMIN') && userHasPermission(userId, 'manage_leads'));
      const project = db.projects.find((p) => p.project_id === lead.project_id);
      const isOwningBuilder = Boolean(
        project && getBuilderIdsForUser(userId).includes(project.builder_id)
      );
      if (!isStaff && !isOwningBuilder) {
        res.status(403).json({
          error: 'Only staff or the project builder can change lead status. You may still add notes.',
        });
        return;
      }
      await updateDoc('leads', (l) => l.lead_id === lead.lead_id, (l) => ({
        ...l,
        status: body.to_status,
      }));
    }

    const ev = await appendDoc('lead_events', {
      _id: crypto.randomUUID(),
      event_id: crypto.randomUUID(),
      lead_id: lead.lead_id,
      actor_user_id: req.auth!.user_id,
      event_type: body.to_status ? 'STATUS_CHANGE' : 'NOTE',
      from_status: prevStatus,
      to_status: body.to_status || prevStatus,
      note: body.note,
      created_at: nowIso,
    });

    await writeAudit(req.auth!.user_id, 'lead_events', ev.event_id, 'EVENT_APPENDED', { status: prevStatus }, { status: ev.to_status, note: body.note });
    res.status(201).json({ event: ev });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to append lead event.' });
  }
});

apiRouter.post('/leads/:id/visits', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const lead = db.leads.find((l) => l.lead_id === req.params.id);
    if (!lead || !canAccessLead(req.auth, lead)) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }

    const body = z
      .object({
        scheduled_at: z.string().min(10),
        outcome: z.string().trim().max(300).optional(),
      })
      .parse(req.body);

    const visitId = crypto.randomUUID();
    const visit = await appendDoc('site_visits', {
      _id: visitId,
      visit_id: visitId,
      lead_id: lead.lead_id,
      scheduled_at: new Date(body.scheduled_at).toISOString(),
      status: 'SCHEDULED',
      builder_contact_user_id: req.auth!.user_id,
      outcome: body.outcome || '',
    });

    if (lead.status === 'ACCEPTED' || lead.status === 'SUBMITTED') {
      await updateDoc('leads', (l) => l.lead_id === lead.lead_id, (l) => ({
        ...l,
        status: 'VISIT_SCHEDULED',
      }));
    }

    await appendDoc('lead_events', {
      _id: crypto.randomUUID(),
      event_id: crypto.randomUUID(),
      lead_id: lead.lead_id,
      actor_user_id: req.auth!.user_id,
      event_type: 'VISIT_SCHEDULED',
      from_status: lead.status,
      to_status: 'VISIT_SCHEDULED',
      note: `Site visit scheduled for ${new Date(body.scheduled_at).toLocaleString()}.`,
      created_at: new Date().toISOString(),
    });

    res.status(201).json({ visit });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to schedule site visit.' });
  }
});

apiRouter.post('/duplicates/:id/resolve', requireAuth, requirePerm('manage_leads', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const dup = db.duplicate_cases.find((d) => d.duplicate_case_id === req.params.id);
    if (!dup) {
      res.status(404).json({ error: 'Duplicate case not found.' });
      return;
    }

    const dupLead = db.leads.find((l) => l.lead_id === dup.lead_id);
    const userId = req.auth!.user_id;
    const roles = getUserRoles(userId);
    const isStaff =
      roles.some((r) => r === 'MASTER' || r === 'OPS') ||
      (roles.includes('ADMIN') && userHasPermission(userId, 'manage_leads'));
    const dupProject = dupLead ? db.projects.find((p) => p.project_id === dupLead.project_id) : null;
    const isOwningBuilder = Boolean(
      dupProject && getBuilderIdsForUser(userId).includes(dupProject.builder_id)
    );
    if (!isStaff && !isOwningBuilder) {
      res.status(403).json({ error: 'You can only resolve duplicate cases for your own projects.' });
      return;
    }

    const body = z
      .object({
        resolution: z.enum(['ACCEPTED_ORIGINAL', 'OVERRIDDEN_NEW', 'MERGED']),
        resolution_note: z.string().trim().min(3).max(300),
      })
      .parse(req.body);

    const nowIso = new Date().toISOString();
    const updated = await updateDoc(
      'duplicate_cases',
      (d) => d.duplicate_case_id === dup.duplicate_case_id,
      (d) => ({
        ...d,
        resolution: body.resolution,
        resolution_note: body.resolution_note,
        resolved_by: req.auth!.user_id,
        resolved_at: nowIso,
      })
    );

    const newLeadStatus = body.resolution === 'OVERRIDDEN_NEW' ? 'ACCEPTED' : 'REJECTED';
    await updateDoc('leads', (l) => l.lead_id === dup.lead_id, (l) => ({
      ...l,
      status: newLeadStatus,
    }));

    await appendDoc('lead_events', {
      _id: crypto.randomUUID(),
      event_id: crypto.randomUUID(),
      lead_id: dup.lead_id,
      actor_user_id: req.auth!.user_id,
      event_type: 'DUPLICATE_RESOLVED',
      from_status: 'DUPLICATE_REVIEW',
      to_status: newLeadStatus,
      note: `${body.resolution}: ${body.resolution_note}`,
      created_at: nowIso,
    });

    await writeAudit(req.auth!.user_id, 'duplicate_cases', dup.duplicate_case_id, 'DUPLICATE_RESOLVED', dup, updated);
    res.json({ duplicate_case: updated });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to resolve duplicate case.' });
  }
});

// ---------- BOOKINGS & LOCKED-MANDATE COMMISSION ENGINE ----------

apiRouter.get('/bookings', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const list = db.bookings
    .map((b) => {
      const lead = db.leads.find((l) => l.lead_id === b.lead_id);
      if (!lead || !canAccessLead(req.auth, lead)) return null;
      const project = db.projects.find((p) => p.project_id === b.project_id);
      const customer = db.customers.find((c) => c.customer_id === lead.customer_id);
      const partner = db.partner_profiles.find((p) => p.partner_id === lead.partner_id);
      const milestones = db.booking_milestones.filter((m) => m.booking_id === b.booking_id);
      const commission = db.commission_records.find((c) => c.booking_id === b.booking_id) || null;
      const mv = db.mandate_versions.find((v) => v.mandate_version_id === lead.mandate_version_id);
      const redact = shouldRedactLeadForBuilder(req.auth, lead);
      const paymentMetrics = resolveBookingPaymentMetrics(b, project);
      return {
        ...b,
        payment_status: b.payment_status === 'PAID' || b.status === 'SOLD' ? 'PAID' : 'PENDING',
        paid_at: b.paid_at || null,
        inventory_kind: b.inventory_kind || null,
        inventory_id: b.inventory_id || null,
        ...paymentMetrics,
        payment_history: (Array.isArray(b.payment_history) ? b.payment_history : []).map(
          (ph: Record<string, any>) =>
            redact && ph?.recorded_by_role === 'PARTNER'
              ? { ...ph, recorded_by_name: 'Partner' }
              : ph
        ),
        lead_ref: lead.lead_ref,
        customer_name: customer?.full_name || '',
        partner_name: redact ? 'DealKarta Protected Partner' : partner?.display_name || '',
        project_name: project?.project_name || '',
        locked_mandate_version_id: redact ? null : lead.mandate_version_id,
        locked_mandate_version_no: redact ? null : mv?.version_no || null,
        snapshot_rate_type: redact ? null : lead.snapshot_rate_type,
        snapshot_rate_value: redact ? null : lead.snapshot_rate_value,
        snapshot_partner_share_pct: redact ? null : lead.snapshot_partner_share_pct,
        snapshot_trigger_code: redact ? null : lead.snapshot_trigger_code,
        milestones,
        commission_record: redact ? null : commission,
        assigned_managers: project
          ? resolveAssignedManagersForProject(project.builder_id, project.project_id, db)
          : [],
      };
    })
    .filter(Boolean);

  const eligibleLeads = db.leads
    .filter((l) => canAccessLead(req.auth, l) && !['REJECTED', 'EXPIRED', 'DUPLICATE_REVIEW', 'BOOKED'].includes(l.status))
    .map((l) => {
      const redact = shouldRedactLeadForBuilder(req.auth, l);
      return {
        lead_id: l.lead_id,
        lead_ref: l.lead_ref,
        customer_name: db.customers.find((c) => c.customer_id === l.customer_id)?.full_name || '',
        project_name: db.projects.find((p) => p.project_id === l.project_id)?.project_name || '',
        snapshot_rate_value: redact ? null : l.snapshot_rate_value,
        snapshot_rate_type: redact ? null : l.snapshot_rate_type,
      };
    });

  res.json({ bookings: list, eligible_leads: eligibleLeads });
});

apiRouter.post('/bookings', requireAuth, requirePerm('manage_bookings', 'OPS', 'BUILDER'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        lead_id: z.string().min(1),
        unit_ref: z.string().trim().min(1).max(40),
        booking_ref: z.string().trim().min(3).max(60),
        sale_value: decimalString,
        area_sqyd: decimalString.default('0'),
        currency: z.string().trim().length(3).default('INR'),
      })
      .parse(req.body);

    const db = getDb();
    const lead = db.leads.find((l) => l.lead_id === body.lead_id);
    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const userId = req.auth!.user_id;
    const roles = getUserRoles(userId);
    const isStaff =
      roles.some((r) => r === 'MASTER' || r === 'OPS') ||
      (roles.includes('ADMIN') && userHasPermission(userId, 'manage_bookings'));
    const leadProject = db.projects.find((p) => p.project_id === lead.project_id);
    const isOwningBuilder = Boolean(
      leadProject && getBuilderIdsForUser(userId).includes(leadProject.builder_id)
    );
    if (!isStaff && !isOwningBuilder) {
      res.status(403).json({ error: 'You can only record bookings for leads on your own projects.' });
      return;
    }
    if (db.bookings.some((b) => b.booking_ref === body.booking_ref)) {
      res.status(409).json({ error: 'Booking reference already exists.' });
      return;
    }

    const bookingId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const booking = await appendDoc('bookings', {
      _id: bookingId,
      booking_id: bookingId,
      lead_id: lead.lead_id,
      project_id: lead.project_id,
      unit_ref: body.unit_ref,
      booking_ref: body.booking_ref,
      area_sqyd: formatDecimal(parseDecimal(body.area_sqyd)),
      booked_at: nowIso,
      sale_value: formatDecimal(parseDecimal(body.sale_value)),
      currency: body.currency.toUpperCase(),
      status: 'CONFIRMED',
    });

    await updateDoc('leads', (l) => l.lead_id === lead.lead_id, (l) => ({
      ...l,
      status: 'BOOKED',
    }));

    await appendDoc('lead_events', {
      _id: crypto.randomUUID(),
      event_id: crypto.randomUUID(),
      lead_id: lead.lead_id,
      actor_user_id: req.auth!.user_id,
      event_type: 'BOOKED',
      from_status: lead.status,
      to_status: 'BOOKED',
      note: `Unit ${body.unit_ref} booked (${body.booking_ref}) at ${body.currency} ${formatDecimal(parseDecimal(body.sale_value))}.`,
      created_at: nowIso,
    });

    await writeAudit(req.auth!.user_id, 'bookings', bookingId, 'BOOKING_CONFIRMED', null, booking);
    res.status(201).json({ booking });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to record booking.' });
  }
});

apiRouter.post('/bookings/:id/milestones', requireAuth, requirePerm('manage_bookings', 'OPS', 'BUILDER', 'FINANCE'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const booking = db.bookings.find((b) => b.booking_id === req.params.id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const userId = req.auth!.user_id;
    const roles = getUserRoles(userId);
    const isStaff =
      roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
      (roles.includes('ADMIN') && userHasPermission(userId, 'manage_bookings'));
    const bookingProject = db.projects.find((p) => p.project_id === booking.project_id);
    const isOwningBuilder = Boolean(
      bookingProject && getBuilderIdsForUser(userId).includes(bookingProject.builder_id)
    );
    if (!isStaff && !isOwningBuilder) {
      res.status(403).json({ error: 'You can only manage milestones for bookings on your own projects.' });
      return;
    }
    const body = z
      .object({
        milestone_type: z.enum(['BOOKING_TOKEN', 'ALLOTMENT_10PCT', 'AGREEMENT_20PCT', 'REGISTRATION']),
        amount: decimalString,
        due_at: z.string().min(10),
        received: z.boolean().default(false),
        evidence_key: z.string().trim().max(160).optional(),
      })
      .parse(req.body);

    const msId = crypto.randomUUID();
    const milestone = await appendDoc('booking_milestones', {
      _id: msId,
      milestone_id: msId,
      booking_id: booking.booking_id,
      milestone_type: body.milestone_type,
      amount: formatDecimal(parseDecimal(body.amount)),
      due_at: new Date(body.due_at).toISOString(),
      received_at: body.received ? new Date().toISOString() : null,
      evidence_key: body.evidence_key || '',
    });
    res.status(201).json({ milestone });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to add milestone.' });
  }
});

apiRouter.post('/bookings/:id/record-payment', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        mode: z.enum(['ADD', 'SET']).default('ADD'),
        amount: decimalString,
        note: z.string().trim().max(220).optional().default(''),
        transaction_id: z.string().trim().max(120).optional().default(''),
        proof_filename: z.string().trim().max(160).optional().default(''),
        proof_mime_type: z.string().trim().max(80).optional().default(''),
      })
      .parse(req.body);

    const db = getDb();
    const userId = req.auth!.user_id;
    const booking = db.bookings.find((b) => b.booking_id === req.params.id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const project = db.projects.find((p) => p.project_id === booking.project_id);
    const leadRecord = db.leads.find((l) => l.lead_id === booking.lead_id);
    const roles = getUserRoles(userId);
    const isStaff =
      roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
      userHasPermission(userId, 'manage_bookings') ||
      userHasPermission(userId, 'manage_finance');
    const isOwningBuilder = Boolean(project && getBuilderIdsForUser(userId).includes(project.builder_id));
    const partnerId = getPartnerIdForUser(userId);
    const isOwningPartner = Boolean(
      partnerId && (leadRecord?.partner_id === partnerId || booking.booked_by_partner_id === partnerId)
    );

    if (!isStaff && !isOwningBuilder && !isOwningPartner) {
      res.status(403).json({ error: 'Only staff, the project builder, or the owning partner can update client payments.' });
      return;
    }

    if (booking.status === 'CANCELLED') {
      res.status(409).json({ error: 'Cannot record payment on a cancelled booking.' });
      return;
    }

    let safeProofFilename: string | null = null;
    let safeProofUrl: string | null = null;
    let safeProofMime: string | null = null;
    if (body.proof_filename) {
      if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|pdf)$/i.test(body.proof_filename)) {
        res.status(400).json({ error: 'Invalid payment proof file reference.' });
        return;
      }
      const proofExists = await uploadedFileExists('payments', body.proof_filename);
      if (!proofExists) {
        res.status(400).json({ error: 'Uploaded payment proof file was not found. Please upload again.' });
        return;
      }
      safeProofFilename = body.proof_filename;
      safeProofUrl = `/api/payment-proofs/${body.proof_filename}`;
      const ext = path.extname(body.proof_filename).toLowerCase();
      safeProofMime = EXT_TO_MIME[ext] || body.proof_mime_type || 'application/octet-stream';
    }

    const saleVal = Number(booking.sale_value || 0);
    const inputAmt = Number(parseDecimal(body.amount)) / 10_000;
    const prevPaid = Number(booking.client_paid_amount || 0);
    if (!Number.isFinite(inputAmt) || inputAmt < 0) {
      res.status(400).json({ error: 'Payment amount must be zero or positive.' });
      return;
    }
    if (body.mode === 'ADD' && inputAmt <= 0) {
      res.status(400).json({ error: 'Payment amount to add must be greater than zero.' });
      return;
    }

    const rawNextPaid = body.mode === 'SET' ? inputAmt : prevPaid + inputAmt;
    if (saleVal > 0 && rawNextPaid > saleVal) {
      res.status(400).json({
        error: `Total paid amount cannot exceed the booking sale value (INR ${booking.sale_value}).`,
      });
      return;
    }

    const nextPaidStr = formatDecimal(parseDecimal(rawNextPaid.toFixed(2)));
    const nextPaidPct =
      saleVal > 0 ? Math.min(100, Math.round((rawNextPaid / saleVal) * 10000) / 100) : 0;
    const releasePct = Math.max(
      1,
      Math.min(100, Math.round(Number(booking.commission_release_pct ?? project?.commission_release_pct ?? 25)))
    );

    const nowIso = new Date().toISOString();
    const reachedThreshold = nextPaidPct >= releasePct;
    const newlyEligible = reachedThreshold && !booking.commission_release_eligible;
    const fullyPaid = saleVal > 0 && nextPaidPct >= 100;
    const actorUser = db.users.find((u) => u.user_id === userId);
    const actorRole = isStaff ? 'STAFF' : isOwningBuilder ? 'BUILDER' : 'PARTNER';

    const historyEntry = {
      payment_id: crypto.randomUUID(),
      amount: formatDecimal(parseDecimal(inputAmt.toFixed(2))),
      mode: body.mode,
      total_after: nextPaidStr,
      paid_pct_after: nextPaidPct,
      note: body.note || (body.mode === 'ADD' ? 'Client payment received' : 'Total paid updated'),
      transaction_id: body.transaction_id || null,
      proof_url: safeProofUrl,
      proof_filename: safeProofFilename,
      proof_mime_type: safeProofMime,
      recorded_at: nowIso,
      recorded_by_name: actorUser?.full_name || 'Authorized User',
      recorded_by_role: actorRole,
    };
    const prevHistory = Array.isArray(booking.payment_history) ? booking.payment_history : [];

    const updatedBooking = await updateDoc(
      'bookings',
      (b) => b.booking_id === booking.booking_id,
      (b) => ({
        ...b,
        client_paid_amount: nextPaidStr,
        commission_release_pct: releasePct,
        commission_release_eligible: reachedThreshold ? true : Boolean(b.commission_release_eligible),
        commission_release_reached_at: newlyEligible ? nowIso : b.commission_release_reached_at || null,
        commission_release_popup_seen_at: newlyEligible ? null : b.commission_release_popup_seen_at || null,
        payment_status: fullyPaid ? 'PAID' : b.payment_status || 'PENDING',
        status: fullyPaid ? 'SOLD' : b.status,
        paid_at: fullyPaid ? b.paid_at || nowIso : b.paid_at || null,
        payment_history: [historyEntry, ...prevHistory],
      })
    );

    // Sync plot or unit status to SOLD when 100% paid
    if (fullyPaid) {
      if (booking.inventory_kind === 'PLOT' && booking.inventory_id) {
        await updateDoc(
          'plot_units',
          (pl) => pl.plot_id === booking.inventory_id,
          (pl) => ({ ...pl, status: 'SOLD', updated_at: nowIso })
        );
      } else if (booking.inventory_kind === 'UNIT' && booking.inventory_id) {
        await updateDoc(
          'tower_units',
          (tu) => tu.unit_id === booking.inventory_id,
          (tu) => ({ ...tu, status: 'SOLD', updated_at: nowIso })
        );
      } else {
        await updateDoc(
          'plot_units',
          (pl) => pl.booking_id === booking.booking_id,
          (pl) => ({ ...pl, status: 'SOLD', updated_at: nowIso })
        );
        await updateDoc(
          'tower_units',
          (tu) => tu.booking_id === booking.booking_id,
          (tu) => ({ ...tu, status: 'SOLD', updated_at: nowIso })
        );
      }
    }

    const lead = db.leads.find((l) => l.lead_id === booking.lead_id);
    const partner = lead
      ? db.partner_profiles.find((p) => p.partner_id === lead.partner_id)
      : booking.booked_by_partner_id
      ? db.partner_profiles.find((p) => p.partner_id === booking.booked_by_partner_id)
      : null;

    if (newlyEligible && partner?.user_id) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: partner.user_id,
        channel: 'PUSH',
        template_code: 'COMMISSION_RELEASE_READY',
        summary: `Commission release milestone reached (${nextPaidPct}% paid, threshold ${releasePct}%) for ${booking.unit_ref} at ${project?.project_name || 'Project'}!`,
        status: 'SENT',
        sent_at: nowIso,
      });
    } else if (fullyPaid && partner?.user_id) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: partner.user_id,
        channel: 'PUSH',
        template_code: 'PAYMENT_COMPLETED_SOLD',
        summary: `Complete payment (100%) confirmed for ${booking.unit_ref}. Status changed to Sold.`,
        status: 'SENT',
        sent_at: nowIso,
      });
    }

    await writeAudit(
      userId,
      'bookings',
      booking.booking_id,
      'CLIENT_PAYMENT_UPDATED',
      { client_paid_amount: String(booking.client_paid_amount || '0.00'), status: booking.status },
      { client_paid_amount: nextPaidStr, client_paid_pct: nextPaidPct, commission_release_eligible: reachedThreshold, status: updatedBooking?.status }
    );

    res.json({
      booking: updatedBooking,
      payment: resolveBookingPaymentMetrics(updatedBooking || booking, project),
      newly_eligible: newlyEligible,
      marked_sold: fullyPaid,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update client payment.' });
  }
});

apiRouter.post('/bookings/:id/complete-payment', requireAuth, requirePerm('manage_bookings', 'OPS', 'FINANCE'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const booking = db.bookings.find((b) => b.booking_id === req.params.id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    if (booking.payment_status === 'PAID' || booking.status === 'SOLD') {
      res.status(409).json({ error: 'Payment is already marked complete (Sold) for this booking.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updatedBooking = await updateDoc(
      'bookings',
      (b) => b.booking_id === booking.booking_id,
      (b) => ({
        ...b,
        payment_status: 'PAID',
        status: 'SOLD',
        paid_at: nowIso,
        client_paid_amount: String(b.sale_value || '0.00'),
        commission_release_eligible: true,
        commission_release_reached_at: b.commission_release_reached_at || nowIso,
        commission_release_popup_seen_at: b.commission_release_eligible ? b.commission_release_popup_seen_at : null,
      })
    );

    if (booking.inventory_kind === 'PLOT' && booking.inventory_id) {
      await updateDoc(
        'plot_units',
        (pl) => pl.plot_id === booking.inventory_id,
        (pl) => ({ ...pl, status: 'SOLD', updated_at: nowIso })
      );
    } else if (booking.inventory_kind === 'UNIT' && booking.inventory_id) {
      await updateDoc(
        'tower_units',
        (tu) => tu.unit_id === booking.inventory_id,
        (tu) => ({ ...tu, status: 'SOLD', updated_at: nowIso })
      );
    } else {
      // Fallback: sync any plot/unit linked by booking_id
      await updateDoc(
        'plot_units',
        (pl) => pl.booking_id === booking.booking_id,
        (pl) => ({ ...pl, status: 'SOLD', updated_at: nowIso })
      );
      await updateDoc(
        'tower_units',
        (tu) => tu.booking_id === booking.booking_id,
        (tu) => ({ ...tu, status: 'SOLD', updated_at: nowIso })
      );
    }

    const lead = db.leads.find((l) => l.lead_id === booking.lead_id);
    const partner = lead
      ? db.partner_profiles.find((p) => p.partner_id === lead.partner_id)
      : booking.booked_by_partner_id
      ? db.partner_profiles.find((p) => p.partner_id === booking.booked_by_partner_id)
      : null;

    await appendDoc('lead_events', {
      _id: crypto.randomUUID(),
      event_id: crypto.randomUUID(),
      lead_id: booking.lead_id,
      actor_user_id: req.auth!.user_id,
      event_type: 'PAYMENT_COMPLETED',
      from_status: booking.status,
      to_status: 'SOLD',
      note: `Complete payment received for ${booking.unit_ref} (${booking.booking_ref}). Inventory status changed to SOLD.`,
      created_at: nowIso,
    });

    if (partner?.user_id) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: partner.user_id,
        channel: 'PUSH',
        template_code: 'PAYMENT_COMPLETED_SOLD',
        summary: `Complete payment confirmed for ${booking.unit_ref} (${booking.booking_ref}). Status changed from Booked to Sold.`,
        status: 'SENT',
        sent_at: nowIso,
      });
    }

    await writeAudit(
      req.auth!.user_id,
      'bookings',
      booking.booking_id,
      'PAYMENT_COMPLETED_MARKED_SOLD',
      { status: booking.status, payment_status: booking.payment_status || 'PENDING' },
      { status: 'SOLD', payment_status: 'PAID', paid_at: nowIso }
    );

    const income = updatedBooking ? computePartnerBookingIncome(updatedBooking, lead, getDb()) : null;
    res.json({ booking: updatedBooking, income });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to mark payment complete.' });
  }
});

apiRouter.post('/bookings/:id/calculate-commission', requireAuth, requirePerm('manage_finance', 'FINANCE', 'OPS'), async (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const booking = db.bookings.find((b) => b.booking_id === req.params.id);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    if (db.commission_records.some((c) => c.booking_id === booking.booking_id)) {
      res.status(409).json({ error: 'Commission entitlement already calculated for this booking.' });
      return;
    }

    const lead = db.leads.find((l) => l.lead_id === booking.lead_id);
    if (!lead) {
      res.status(404).json({ error: 'Associated lead missing.' });
      return;
    }

    // Critical BRD rule: ALWAYS use the lead's locked mandate_version_id snapshot, NEVER the latest mandate!
    const lockedMv = db.mandate_versions.find((v) => v.mandate_version_id === lead.mandate_version_id);
    const rateType = (lockedMv?.rate_type || lead.snapshot_rate_type) as 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT';
    const rateValue = String(lockedMv?.rate_value || lead.snapshot_rate_value);
    const basis = (lockedMv?.calculation_basis || lead.snapshot_basis) as 'BOOKING_VALUE' | 'AMOUNT_COLLECTED' | 'REGISTERED_VALUE' | 'AREA' | 'UNIT';
    // Apply active tier share_pct when Master has enabled the freelancer tier program
    const tierProgram = getTierProgram();
    let appliedTierCode: string | null = null;
    let partnerSharePct = String(lockedMv?.partner_share_pct || lead.snapshot_partner_share_pct);
    let platformFeePct = String(lockedMv?.platform_fee_pct || lead.snapshot_platform_fee_pct);
    if (tierProgram.enabled && lead.partner_id) {
      const bookingsCount = getPartnerConfirmedBookings(lead.partner_id);
      const { current } = resolvePartnerTier(bookingsCount, tierProgram);
      if (current) {
        appliedTierCode = current.code;
        partnerSharePct = String(current.share_pct);
        platformFeePct = formatDecimal(parseDecimal('100.00') - parseDecimal(partnerSharePct));
      }
    }
    const partnerForTds = lead.partner_id
      ? db.partner_profiles.find((p) => p.partner_id === lead.partner_id)
      : null;
    const tdsPct = resolvePartnerTdsInfo(partnerForTds).tds_pct;

    const snapshot = calculateCommissionSnapshot({
      rate_type: rateType,
      rate_value: rateValue,
      calculation_basis: basis,
      partner_share_pct: partnerSharePct,
      platform_fee_pct: platformFeePct,
      eligible_base: String(booking.sale_value),
      area_sqyd: String(booking.area_sqyd || '1'),
      units: '1',
      tds_pct: tdsPct,
    });

    const commissionId = crypto.randomUUID();
    const record = await appendDoc('commission_records', {
      _id: commissionId,
      commission_id: commissionId,
      booking_id: booking.booking_id,
      mandate_version_id: lead.mandate_version_id,
      eligible_base: snapshot.eligible_base,
      gross_commission: snapshot.gross_commission,
      partner_amount: snapshot.partner_amount,
      platform_amount: snapshot.platform_amount,
      currency: booking.currency || 'INR',
      rounding_rule: snapshot.rounding_rule,
      applied_tier_code: appliedTierCode,
      applied_partner_share_pct: partnerSharePct,
      status: 'CALCULATED',
      created_at: new Date().toISOString(),
    });

    await writeAudit(req.auth!.user_id, 'commission_records', commissionId, 'COMMISSION_CALCULATED', null, {
      mandate_version_id: lead.mandate_version_id,
      applied_tier_code: appliedTierCode,
      applied_partner_share_pct: partnerSharePct,
      gross_commission: snapshot.gross_commission,
      partner_amount: snapshot.partner_amount,
    });

    res.status(201).json({ commission_record: record, snapshot });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Commission calculation failed.' });
  }
});

// ---------- FINANCE, RECEIPTS, PAYABLES, PAYOUTS & ADJUSTMENTS ----------

apiRouter.get('/finance/summary', requireAuth, requirePerm('manage_finance', 'FINANCE', 'BUILDER', 'PARTNER'), (req: AuthedRequest, res) => {
  const db = getDb();
  const userId = req.auth!.user_id;
  const roles = getUserRoles(userId);
  const isStaff =
    roles.some((r) => r === 'MASTER' || r === 'OPS' || r === 'FINANCE') ||
    (roles.includes('ADMIN') && userHasPermission(userId, 'manage_finance'));
  const builderIds = getBuilderIdsForUser(userId);
  const partnerId = getPartnerIdForUser(userId);

  if (!isStaff && builderIds.length === 0 && !partnerId) {
    res.status(403).json({ error: 'No scoped finance ledger available for this account.' });
    return;
  }

  const isBuilderScope = !isStaff && builderIds.length > 0 && !partnerId;
  const isPartnerScope = !isStaff && Boolean(partnerId);

  const rawCommissions = db.commission_records.filter((c) => {
    if (isStaff) return true;
    const booking = db.bookings.find((b) => b.booking_id === c.booking_id);
    const lead = booking ? db.leads.find((l) => l.lead_id === booking.lead_id) : null;
    const project = booking ? db.projects.find((p) => p.project_id === booking.project_id) : null;
    if (isBuilderScope) return Boolean(project && builderIds.includes(project.builder_id));
    if (isPartnerScope) return Boolean(lead && lead.partner_id === partnerId);
    return false;
  });

  const allowedCommissionIds = new Set(rawCommissions.map((c) => c.commission_id));

  const commissions = rawCommissions.map((c) => {
    const booking = db.bookings.find((b) => b.booking_id === c.booking_id);
    const lead = booking ? db.leads.find((l) => l.lead_id === booking.lead_id) : null;
    const project = booking ? db.projects.find((p) => p.project_id === booking.project_id) : null;
    const mv = db.mandate_versions.find((v) => v.mandate_version_id === c.mandate_version_id);
    const partner = lead ? db.partner_profiles.find((p) => p.partner_id === lead.partner_id) : null;
    const receivedSum = isPartnerScope
      ? '0.00'
      : sumDec(
          db.builder_receipts
            .filter((r) => r.commission_id === c.commission_id)
            .map((r) => r.amount_received)
        );
    return {
      ...c,
      booking_ref: booking?.booking_ref || '',
      unit_ref: booking?.unit_ref || '',
      project_name: project?.project_name || '',
      builder_id: project?.builder_id || '',
      partner_id: isBuilderScope ? '' : partner?.partner_id || '',
      partner_name: isBuilderScope ? 'DealKarta Protected Partner' : partner?.display_name || '',
      mandate_version_no: mv?.version_no || null,
      total_received: receivedSum,
    };
  });

  const rawStatements = isStaff
    ? db.builder_commission_statements
    : isBuilderScope
    ? db.builder_commission_statements.filter((s) => builderIds.includes(s.builder_id))
    : [];

  const statements = rawStatements.map((s) => ({
    ...s,
    builder_name: db.builders.find((b) => b.builder_id === s.builder_id)?.brand_name || '',
  }));

  const rawReceipts = isStaff
    ? db.builder_receipts
    : isBuilderScope
    ? db.builder_receipts.filter((r) => builderIds.includes(r.builder_id))
    : [];

  const receipts = rawReceipts.map((r) => ({
    ...r,
    builder_name: db.builders.find((b) => b.builder_id === r.builder_id)?.brand_name || '',
  }));

  const rawPayables = isStaff
    ? db.partner_payables
    : isPartnerScope
    ? db.partner_payables.filter((p) => p.partner_id === partnerId)
    : [];

  const allowedPayableIds = new Set(rawPayables.map((p) => p.payable_id));

  const payouts = isStaff
    ? db.payout_transactions
    : isPartnerScope
    ? db.payout_transactions.filter((t) => allowedPayableIds.has(t.payable_id))
    : [];

  const payables = rawPayables.map((p) => {
    const paidSum = sumDec(
      payouts
        .filter((t) => t.payable_id === p.payable_id && t.status === 'SETTLED')
        .map((t) => t.amount)
    );
    return {
      ...p,
      partner_name: db.partner_profiles.find((pt) => pt.partner_id === p.partner_id)?.display_name || '',
      total_paid: paidSum,
    };
  });

  const rawAdjustments = isStaff
    ? db.commission_adjustments
    : isPartnerScope
    ? db.commission_adjustments.filter((a) => allowedCommissionIds.has(a.commission_id))
    : [];

  const adjustments = rawAdjustments.map((a) => ({
    ...a,
    approved_by_name: db.users.find((u) => u.user_id === a.approved_by)?.full_name || 'Approver',
  }));

  res.json({
    totals: {
      gross_entitlement: isPartnerScope
        ? sumDec(rawCommissions.map((c) => c.partner_amount))
        : sumDec(rawCommissions.map((c) => c.gross_commission)),
      builder_received: sumDec(rawReceipts.map((r) => r.amount_received)),
      partner_payable_net: sumDec(rawPayables.map((p) => p.net_amount)),
      payouts_settled: sumDec(
        payouts.filter((t) => t.status === 'SETTLED').map((t) => t.amount)
      ),
    },
    commission_records: commissions,
    builder_commission_statements: statements,
    builder_receipts: receipts,
    partner_payables: payables,
    payout_batches: isStaff ? db.payout_batches : [],
    payout_transactions: payouts,
    commission_adjustments: adjustments,
  });
});

apiRouter.post('/finance/statements', requireAuth, requirePerm('manage_finance', 'BUILDER', 'FINANCE'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        commission_id: z.string().min(1),
        statement_ref: z.string().trim().min(3).max(80),
        confirmed_amount: decimalString,
      })
      .parse(req.body);

    const db = getDb();
    const com = db.commission_records.find((c) => c.commission_id === body.commission_id);
    if (!com) {
      res.status(404).json({ error: 'Commission record not found.' });
      return;
    }
    if (db.builder_commission_statements.some((s) => s.statement_ref === body.statement_ref)) {
      res.status(409).json({ error: 'Statement reference already exists.' });
      return;
    }
    const booking = db.bookings.find((b) => b.booking_id === com.booking_id);
    const project = booking ? db.projects.find((p) => p.project_id === booking.project_id) : null;
    const userId = req.auth!.user_id;
    const roles = getUserRoles(userId);
    const isStaff =
      roles.some((r) => r === 'MASTER' || r === 'FINANCE') ||
      (roles.includes('ADMIN') && userHasPermission(userId, 'manage_finance'));
    const isOwningBuilder = Boolean(
      project && getBuilderIdsForUser(userId).includes(project.builder_id)
    );
    if (!isStaff && !isOwningBuilder) {
      res.status(403).json({
        error: 'You can only submit commission statements for your own projects.',
      });
      return;
    }
    const confirmedFmt = formatDecimal(parseDecimal(body.confirmed_amount));
    const matches = compareDec(confirmedFmt, com.gross_commission) === 0;

    const stmtId = crypto.randomUUID();
    const statement = await appendDoc('builder_commission_statements', {
      _id: stmtId,
      statement_id: stmtId,
      builder_id: project?.builder_id || '',
      commission_id: com.commission_id,
      statement_ref: body.statement_ref,
      confirmed_amount: confirmedFmt,
      submitted_at: new Date().toISOString(),
      status: matches ? 'MATCHED' : 'DISPUTED',
    });

    if (matches && com.status === 'CALCULATED') {
      await updateDoc('commission_records', (c) => c.commission_id === com.commission_id, (c) => ({
        ...c,
        status: 'CONFIRMED',
      }));
    }

    res.status(201).json({ statement });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to submit statement.' });
  }
});

apiRouter.post('/finance/receipts', requireAuth, requirePerm('manage_finance', 'FINANCE'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        commission_id: z.string().min(1),
        amount_received: decimalString,
        bank_reference: z.string().trim().min(4).max(80),
        evidence_key: z.string().trim().max(160).optional(),
      })
      .parse(req.body);

    const db = getDb();
    const com = db.commission_records.find((c) => c.commission_id === body.commission_id);
    if (!com) {
      res.status(404).json({ error: 'Commission record not found.' });
      return;
    }
    if (db.builder_receipts.some((r) => r.bank_reference === body.bank_reference)) {
      res.status(409).json({ error: 'Duplicate bank reference. Receipt already recorded.' });
      return;
    }
    const booking = db.bookings.find((b) => b.booking_id === com.booking_id);
    const project = booking ? db.projects.find((p) => p.project_id === booking.project_id) : null;

    const rcpId = crypto.randomUUID();
    const receipt = await appendDoc('builder_receipts', {
      _id: rcpId,
      receipt_id: rcpId,
      builder_id: project?.builder_id || '',
      commission_id: com.commission_id,
      amount_received: formatDecimal(parseDecimal(body.amount_received)),
      received_at: new Date().toISOString(),
      bank_reference: body.bank_reference,
      evidence_key: body.evidence_key || '',
      verification_status: 'VERIFIED',
    });

    const totalReceived = sumDec(
      db.builder_receipts.filter((r) => r.commission_id === com.commission_id).map((r) => r.amount_received)
    );
    const nextStatus =
      compareDec(totalReceived, com.gross_commission) >= 0 ? 'RECEIPT_VERIFIED' : 'RECEIPT_PARTIAL';
    await updateDoc('commission_records', (c) => c.commission_id === com.commission_id, (c) => ({
      ...c,
      status: nextStatus,
    }));

    await writeAudit(req.auth!.user_id, 'builder_receipts', rcpId, 'RECEIPT_VERIFIED', null, receipt);
    res.status(201).json({ receipt });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to record receipt.' });
  }
});

apiRouter.post('/finance/payables', requireAuth, requirePerm('manage_finance', 'FINANCE'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        commission_id: z.string().min(1),
      })
      .parse(req.body);

    const db = getDb();
    const com = db.commission_records.find((c) => c.commission_id === body.commission_id);
    if (!com) {
      res.status(404).json({ error: 'Commission record not found.' });
      return;
    }
    if (db.partner_payables.some((p) => p.commission_id === com.commission_id)) {
      res.status(409).json({ error: 'Payable already created for this commission.' });
      return;
    }
    const booking = db.bookings.find((b) => b.booking_id === com.booking_id);
    const lead = booking ? db.leads.find((l) => l.lead_id === booking.lead_id) : null;
    if (!lead) {
      res.status(404).json({ error: 'Associated lead missing.' });
      return;
    }

    const partner = lead.partner_id
      ? db.partner_profiles.find((p) => p.partner_id === lead.partner_id)
      : null;
    const tdsInfo = resolvePartnerTdsInfo(partner);
    const amountDue = String(com.partner_amount);
    const taxWithheld = pctOf(amountDue, tdsInfo.tds_pct);
    const netAmount = subDec(amountDue, taxWithheld);

    const payableId = crypto.randomUUID();
    const payable = await appendDoc('partner_payables', {
      _id: payableId,
      payable_id: payableId,
      commission_id: com.commission_id,
      partner_id: lead.partner_id,
      amount_due: amountDue,
      tax_withheld: taxWithheld,
      tds_pct: tdsInfo.tds_pct,
      net_amount: netAmount,
      status: 'APPROVED',
      created_at: new Date().toISOString(),
    });

    await writeAudit(req.auth!.user_id, 'partner_payables', payableId, 'PAYABLE_APPROVED', null, {
      ...payable,
      tds_reason: tdsInfo.reason,
    });
    res.status(201).json({ payable, tds_pct: tdsInfo.tds_pct, tds_info: tdsInfo });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to create partner payable.' });
  }
});

apiRouter.post('/finance/payout-transactions', requireAuth, requirePerm('manage_finance', 'FINANCE'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        payable_id: z.string().min(1),
        amount: decimalString,
        payment_reference: z.string().trim().min(4).max(80),
        batch_ref: z.string().trim().max(60).optional(),
      })
      .parse(req.body);

    const db = getDb();
    const payable = db.partner_payables.find((p) => p.payable_id === body.payable_id);
    if (!payable) {
      res.status(404).json({ error: 'Partner payable not found.' });
      return;
    }
    if (db.payout_transactions.some((t) => t.payment_reference === body.payment_reference)) {
      res.status(409).json({ error: 'Duplicate payment reference. Payout already recorded.' });
      return;
    }

    const alreadyPaid = sumDec(
      db.payout_transactions
        .filter((t) => t.payable_id === payable.payable_id && t.status === 'SETTLED')
        .map((t) => t.amount)
    );
    const nextTotal = addDec(alreadyPaid, body.amount);
    if (compareDec(nextTotal, payable.net_amount) > 0) {
      res.status(400).json({
        error: `Payout exceeds remaining net payable (${payable.net_amount} total, ${alreadyPaid} already settled).`,
      });
      return;
    }

    const batchId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    await appendDoc('payout_batches', {
      _id: batchId,
      batch_id: batchId,
      batch_ref: body.batch_ref || generateRef('BAT'),
      created_by: req.auth!.user_id,
      status: 'EXECUTED',
      created_at: nowIso,
      approved_at: nowIso,
    });

    const payoutId = crypto.randomUUID();
    const txn = await appendDoc('payout_transactions', {
      _id: payoutId,
      payout_id: payoutId,
      batch_id: batchId,
      payable_id: payable.payable_id,
      amount: formatDecimal(parseDecimal(body.amount)),
      payment_reference: body.payment_reference,
      paid_at: nowIso,
      status: 'SETTLED',
    });

    const nextPayableStatus =
      compareDec(nextTotal, payable.net_amount) >= 0 ? 'PAID' : 'PARTIALLY_PAID';
    await updateDoc('partner_payables', (p) => p.payable_id === payable.payable_id, (p) => ({
      ...p,
      status: nextPayableStatus,
    }));

    await writeAudit(req.auth!.user_id, 'payout_transactions', payoutId, 'PAYOUT_SETTLED', { paid_before: alreadyPaid }, { payout_amount: txn.amount, payable_status: nextPayableStatus });
    res.status(201).json({ transaction: txn, payable_status: nextPayableStatus });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to execute payout transaction.' });
  }
});

apiRouter.post('/finance/adjustments', requireAuth, requirePerm('manage_finance', 'FINANCE'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        commission_id: z.string().min(1),
        type: z.enum(['CANCELLATION', 'REFUND', 'DEDUCTION', 'CORRECTION', 'REVERSAL']),
        amount: decimalString,
        reason: z.string().trim().min(5).max(300),
      })
      .parse(req.body);

    const db = getDb();
    const com = db.commission_records.find((c) => c.commission_id === body.commission_id);
    if (!com) {
      res.status(404).json({ error: 'Commission record not found.' });
      return;
    }

    const adjId = crypto.randomUUID();
    const adj = await appendDoc('commission_adjustments', {
      _id: adjId,
      adjustment_id: adjId,
      commission_id: com.commission_id,
      type: body.type,
      amount: formatDecimal(parseDecimal(body.amount)),
      reason: body.reason,
      approved_by: req.auth!.user_id,
      created_at: new Date().toISOString(),
    });

    await updateDoc('commission_records', (c) => c.commission_id === com.commission_id, (c) => ({
      ...c,
      status: 'ADJUSTED',
    }));

    await writeAudit(req.auth!.user_id, 'commission_adjustments', adjId, 'ADJUSTMENT_APPENDED', null, adj);
    res.status(201).json({ adjustment: adj });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to record adjustment.' });
  }
});

// ---------- ADMIN, VERIFICATION, SUPPORT & AUDIT ----------

apiRouter.get('/admin/overview', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.auth!.user_id;
  const roles = getUserRoles(userId);
  const isMaster = roles.includes('MASTER');
  const isOpsOrFinance = roles.some((r) => r === 'OPS' || r === 'FINANCE');
  const canViewAudit = isMaster || isOpsOrFinance || userHasPermission(userId, 'view_audit');
  const canViewAdmin =
    isMaster ||
    isOpsOrFinance ||
    userHasPermission(userId, 'manage_projects') ||
    userHasPermission(userId, 'manage_verifications') ||
    userHasPermission(userId, 'manage_tickets') ||
    userHasPermission(userId, 'manage_policies') ||
    canViewAudit;

  if (!canViewAdmin) {
    res.status(403).json({
      error: 'Admin console requires Master access or delegated verification, ticket, or audit permissions.',
    });
    return;
  }

  const db = getDb();
  const pendingProjects = db.projects
    .filter((p) => p.status === 'PENDING_APPROVAL' || p.status === 'REJECTED')
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((p) => {
      const builder = db.builders.find((b) => b.builder_id === p.builder_id);
      const mediaRows: Record<string, any>[] = db.project_media
        .filter((m) => m.project_id === p.project_id)
        .map((m) => ({
          ...m,
          url: m.storage_key || m.asset_url || '',
        }));
      return {
        project_id: p.project_id,
        project_name: p.project_name,
        builder_id: p.builder_id,
        builder_name: builder?.brand_name || 'Developer',
        builder_verification: builder?.verification_status || 'PENDING',
        city: p.city,
        address: p.address || '',
        summary: p.summary || '',
        cover_image_url: p.cover_image_url || '',
        category: p.category,
        rera_ref: p.rera_ref,
        status: p.status,
        approval_note: p.approval_note || '',
        approval_checklist: p.approval_checklist || null,
        photos: mediaRows.filter((m) => m.media_type === 'PHOTO'),
        brochures: mediaRows.filter((m) => m.media_type === 'BROCHURE'),
        created_at: p.created_at,
      };
    });

  const canVerify =
    isMaster || isOpsOrFinance || userHasPermission(userId, 'manage_verifications');
  const canManageProjects =
    isMaster || isOpsOrFinance || userHasPermission(userId, 'manage_projects') || canVerify;
  const canManageTickets =
    isMaster || isOpsOrFinance || userHasPermission(userId, 'manage_tickets');

  res.json({
    partners: canVerify
      ? db.partner_profiles
          .map((p): Record<string, any> => {
            const linkedUser = db.users.find((u) => u.user_id === p.user_id);
            const docs = Array.isArray(p.kyc_documents) ? p.kyc_documents : [];
            return {
              ...p,
              email: linkedUser?.email || null,
              mobile: linkedUser?.mobile || null,
              kyc_submitted_at: p.kyc_submitted_at || null,
              kyc_doc_count: docs.length,
              kyc_documents: docs,
              created_at: p.created_at || null,
            };
          })
          .sort((a, b) => {
            const rank = (p: Record<string, any>) => {
              if (p.kyc_status === 'PENDING' && p.kyc_submitted_at) return 0;
              if (p.kyc_status === 'PENDING') return 1;
              if (p.kyc_status === 'REJECTED') return 2;
              return 3;
            };
            const diff = rank(a) - rank(b);
            if (diff !== 0) return diff;
            return (
              new Date(b.kyc_submitted_at || b.created_at || 0).getTime() -
              new Date(a.kyc_submitted_at || a.created_at || 0).getTime()
            );
          })
      : [],
    agencies: canVerify ? db.agencies : [],
    builders: canVerify || canManageProjects ? db.builders : [],
    pending_projects: canManageProjects ? pendingProjects : [],
    pending_project_changes: canManageProjects
      ? (db.project_change_requests || [])
          .filter((r) => r.status === 'PENDING' || r.status === 'REJECTED')
          .sort((a, b) => {
            if (a.status !== b.status) return a.status === 'PENDING' ? -1 : 1;
            return new Date(b.submitted_at || 0).getTime() - new Date(a.submitted_at || 0).getTime();
          })
          .map((r) => {
            const proj = db.projects.find((p) => p.project_id === r.project_id);
            const builder = db.builders.find((b) => b.builder_id === r.builder_id);
            const submitter = db.users.find((u) => u.user_id === r.submitted_by);
            const reviewer = r.reviewed_by ? db.users.find((u) => u.user_id === r.reviewed_by) : null;
            return {
              change_request_id: r.change_request_id,
              project_id: r.project_id,
              project_name: proj?.project_name || String(r.previous?.project_name || 'Project'),
              builder_id: r.builder_id,
              builder_name: builder?.brand_name || 'Developer',
              city: proj?.city || String(r.previous?.city || ''),
              category: proj?.category || String(r.previous?.category || ''),
              rera_ref: proj?.rera_ref || String(r.previous?.rera_ref || ''),
              submitted_by: r.submitted_by,
              submitted_by_name: submitter?.full_name || 'Builder',
              status: r.status,
              previous: r.previous || {},
              changes: r.changes || {},
              review_note: r.review_note || '',
              reviewed_by_name: reviewer?.full_name || null,
              reviewed_at: r.reviewed_at || null,
              submitted_at: r.submitted_at,
              updated_at: r.updated_at,
            };
          })
      : [],
    support_tickets: canManageTickets
      ? db.support_tickets.map((t) => ({
          ...t,
          raised_by_name: db.users.find((u) => u.user_id === t.raised_by)?.full_name || 'User',
        }))
      : [],
    notifications: isMaster || isOpsOrFinance
      ? [...db.notifications].sort(
          (a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime()
        )
      : [...db.notifications]
          .filter((n) => n.user_id === userId)
          .sort((a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime()),
    audit_logs: canViewAudit
      ? [...db.audit_logs]
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .map((a) => ({
            ...a,
            actor_name: db.users.find((u) => u.user_id === a.actor_user_id)?.full_name || 'Platform Master',
          }))
      : [],
  });
});

apiRouter.post('/admin/project-change-requests/:id/approve', requireAuth, async (req: AuthedRequest, res) => {
  if (!canApproveProjectChanges(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to approve project changes.' });
    return;
  }
  try {
    const body = z
      .object({
        note: z.string().trim().max(400).optional(),
      })
      .parse(req.body || {});

    const db = getDb();
    const changeReq = (db.project_change_requests || []).find(
      (r) => r.change_request_id === req.params.id
    );
    if (!changeReq) {
      res.status(404).json({ error: 'Project change request not found.' });
      return;
    }
    if (changeReq.status !== 'PENDING') {
      res.status(409).json({ error: `This change request has already been ${changeReq.status.toLowerCase()}.` });
      return;
    }

    const project = db.projects.find((p) => p.project_id === changeReq.project_id);
    if (!project) {
      res.status(404).json({ error: 'Linked project no longer exists.' });
      return;
    }

    const changes = changeReq.changes && typeof changeReq.changes === 'object' ? changeReq.changes : {};
    const { updatedProject } = await applyProjectChangesToLive(project, changes, req.auth!.user_id, db);
    const nowIso = new Date().toISOString();

    const updatedReq = await updateDoc(
      'project_change_requests',
      (r) => r.change_request_id === changeReq.change_request_id,
      (r) => ({
        ...r,
        status: 'APPROVED',
        review_note: body.note || '',
        reviewed_by: req.auth!.user_id,
        reviewed_at: nowIso,
        updated_at: nowIso,
      })
    );

    await writeAudit(
      req.auth!.user_id,
      'project_change_requests',
      changeReq.change_request_id,
      'PROJECT_CHANGE_APPROVED',
      changeReq.previous || {},
      changes
    );

    if (changeReq.submitted_by) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: changeReq.submitted_by,
        channel: 'PUSH',
        template_code: 'PROJECT_CHANGE_APPROVED',
        summary: `Your requested updates for "${updatedProject?.project_name || project.project_name}" have been approved and published live.${body.note ? ` Note: ${body.note}` : ''}`,
        status: 'SENT',
        sent_at: nowIso,
      });
    }

    res.json({
      change_request: updatedReq,
      project: updatedProject ? hydrateProjectCard(updatedProject, true) : null,
    });
  } catch (err) {
    if (handleZodError(err, res)) return;
    if (err instanceof Error && err.message.includes('MRP per sq yd')) {
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to approve project changes.' });
  }
});

apiRouter.post('/admin/project-change-requests/:id/reject', requireAuth, async (req: AuthedRequest, res) => {
  if (!canApproveProjectChanges(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to reject project changes.' });
    return;
  }
  try {
    const body = z
      .object({
        note: z.string().trim().max(400).optional(),
      })
      .parse(req.body || {});

    const db = getDb();
    const changeReq = (db.project_change_requests || []).find(
      (r) => r.change_request_id === req.params.id
    );
    if (!changeReq) {
      res.status(404).json({ error: 'Project change request not found.' });
      return;
    }
    if (changeReq.status !== 'PENDING') {
      res.status(409).json({ error: `This change request has already been ${changeReq.status.toLowerCase()}.` });
      return;
    }

    const project = db.projects.find((p) => p.project_id === changeReq.project_id);
    const nowIso = new Date().toISOString();

    const updatedReq = await updateDoc(
      'project_change_requests',
      (r) => r.change_request_id === changeReq.change_request_id,
      (r) => ({
        ...r,
        status: 'REJECTED',
        review_note: body.note || '',
        reviewed_by: req.auth!.user_id,
        reviewed_at: nowIso,
        updated_at: nowIso,
      })
    );

    await writeAudit(
      req.auth!.user_id,
      'project_change_requests',
      changeReq.change_request_id,
      'PROJECT_CHANGE_REJECTED',
      changeReq.previous || {},
      { status: 'REJECTED', note: body.note || '' }
    );

    if (changeReq.submitted_by) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: changeReq.submitted_by,
        channel: 'PUSH',
        template_code: 'PROJECT_CHANGE_REJECTED',
        summary: `Your requested updates for "${project?.project_name || 'project'}" were rejected. Live details remain unchanged.${body.note ? ` Reason: ${body.note}` : ''}`,
        status: 'SENT',
        sent_at: nowIso,
      });
    }

    res.json({ change_request: updatedReq });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to reject project changes.' });
  }
});

apiRouter.get('/admin/partners/:partnerId', requireAuth, (req: AuthedRequest, res) => {
  if (!canViewPartnerKyc(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to inspect partner KYC profiles.' });
    return;
  }
  const db = getDb();
  const partner = db.partner_profiles.find((p) => p.partner_id === req.params.partnerId);
  if (!partner) {
    res.status(404).json({ error: 'Partner not found.' });
    return;
  }
  const linkedUser = db.users.find((u) => u.user_id === partner.user_id);
  const partnerLeads = db.leads.filter((l) => l.partner_id === partner.partner_id);
  const partnerLeadIds = new Set(partnerLeads.map((l) => l.lead_id));
  const bookingsCount = db.bookings.filter((b) => partnerLeadIds.has(b.lead_id)).length;
  const kycDocs = Array.isArray(partner.kyc_documents) ? partner.kyc_documents : [];

  res.json({
    partner: {
      partner_id: partner.partner_id,
      user_id: partner.user_id,
      display_name: partner.display_name,
      full_name: linkedUser?.full_name || partner.display_name,
      email: linkedUser?.email || null,
      mobile: linkedUser?.mobile || null,
      partner_type: partner.partner_type,
      kyc_status: partner.kyc_status,
      pan_ref: partner.pan_ref || null,
      gst_ref: partner.gst_ref || null,
      rera_ref: partner.rera_ref || null,
      referral_code: getPartnerReferralCode(partner),
      created_at: partner.created_at,
      leads_count: partnerLeads.length,
      bookings_count: bookingsCount,
      kyc_documents: kycDocs,
    },
  });
});

function canAccessAdminBuilders(userId: string): boolean {
  const roles = getUserRoles(userId);
  return (
    roles.includes('MASTER') ||
    roles.some((r) => r === 'OPS' || r === 'FINANCE') ||
    userHasPermission(userId, 'manage_projects') ||
    userHasPermission(userId, 'manage_verifications') ||
    userHasPermission(userId, 'manage_leads') ||
    userHasPermission(userId, 'manage_bookings') ||
    userHasPermission(userId, 'manage_tickets') ||
    userHasPermission(userId, 'view_audit')
  );
}

function computeInventoryStats(statuses: string[]) {
  let available = 0;
  let requested = 0;
  let booked = 0;
  let sold = 0;
  for (const st of statuses) {
    if (st === 'AVAILABLE') available += 1;
    else if (st === 'REQUESTED') requested += 1;
    else if (st === 'BOOKED') booked += 1;
    else if (st === 'SOLD') sold += 1;
  }
  return {
    total: statuses.length,
    available,
    requested,
    booked,
    sold,
  };
}

function buildBuilderSummary(builder: Record<string, any>) {
  const db = getDb();
  const builderProjects = db.projects.filter((p) => p.builder_id === builder.builder_id);
  const projectIds = new Set(builderProjects.map((p) => p.project_id));
  const plotStatuses = (db.plot_units || [])
    .filter((pl) => projectIds.has(pl.project_id))
    .map((pl) => String(pl.status));
  const unitStatuses = (db.tower_units || [])
    .filter((tu) => projectIds.has(tu.project_id))
    .map((tu) => String(tu.status));

  return {
    builder_id: builder.builder_id,
    legal_name: builder.legal_name,
    brand_name: builder.brand_name,
    city: builder.city,
    registration_ref: builder.registration_ref,
    authorised_contact: builder.authorised_contact,
    contact_email: builder.contact_email,
    verification_status: builder.verification_status,
    created_at: builder.created_at,
    project_count: builderProjects.length,
    active_project_count: builderProjects.filter((p) => isProjectPubliclyLive(p, db)).length,
    pending_project_count: builderProjects.filter((p) => p.status === 'PENDING_APPROVAL').length,
    stats: computeInventoryStats([...plotStatuses, ...unitStatuses]),
  };
}

apiRouter.get('/admin/builders', requireAuth, (req: AuthedRequest, res) => {
  if (!canAccessAdminBuilders(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to view builders.' });
    return;
  }
  const db = getDb();
  const builders = db.builders
    .map((b) => buildBuilderSummary(b))
    .sort((a, b) => a.brand_name.localeCompare(b.brand_name));
  res.json({ builders });
});

apiRouter.get('/admin/builders/:builderId', requireAuth, (req: AuthedRequest, res) => {
  if (!canAccessAdminBuilders(req.auth!.user_id)) {
    res.status(403).json({ error: 'Admin or Master access required to view builder details.' });
    return;
  }
  const db = getDb();
  const builder = db.builders.find((b) => b.builder_id === req.params.builderId);
  if (!builder) {
    res.status(404).json({ error: 'Builder not found.' });
    return;
  }

  const builderProjects = db.projects.filter((p) => p.builder_id === builder.builder_id);
  const items: Array<Record<string, any>> = [];
  const projectsOut = builderProjects.map((p) => {
    const buildType = resolveProjectBuildType(p);
    if (p.category === 'PLOTS') {
      const plots = (db.plot_units || [])
        .filter((pl) => pl.project_id === p.project_id)
        .sort((a, b) =>
          String(a.plot_no).localeCompare(String(b.plot_no), undefined, { numeric: true, sensitivity: 'base' })
        );
      for (const pl of plots) {
        items.push({
          inventory_kind: 'PLOT',
          item_id: pl.plot_id,
          project_id: p.project_id,
          project_name: p.project_name,
          category: p.category,
          build_type: buildType,
          phase: null,
          tower: null,
          label: `Plot ${pl.plot_no}`,
          size_text: `${Number(pl.size_sqyd)} sq yd`,
          price: p.price_per_sqyd ? String(p.price_per_sqyd) : null,
          price_suffix: '/ sq yd',
          status: pl.status,
          updated_at: pl.updated_at || pl.created_at,
        });
      }
      const resolvedMrp = p.mrp_per_sqyd ?? p.price_per_sqyd ?? null;
      return {
        project_id: p.project_id,
        project_name: p.project_name,
        category: p.category,
        build_type: buildType,
        city: p.city,
        rera_ref: p.rera_ref,
        status: p.status,
        price_per_sqyd: resolvedMrp ? String(resolvedMrp) : null,
        mrp_per_sqyd: resolvedMrp ? String(resolvedMrp) : null,
        freelancer_rate_per_sqyd: p.freelancer_rate_per_sqyd ? String(p.freelancer_rate_per_sqyd) : null,
        stats: computeInventoryStats(plots.map((pl) => String(pl.status))),
      };
    }

    const units = (db.tower_units || [])
      .filter((tu) => tu.project_id === p.project_id)
      .sort((a, b) => {
        const phaseCmp = String(a.phase).localeCompare(String(b.phase), undefined, { numeric: true, sensitivity: 'base' });
        if (phaseCmp !== 0) return phaseCmp;
        const towerCmp = String(a.tower).localeCompare(String(b.tower), undefined, { numeric: true, sensitivity: 'base' });
        if (towerCmp !== 0) return towerCmp;
        return String(a.unit_no).localeCompare(String(b.unit_no), undefined, { numeric: true, sensitivity: 'base' });
      });
    for (const tu of units) {
      items.push({
        inventory_kind: 'UNIT',
        item_id: tu.unit_id,
        project_id: p.project_id,
        project_name: p.project_name,
        category: p.category,
        build_type: buildType,
        phase: tu.phase,
        tower: tu.tower,
        label: tu.unit_no,
        size_text: tu.area_sqft || '—',
        price: tu.selling_price ? String(tu.selling_price) : null,
        price_suffix: '',
        status: tu.status,
        updated_at: tu.updated_at || tu.created_at,
      });
    }
    return {
      project_id: p.project_id,
      project_name: p.project_name,
      category: p.category,
      build_type: buildType,
      city: p.city,
      rera_ref: p.rera_ref,
      status: p.status,
      price_per_sqyd: null,
      stats: computeInventoryStats(units.map((tu) => String(tu.status))),
    };
  });

  const projectNameMap = new Map(builderProjects.map((p) => [p.project_id, p.project_name]));
  const managers = (db.builder_managers || [])
    .filter((m) => m.builder_id === builder.builder_id)
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
    .map((m) => {
      const pids: string[] = Array.isArray(m.project_ids) ? m.project_ids : [];
      return {
        manager_id: m.manager_id,
        builder_id: m.builder_id,
        project_ids: pids,
        project_names: pids.map((pid) => projectNameMap.get(pid)).filter(Boolean),
        full_name: m.full_name,
        designation: m.designation || 'Sales & Closing Manager',
        mobile: m.mobile,
        email: m.email,
        is_active: m.is_active !== false,
        created_at: m.created_at,
      };
    });

  res.json({
    builder: buildBuilderSummary(builder),
    projects: projectsOut,
    items,
    managers,
  });
});

apiRouter.post('/admin/verify', requireAuth, requirePerm('manage_verifications', 'OPS'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        entity_type: z.enum(['PARTNER', 'BUILDER', 'AGENCY']),
        entity_id: z.string().min(1),
        status: z.enum(['VERIFIED', 'REJECTED']),
        checklist: approvalChecklistSchema.optional(),
      })
      .parse(req.body);

    const userId = req.auth!.user_id;
    const nowIso = new Date().toISOString();

    if (body.entity_type === 'BUILDER' && body.status === 'VERIFIED') {
      const cl = body.checklist;
      if (!cl || !cl.agreement_signed || !cl.brochure_uploaded || !cl.payment_done) {
        res.status(400).json({
          error:
            'Please check Agreement signed, Brochure uploaded, and Payment done before verifying this builder.',
        });
        return;
      }
    }

    const checklistPayload =
      body.entity_type === 'BUILDER' && body.checklist
        ? {
            agreement_signed: Boolean(body.checklist.agreement_signed),
            brochure_uploaded: Boolean(body.checklist.brochure_uploaded),
            payment_done: Boolean(body.checklist.payment_done),
            checked_by: userId,
            checked_at: nowIso,
          }
        : undefined;

    let updated: Record<string, any> | null = null;
    if (body.entity_type === 'PARTNER') {
      updated = await updateDoc('partner_profiles', (p) => p.partner_id === body.entity_id, (p) => ({
        ...p,
        kyc_status: body.status,
      }));
    } else if (body.entity_type === 'BUILDER') {
      updated = await updateDoc('builders', (b) => b.builder_id === body.entity_id, (b) => ({
        ...b,
        verification_status: body.status,
        verification_checklist: checklistPayload ?? b.verification_checklist ?? null,
      }));
    } else {
      updated = await updateDoc('agencies', (a) => a.agency_id === body.entity_id, (a) => ({
        ...a,
        verification_status: body.status,
      }));
    }

    if (!updated) {
      res.status(404).json({ error: 'Entity not found.' });
      return;
    }

    await writeAudit(
      userId,
      body.entity_type.toLowerCase(),
      body.entity_id,
      `VERIFICATION_${body.status}`,
      null,
      { status: body.status, ...(checklistPayload ? { checklist: checklistPayload } : {}) }
    );
    await saveCollections('audit_logs');
    res.json({ updated });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Verification update failed.' });
  }
});

apiRouter.post('/support-tickets', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        category: z.enum(['DUPLICATE_DISPUTE', 'COMMISSION_QUERY', 'PAYOUT_DELAY', 'KYC_VERIFICATION', 'PROJECT_DATA']),
        subject: z.string().trim().min(5).max(200),
        lead_id: z.string().optional(),
        commission_id: z.string().optional(),
      })
      .parse(req.body);

    const tktId = crypto.randomUUID();
    const ticket = await appendDoc('support_tickets', {
      _id: tktId,
      ticket_id: tktId,
      raised_by: req.auth!.user_id,
      lead_id: body.lead_id || null,
      commission_id: body.commission_id || null,
      category: body.category,
      subject: body.subject,
      status: 'OPEN',
      assigned_to: null,
      created_at: new Date().toISOString(),
    });
    res.status(201).json({ ticket });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to create support ticket.' });
  }
});

apiRouter.post('/support-tickets/:id/status', requireAuth, requirePerm('manage_tickets', 'OPS'), async (req: AuthedRequest, res) => {
  try {
    const body = z.object({ status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED']) }).parse(req.body);
    const updated = await updateDoc('support_tickets', (t) => t.ticket_id === req.params.id, (t) => ({
      ...t,
      status: body.status,
      assigned_to: req.auth!.user_id,
    }));
    if (!updated) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }
    res.json({ ticket: updated });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Failed to update ticket status.' });
  }
});

// ---------- MONTHLY LEADERBOARD ----------

const CITY_REGION: Record<string, string> = {
  gurugram: 'NCR',
  gurgaon: 'NCR',
  noida: 'NCR',
  sohna: 'NCR',
  delhi: 'NCR',
  ahmedabad: 'Gujarat',
  'gift city': 'Gujarat',
  sanand: 'Gujarat',
  surat: 'Gujarat',
  pune: 'Maharashtra',
  mumbai: 'Maharashtra',
  bengaluru: 'Karnataka',
  bangalore: 'Karnataka',
};

apiRouter.get('/leaderboard', attachOptionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const isAuthed = Boolean(req.auth);
  const tierProgram = getTierProgram();
  const regionFilter =
    typeof req.query.region === 'string' ? req.query.region.trim().toLowerCase() : '';
  const monthLabel = new Date().toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  const allMapped = db.partner_profiles.map((partner) => {
    const partnerLeads = db.leads.filter((l) => l.partner_id === partner.partner_id);
    const partnerLeadIds = new Set(partnerLeads.map((l) => l.lead_id));
    const partnerBookings = db.bookings.filter(
      (b) => partnerLeadIds.has(b.lead_id) && b.status !== 'CANCELLED'
    );

    const agency = db.agencies.find((a) => a.owner_user_id === partner.user_id);
    const leadProject =
      partnerLeads.length > 0
        ? db.projects.find((p) => p.project_id === partnerLeads[0].project_id)
        : null;
    const city = agency?.city || leadProject?.city || 'India';
    const region = CITY_REGION[city.toLowerCase()] || city || 'India';
    const tierInfo = tierProgram.enabled
      ? resolvePartnerTier(partnerBookings.length, tierProgram)
      : { current: null, next: null, remaining: 0 };

    return {
      partner_id: partner.partner_id,
      first_name: partner.display_name.split('·')[0].trim(),
      city,
      region,
      kyc_status: partner.kyc_status,
      bookings: partnerBookings.length,
      leads: partnerLeads.length,
      tier_code: tierInfo.current?.code || null,
      tier_name: tierInfo.current?.name || null,
      tier_share_pct: isAuthed && tierInfo.current ? String(tierInfo.current.share_pct) : null,
    };
  });

  const availableRegions = Array.from(
    new Set(
      [
        ...allMapped.map((r) => r.region),
        ...db.projects.map((p) => CITY_REGION[String(p.city || '').toLowerCase()] || p.city),
      ].filter((r) => r && r !== 'India')
    )
  ).sort((a, b) => a.localeCompare(b));

  const rows = allMapped
    .filter((r) => (!regionFilter ? true : r.region.toLowerCase() === regionFilter))
    .sort((a, b) => b.bookings - a.bookings || b.leads - a.leads)
    .map((r, idx) => ({ ...r, rank: idx + 1 }));

  res.json({
    month: monthLabel,
    tier_program_enabled: tierProgram.enabled,
    rates_hidden: !isAuthed,
    available_regions: availableRegions,
    rows,
  });
});

// ---------- ERD & SCHEMA EXPLORER ----------

apiRouter.get('/erd', (_req, res) => {
  res.json({
    service_boundaries: SERVICE_BOUNDARIES,
    entities: ERD_ENTITIES,
    relationships: ERD_RELATIONSHIPS,
    mermaid: MERMAID_ERD,
    db_mode: getPersistenceMode(),
  });
});
