import crypto from 'node:crypto';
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
import {
  addDec,
  calculateCommissionSnapshot,
  compareDec,
  formatDecimal,
  parseDecimal,
  sumDec,
} from '../utils/money.js';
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
import type { NextFunction } from 'express';

export const apiRouter = Router();

const PUBLIC_CONTACT_EMAIL = 'info@dealkarta.com';
const MASTER_LOGIN_EMAIL = 'dealkartaofficial@gmail.com';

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

  return {
    ...project,
    build_type: resolvedBuildType,
    price_per_sqyd: includeRates ? (project.price_per_sqyd ?? null) : null,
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

apiRouter.post('/auth/register', async (req, res) => {
  try {
    const body = z
      .object({
        full_name: z.string().trim().min(2).max(100),
        email: z.string().trim().email().max(160),
        mobile: z.string().trim().min(10).max(18),
        password: z.string().min(8).max(128),
        partner_type: z.enum(['FREELANCER', 'CONSULTANT', 'DEALER']).default('CONSULTANT'),
        display_name: z.string().trim().min(2).max(120).optional(),
        rera_ref: z.string().trim().max(80).optional(),
        referral_code: z.string().trim().max(24).optional(),
      })
      .parse(req.body);

    const db = getDb();
    const email = normalizeEmail(body.email);
    const mobile = normalizeMobile(body.mobile);
    if (db.users.some((u) => u.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    if (db.users.some((u) => u.mobile === mobile)) {
      res.status(409).json({ error: 'An account with this mobile number already exists.' });
      return;
    }

    const referralInput = (body.referral_code || '').trim().toUpperCase();
    const referringPartner = referralInput
      ? db.partner_profiles.find((p) => getPartnerReferralCode(p) === referralInput)
      : null;

    const userId = crypto.randomUUID();
    const partnerId = crypto.randomUUID();
    const ownReferralCode = generateUniqueReferralCode();
    await appendDoc('users', {
      _id: userId,
      user_id: userId,
      email,
      mobile,
      full_name: body.full_name,
      password_hash: hashPassword(body.password),
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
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
      partner_type: body.partner_type,
      display_name: body.display_name || body.full_name,
      kyc_status: 'PENDING',
      pan_ref: null,
      gst_ref: null,
      rera_ref: body.rera_ref || null,
      referral_code: ownReferralCode,
      referred_by_partner_id: referringPartner?.partner_id || null,
      created_at: new Date().toISOString(),
    });

    if (referringPartner) {
      await appendDoc('notifications', {
        _id: crypto.randomUUID(),
        notification_id: crypto.randomUUID(),
        user_id: referringPartner.user_id,
        channel: 'EMAIL',
        template_code: 'REFERRAL_JOINED',
        summary: `${body.display_name || body.full_name} joined DealKarta using your referral code ${referralInput}.`,
        status: 'SENT',
        sent_at: new Date().toISOString(),
      });
    }

    await writeAudit(userId, 'partner_profiles', partnerId, 'PARTNER_REGISTERED', null, {
      email,
      partner_type: body.partner_type,
      referred_by_partner_id: referringPartner?.partner_id || null,
    });

    const roles = getUserRoles(userId);
    const token = signSessionToken(userId, email, roles);
    const userRecord = db.users.find((u) => u.user_id === userId)!;
    res.status(201).json({ token, user: sanitizeUser(userRecord) });
  } catch (err) {
    if (handleZodError(err, res)) return;
    res.status(500).json({ error: 'Registration failed.' });
  }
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

  const activeProjects = db.projects.filter((p) => p.status === 'ACTIVE');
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
      pending_verifications:
        db.partner_profiles.filter((p) => p.kyc_status === 'PENDING').length +
        db.builders.filter((b) => b.verification_status === 'PENDING').length +
        db.agencies.filter((a) => a.verification_status === 'PENDING').length +
        pendingProjectsCount,
    },
    financials: {
      currency: 'INR',
      gross_booked_value: grossBooked,
      gross_commission_entitlement: totalCommission,
      builder_receipts_verified: totalReceived,
      partner_payouts_settled: totalPaidOut,
    },
    funnel,
    featured_projects: activeProjects.map((p) => hydrateProjectCard(p, revealRates)),
    recent_audit: isAuthed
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

  const city = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().toUpperCase() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  const filtered = db.projects.filter((p) => {
    // Only approved ACTIVE projects are visible publicly; builders see their own pending submissions
    if (p.status !== 'ACTIVE') {
      const isOwnSubmission =
        Boolean(req.auth) &&
        (p.submitted_by === req.auth!.user_id || builderIds.includes(p.builder_id));
      if (!canSeeAll && !isOwnSubmission) return false;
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

  res.json({
    rates_hidden: !isAuthed,
    projects: filtered.map((p) => hydrateProjectCard(p, isAuthed)),
    builders: db.builders.map((b) => ({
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

  if (project.status !== 'ACTIVE') {
    const roles = req.auth ? getUserRoles(req.auth.user_id) : [];
    const canSeeAll =
      roles.includes('MASTER') ||
      roles.includes('OPS') ||
      (req.auth &&
        (userHasPermission(req.auth.user_id, 'manage_projects') ||
          userHasPermission(req.auth.user_id, 'manage_verifications')));
    const builderIds = req.auth ? getBuilderIdsForUser(req.auth.user_id) : [];
    const isOwnSubmission =
      Boolean(req.auth) &&
      (project.submitted_by === req.auth!.user_id || builderIds.includes(project.builder_id));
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

  res.json({
    rates_hidden: !isAuthed,
    project: hydrateProjectCard(project, isAuthed),
    builder,
    inventory_snapshots: snapshots,
    documents,
    media,
    mandates,
  });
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
        price_per_sqyd: decimalString.optional().or(z.literal('')),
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

    const initialStatus = autoApprove ? 'ACTIVE' : 'PENDING_APPROVAL';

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
        body.cover_image_url || '/src/assets/images/hero_skyline_towers_1798364279436.jpg',
      summary: body.summary || '',
      price_per_sqyd:
        body.price_per_sqyd && body.price_per_sqyd.trim()
          ? formatDecimal(parseDecimal(body.price_per_sqyd))
          : null,
      status: initialStatus,
      submitted_by: req.auth!.user_id,
      approved_by: autoApprove ? req.auth!.user_id : null,
      approved_at: autoApprove ? new Date().toISOString() : null,
      approval_note: '',
      created_at: new Date().toISOString(),
    });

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
      rate_type: body.rate_type,
      rate_value: formatDecimal(parseDecimal(body.rate_value)),
      calculation_basis: body.rate_type === 'FIXED' ? 'UNIT' : body.rate_type === 'PER_SQYD' ? 'AREA' : 'BOOKING_VALUE',
      partner_share_pct: formatDecimal(parseDecimal(body.partner_share_pct)),
      platform_fee_pct: platformPct,
      tds_pct: '5.00',
      trigger_code: 'BOOKING',
      protection_days: body.protection_days,
      effective_from: new Date().toISOString(),
      effective_to: null,
      status: 'ACTIVE',
      approved_by: req.auth!.user_id,
      note: 'Initial mandate version on project onboarding',
      created_at: new Date().toISOString(),
    });

    await writeAudit(
      req.auth!.user_id,
      'projects',
      projectId,
      autoApprove ? 'PROJECT_CREATED_LIVE' : 'PROJECT_SUBMITTED_FOR_APPROVAL',
      null,
      {
        project_name: body.project_name,
        rera_ref: body.rera_ref,
        status: initialStatus,
        mandate_version_id: versionId,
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
      })
      .parse(req.body);

    const db = getDb();
    const project = db.projects.find((p) => p.project_id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updated = await updateDoc(
      'projects',
      (p) => p.project_id === project.project_id,
      (p) => ({
        ...p,
        status: body.status,
        approved_by: userId,
        approved_at: nowIso,
        approval_note: body.note || '',
      })
    );

    await writeAudit(
      userId,
      'projects',
      project.project_id,
      body.status === 'ACTIVE' ? 'PROJECT_APPROVED_LIVE' : 'PROJECT_REJECTED',
      { status: project.status },
      { status: body.status, note: body.note || '' }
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
  const projectFilter = typeof req.query.project_id === 'string' ? req.query.project_id.trim() : '';

  const plottingProjects = db.projects.filter((p) => {
    if (p.category !== 'PLOTS') return false;
    if (projectFilter && p.project_id !== projectFilter) return false;
    if (p.status !== 'ACTIVE') {
      const isOwnSubmission =
        Boolean(req.auth) &&
        (p.submitted_by === req.auth!.user_id || builderIds.includes(p.builder_id));
      if (!canSeeAll && !isOwnSubmission) return false;
    }
    return true;
  });

  const allowedProjectIds = new Set(plottingProjects.map((p) => p.project_id));
  const plots = (db.plot_units || [])
    .filter((pl) => allowedProjectIds.has(pl.project_id))
    .sort((a, b) =>
      String(a.plot_no).localeCompare(String(b.plot_no), undefined, { numeric: true, sensitivity: 'base' })
    )
    .map((pl) => ({
      plot_id: pl.plot_id,
      project_id: pl.project_id,
      plot_no: pl.plot_no,
      size_sqyd: Number(pl.size_sqyd),
      status: pl.status,
      updated_at: pl.updated_at || pl.created_at,
    }));

  const projectsOut = plottingProjects.map((p) => ({
    project_id: p.project_id,
    project_name: p.project_name,
    builder_name: db.builders.find((b) => b.builder_id === p.builder_id)?.brand_name || 'Developer',
    city: p.city,
    status: p.status,
    price_per_sqyd: isAuthed ? (p.price_per_sqyd ?? null) : null,
    can_manage: req.auth ? canUserManageProjectPlots(req.auth.user_id, p) : false,
  }));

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

    const updated = await updateDoc(
      'plot_units',
      (pl) => pl.plot_id === existing.plot_id,
      (pl) => ({
        ...pl,
        status: body.status ?? pl.status,
        size_sqyd: body.size_sqyd !== undefined ? Number(body.size_sqyd) : pl.size_sqyd,
        updated_at: new Date().toISOString(),
      })
    );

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
  const projectFilter = typeof req.query.project_id === 'string' ? req.query.project_id.trim() : '';

  const nonPlotProjects = db.projects.filter((p) => {
    if (p.category === 'PLOTS') return false;
    if (projectFilter && p.project_id !== projectFilter) return false;
    if (p.status !== 'ACTIVE') {
      const isOwnSubmission =
        Boolean(req.auth) &&
        (p.submitted_by === req.auth!.user_id || builderIds.includes(p.builder_id));
      if (!canSeeAll && !isOwnSubmission) return false;
    }
    return true;
  });

  const allowedProjectIds = new Set(nonPlotProjects.map((p) => p.project_id));
  const units = (db.tower_units || [])
    .filter((tu) => allowedProjectIds.has(tu.project_id))
    .sort((a, b) => {
      const phaseCmp = String(a.phase).localeCompare(String(b.phase), undefined, { numeric: true, sensitivity: 'base' });
      if (phaseCmp !== 0) return phaseCmp;
      const towerCmp = String(a.tower).localeCompare(String(b.tower), undefined, { numeric: true, sensitivity: 'base' });
      if (towerCmp !== 0) return towerCmp;
      return String(a.unit_no).localeCompare(String(b.unit_no), undefined, { numeric: true, sensitivity: 'base' });
    })
    .map((tu) => ({
      unit_id: tu.unit_id,
      project_id: tu.project_id,
      phase: tu.phase,
      tower: tu.tower,
      unit_no: tu.unit_no,
      selling_price: isAuthed ? String(tu.selling_price) : null,
      area_sqft: tu.area_sqft || '',
      status: tu.status,
      updated_at: tu.updated_at || tu.created_at,
    }));

  const projectsOut = nonPlotProjects.map((p) => ({
    project_id: p.project_id,
    project_name: p.project_name,
    builder_name: db.builders.find((b) => b.builder_id === p.builder_id)?.brand_name || 'Developer',
    city: p.city,
    category: p.category,
    build_type: resolveProjectBuildType(p),
    status: p.status,
    can_manage: req.auth ? canUserManageProjectPlots(req.auth.user_id, p) : false,
  }));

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
        updated_at: new Date().toISOString(),
      })
    );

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

  res.json({
    leads: scoped.map((l) => hydrateLead(l, { builderView: shouldRedactLeadForBuilder(req.auth, l) })),
    duplicate_cases: duplicateCases,
    partners: db.partner_profiles.map((p) => ({ partner_id: p.partner_id, display_name: p.display_name, kyc_status: p.kyc_status })),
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
    if (project.status !== 'ACTIVE') {
      res.status(409).json({
        error: 'Leads can only be registered on approved live projects.',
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
      return {
        ...b,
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
    const tdsPct = String(lockedMv?.tds_pct || '5.00');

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
  const commissions = db.commission_records.map((c) => {
    const booking = db.bookings.find((b) => b.booking_id === c.booking_id);
    const lead = booking ? db.leads.find((l) => l.lead_id === booking.lead_id) : null;
    const project = booking ? db.projects.find((p) => p.project_id === booking.project_id) : null;
    const mv = db.mandate_versions.find((v) => v.mandate_version_id === c.mandate_version_id);
    const partner = lead ? db.partner_profiles.find((p) => p.partner_id === lead.partner_id) : null;
    const receivedSum = sumDec(
      db.builder_receipts.filter((r) => r.commission_id === c.commission_id).map((r) => r.amount_received)
    );
    return {
      ...c,
      booking_ref: booking?.booking_ref || '',
      unit_ref: booking?.unit_ref || '',
      project_name: project?.project_name || '',
      builder_id: project?.builder_id || '',
      partner_id: partner?.partner_id || '',
      partner_name: partner?.display_name || '',
      mandate_version_no: mv?.version_no || null,
      total_received: receivedSum,
    };
  });

  const statements = db.builder_commission_statements.map((s) => ({
    ...s,
    builder_name: db.builders.find((b) => b.builder_id === s.builder_id)?.brand_name || '',
  }));

  const receipts = db.builder_receipts.map((r) => ({
    ...r,
    builder_name: db.builders.find((b) => b.builder_id === r.builder_id)?.brand_name || '',
  }));

  const payables = db.partner_payables.map((p) => {
    const paidSum = sumDec(
      db.payout_transactions
        .filter((t) => t.payable_id === p.payable_id && t.status === 'SETTLED')
        .map((t) => t.amount)
    );
    return {
      ...p,
      partner_name: db.partner_profiles.find((pt) => pt.partner_id === p.partner_id)?.display_name || '',
      total_paid: paidSum,
    };
  });

  const adjustments = db.commission_adjustments.map((a) => ({
    ...a,
    approved_by_name: db.users.find((u) => u.user_id === a.approved_by)?.full_name || 'Approver',
  }));

  res.json({
    totals: {
      gross_entitlement: sumDec(db.commission_records.map((c) => c.gross_commission)),
      builder_received: sumDec(db.builder_receipts.map((r) => r.amount_received)),
      partner_payable_net: sumDec(db.partner_payables.map((p) => p.net_amount)),
      payouts_settled: sumDec(
        db.payout_transactions.filter((t) => t.status === 'SETTLED').map((t) => t.amount)
      ),
    },
    commission_records: commissions,
    builder_commission_statements: statements,
    builder_receipts: receipts,
    partner_payables: payables,
    payout_batches: db.payout_batches,
    payout_transactions: db.payout_transactions,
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
        tds_pct: decimalString.default('5.00'),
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

    const mv = db.mandate_versions.find((v) => v.mandate_version_id === com.mandate_version_id);
    const calc = calculateCommissionSnapshot({
      rate_type: 'FIXED',
      rate_value: String(com.gross_commission),
      calculation_basis: 'UNIT',
      partner_share_pct: String(mv?.partner_share_pct || '90.00'),
      platform_fee_pct: String(mv?.platform_fee_pct || '10.00'),
      eligible_base: String(com.eligible_base),
      tds_pct: body.tds_pct,
    });

    const payableId = crypto.randomUUID();
    const payable = await appendDoc('partner_payables', {
      _id: payableId,
      payable_id: payableId,
      commission_id: com.commission_id,
      partner_id: lead.partner_id,
      amount_due: String(com.partner_amount),
      tax_withheld: calc.tds_withheld,
      net_amount: calc.net_partner_payable,
      status: 'APPROVED',
      created_at: new Date().toISOString(),
    });

    await writeAudit(req.auth!.user_id, 'partner_payables', payableId, 'PAYABLE_APPROVED', null, payable);
    res.status(201).json({ payable });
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
    .map((p) => ({
      project_id: p.project_id,
      project_name: p.project_name,
      builder_name: db.builders.find((b) => b.builder_id === p.builder_id)?.brand_name || 'Developer',
      city: p.city,
      category: p.category,
      rera_ref: p.rera_ref,
      status: p.status,
      approval_note: p.approval_note || '',
      created_at: p.created_at,
    }));

  res.json({
    partners: db.partner_profiles,
    agencies: db.agencies,
    builders: db.builders,
    pending_projects: pendingProjects,
    support_tickets: db.support_tickets.map((t) => ({
      ...t,
      raised_by_name: db.users.find((u) => u.user_id === t.raised_by)?.full_name || 'User',
    })),
    notifications: [...db.notifications].sort(
      (a, b) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime()
    ),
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
    active_project_count: builderProjects.filter((p) => p.status === 'ACTIVE').length,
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
      return {
        project_id: p.project_id,
        project_name: p.project_name,
        category: p.category,
        build_type: buildType,
        city: p.city,
        rera_ref: p.rera_ref,
        status: p.status,
        price_per_sqyd: p.price_per_sqyd ? String(p.price_per_sqyd) : null,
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

  res.json({
    builder: buildBuilderSummary(builder),
    projects: projectsOut,
    items,
  });
});

apiRouter.post('/admin/verify', requireAuth, requirePerm('manage_verifications', 'OPS'), async (req: AuthedRequest, res) => {
  try {
    const body = z
      .object({
        entity_type: z.enum(['PARTNER', 'BUILDER', 'AGENCY']),
        entity_id: z.string().min(1),
        status: z.enum(['VERIFIED', 'REJECTED']),
      })
      .parse(req.body);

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

    await writeAudit(req.auth!.user_id, body.entity_type.toLowerCase(), body.entity_id, `VERIFICATION_${body.status}`, null, { status: body.status });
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

  const rows = db.partner_profiles
    .map((partner) => {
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
      const region = CITY_REGION[city.toLowerCase()] || 'India';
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
    })
    .filter((r) => (!regionFilter ? true : r.region.toLowerCase() === regionFilter))
    .sort((a, b) => b.bookings - a.bookings || b.leads - a.leads)
    .map((r, idx) => ({ ...r, rank: idx + 1 }));

  res.json({
    month: monthLabel,
    tier_program_enabled: tierProgram.enabled,
    rates_hidden: !isAuthed,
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
