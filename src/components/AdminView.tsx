import { useEffect, useState, type FormEvent } from 'react';
import { Award, Eye, EyeOff, FileText, Gift, KeyRound, Shield } from 'lucide-react';
import { apiFetch, formatDate, hasUserPerm, humanize, isMasterUser } from '../lib/api';
import {
  PERMISSION_LIST,
  type AdminAccount,
  type AuthUser,
  type PermissionKey,
  type PolicyEntry,
  type ReferralProgram,
  type TierConfig,
  type TierProgram,
  type TierRewardType,
} from '../types';
import { AdminBuildersView } from './AdminBuildersView';
import { PolicyDocumentBody } from './PolicyModal';

interface AdminViewProps {
  user: AuthUser;
  onDataChanged: () => void;
}

interface PendingProjectRow {
  project_id: string;
  project_name: string;
  builder_name: string;
  city: string;
  category: string;
  rera_ref: string;
  status: string;
  approval_note?: string;
  created_at: string;
}

interface AdminData {
  partners: Array<{ partner_id: string; display_name: string; partner_type: string; kyc_status: string; rera_ref: string | null }>;
  agencies: Array<{ agency_id: string; trade_name: string; city: string; verification_status: string; rera_ref: string | null }>;
  builders: Array<{ builder_id: string; brand_name: string; city: string; registration_ref: string; verification_status: string }>;
  pending_projects?: PendingProjectRow[];
  support_tickets: Array<{ ticket_id: string; raised_by_name: string; category: string; subject: string; status: string; created_at: string }>;
  notifications: Array<{ notification_id: string; channel: string; template_code: string; summary: string; status: string; sent_at: string }>;
  audit_logs: Array<{ audit_id: string; actor_name: string; entity_type: string; entity_id: string; action: string; before_json: unknown; after_json: unknown; created_at: string }>;
}

export function AdminView({ user, onDataChanged }: AdminViewProps) {
  const isMaster = isMasterUser(user);
  const canVerify = hasUserPerm(user, 'manage_verifications', 'OPS');
  const canApproveProjects =
    isMaster ||
    hasUserPerm(user, 'manage_projects', 'OPS') ||
    hasUserPerm(user, 'manage_verifications', 'OPS');
  const canManageTickets = hasUserPerm(user, 'manage_tickets', 'OPS');
  const canManagePolicies = hasUserPerm(user, 'manage_policies', 'OPS');
  const canViewAudit = hasUserPerm(user, 'view_audit', 'OPS', 'FINANCE');

  const [data, setData] = useState<AdminData | null>(null);
  const [subTab, setSubTab] = useState<'master' | 'builders' | 'policies' | 'queues' | 'tickets' | 'notifications' | 'audit'>(
    isMaster ? 'master' : canManagePolicies ? 'policies' : 'builders'
  );
  const [selectedBuilderId, setSelectedBuilderId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Support ticket form
  const [tCat, setTCat] = useState<'DUPLICATE_DISPUTE' | 'COMMISSION_QUERY' | 'PAYOUT_DELAY' | 'KYC_VERIFICATION' | 'PROJECT_DATA'>('COMMISSION_QUERY');
  const [tSubject, setTSubject] = useState('');

  // Master settings, tier program & delegated Admin manager state
  const [showLiveLedger, setShowLiveLedger] = useState<boolean>(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [tierEnabled, setTierEnabled] = useState<boolean>(true);
  const [tiers, setTiers] = useState<TierConfig[]>([]);
  const [savingTiers, setSavingTiers] = useState(false);
  const [approvalNotes, setApprovalNotes] = useState<Record<string, string>>({});
  const [referral, setReferral] = useState<ReferralProgram>({
    enabled: true,
    reward_type: 'CASH',
    reward_amount: '5000.00',
    reward_title: 'Referral Bonus per Active Partner',
    reward_details: '',
  });
  const [totalReferrals, setTotalReferrals] = useState(0);
  const [savingReferral, setSavingReferral] = useState(false);
  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPerms, setAdminPerms] = useState<PermissionKey[]>([
    'manage_verifications',
    'manage_tickets',
    'manage_policies',
  ]);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [updatingAdminId, setUpdatingAdminId] = useState<string | null>(null);

  // Dynamic website policies editor state
  const [policies, setPolicies] = useState<PolicyEntry[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>('privacy');
  const [policyTitle, setPolicyTitle] = useState<string>('');
  const [policyContent, setPolicyContent] = useState<string>('');
  const [policyMode, setPolicyMode] = useState<'edit' | 'preview'>('edit');
  const [savingPolicy, setSavingPolicy] = useState(false);

  async function loadAdmin() {
    setError('');
    try {
      const res = await apiFetch<AdminData>('/api/admin/overview');
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Admin console requires Master access or delegated Admin permissions.'
      );
    }
  }

  async function loadMasterControls() {
    if (!isMaster) return;
    try {
      const [settingsRes, adminsRes, tiersRes, refRes] = await Promise.all([
        apiFetch<{ settings: { show_live_ledger: boolean } }>('/api/master/settings'),
        apiFetch<{ admins: AdminAccount[] }>('/api/master/admins'),
        apiFetch<{ tier_program: TierProgram }>('/api/master/tiers'),
        apiFetch<{ referral_program: ReferralProgram; total_referrals: number }>('/api/master/referrals'),
      ]);
      setShowLiveLedger(Boolean(settingsRes.settings.show_live_ledger));
      setAdmins(adminsRes.admins);
      setTierEnabled(Boolean(tiersRes.tier_program.enabled));
      setTiers(tiersRes.tier_program.tiers);
      setReferral(refRes.referral_program);
      setTotalReferrals(refRes.total_referrals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Master controls.');
    }
  }

  async function loadPolicies(preferredSlug?: string) {
    try {
      const res = await apiFetch<{ policies: PolicyEntry[] }>('/api/policies');
      setPolicies(res.policies);
      const slugToUse = preferredSlug || selectedSlug;
      const found = res.policies.find((p) => p.slug === slugToUse) || res.policies[0];
      if (found) {
        setSelectedSlug(found.slug);
        setPolicyTitle(found.title);
        setPolicyContent(found.content);
      }
    } catch {
      // Non-fatal if policies endpoint is temporarily unavailable
    }
  }

  useEffect(() => {
    loadAdmin();
    loadMasterControls();
    loadPolicies();
  }, []);

  function handleSelectPolicy(slug: string) {
    const found = policies.find((p) => p.slug === slug);
    setSelectedSlug(slug);
    if (found) {
      setPolicyTitle(found.title);
      setPolicyContent(found.content);
    }
    setPolicyMode('edit');
    setError('');
    setNotice('');
  }

  async function handleSavePolicy(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingPolicy(true);
    try {
      const res = await apiFetch<{ policy: PolicyEntry; policies: PolicyEntry[] }>(
        `/api/policies/${selectedSlug}`,
        {
          method: 'PUT',
          body: JSON.stringify({ title: policyTitle, content: policyContent }),
        }
      );
      setPolicies(res.policies);
      setPolicyTitle(res.policy.title);
      setPolicyContent(res.policy.content);
      setNotice(`${res.policy.title} saved and published live across the website footer.`);
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save policy.');
    } finally {
      setSavingPolicy(false);
    }
  }

  async function handleResetPolicy() {
    setError('');
    setNotice('');
    setSavingPolicy(true);
    try {
      const res = await apiFetch<{ policy: PolicyEntry; policies: PolicyEntry[] }>(
        `/api/policies/${selectedSlug}/reset`,
        { method: 'POST' }
      );
      setPolicies(res.policies);
      setPolicyTitle(res.policy.title);
      setPolicyContent(res.policy.content);
      setNotice(`${res.policy.title} restored to default text.`);
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset policy.');
    } finally {
      setSavingPolicy(false);
    }
  }

  async function handleToggleLedger() {
    setError('');
    setNotice('');
    setSavingSettings(true);
    const nextValue = !showLiveLedger;
    try {
      await apiFetch('/api/master/settings', {
        method: 'POST',
        body: JSON.stringify({ show_live_ledger: nextValue }),
      });
      setShowLiveLedger(nextValue);
      setNotice(
        nextValue
          ? 'Live Platform Ledger is now visible on the Home page.'
          : 'Live Platform Ledger is now hidden from public visitors.'
      );
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Live Platform Ledger visibility.');
    } finally {
      setSavingSettings(false);
    }
  }

  function toggleNewAdminPerm(key: PermissionKey) {
    setAdminPerms((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]
    );
  }

  async function handleSaveAdminAccount(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingAdmin(true);
    try {
      const res = await apiFetch<{ admin: AdminAccount }>('/api/master/admins', {
        method: 'POST',
        body: JSON.stringify({
          full_name: adminName,
          email: adminEmail,
          password: adminPassword || undefined,
          permissions: adminPerms,
        }),
      });
      setNotice(
        `Delegated Admin account ${res.admin.email} saved with ${res.admin.permissions.length} permission(s).`
      );
      setAdminName('');
      setAdminEmail('');
      setAdminPassword('');
      await loadMasterControls();
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Admin account.');
    } finally {
      setSavingAdmin(false);
    }
  }

  async function handleToggleExistingPerm(admin: AdminAccount, key: PermissionKey) {
    setError('');
    setNotice('');
    setUpdatingAdminId(admin.user_id);
    const nextPerms = admin.permissions.includes(key)
      ? admin.permissions.filter((p) => p !== key)
      : [...admin.permissions, key];
    try {
      const res = await apiFetch<{ admin: AdminAccount }>(
        `/api/master/admins/${admin.user_id}/permissions`,
        {
          method: 'PATCH',
          body: JSON.stringify({ permissions: nextPerms }),
        }
      );
      setAdmins((prev) => prev.map((a) => (a.user_id === admin.user_id ? res.admin : a)));
      setNotice(`Updated permissions for ${res.admin.email}.`);
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Admin permissions.');
    } finally {
      setUpdatingAdminId(null);
    }
  }

  async function handleToggleAdminStatus(admin: AdminAccount) {
    setError('');
    setNotice('');
    setUpdatingAdminId(admin.user_id);
    const nextStatus = admin.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      const res = await apiFetch<{ admin: AdminAccount }>(
        `/api/master/admins/${admin.user_id}/permissions`,
        {
          method: 'PATCH',
          body: JSON.stringify({ permissions: admin.permissions, status: nextStatus }),
        }
      );
      setAdmins((prev) => prev.map((a) => (a.user_id === admin.user_id ? res.admin : a)));
      setNotice(`Admin account ${res.admin.email} marked ${humanize(res.admin.status)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Admin status.');
    } finally {
      setUpdatingAdminId(null);
    }
  }

  function updateTierField(index: number, patch: Partial<TierConfig>) {
    setTiers((prev) => prev.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  }

  async function persistTierProgram(nextEnabled: boolean, nextTiers: TierConfig[], msg: string) {
    setError('');
    setNotice('');
    setSavingTiers(true);
    try {
      const res = await apiFetch<{ tier_program: TierProgram }>('/api/master/tiers', {
        method: 'POST',
        body: JSON.stringify({
          enabled: nextEnabled,
          tiers: nextTiers.map((t) => ({
            code: t.code,
            name: t.name,
            min_bookings: Number(t.min_bookings),
            share_pct: String(t.share_pct ?? '85.00'),
            reward_type: t.reward_type,
            reward_title: t.reward_title,
            reward_details: t.reward_details,
            active: t.active !== false,
          })),
        }),
      });
      setTierEnabled(res.tier_program.enabled);
      setTiers(res.tier_program.tiers);
      setNotice(msg);
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save freelancer tier program.');
    } finally {
      setSavingTiers(false);
    }
  }

  async function handleToggleTierEnabled() {
    const nextEnabled = !tierEnabled;
    if (tiers.length === 0) {
      setTierEnabled(nextEnabled);
      return;
    }
    await persistTierProgram(
      nextEnabled,
      tiers,
      nextEnabled
        ? 'Freelancer tier program is now active.'
        : 'Freelancer tier program is now disabled.'
    );
  }

  function handleResetDefaultTiers() {
    setTiers([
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
    ]);
    setNotice('Loaded default Silver (0), Gold (3), and Platinum (8) settings. Click Save Tier Program to apply.');
  }

  async function handleSaveTierProgram(e: FormEvent) {
    e.preventDefault();
    await persistTierProgram(
      tierEnabled,
      tiers,
      tierEnabled
        ? 'Freelancer tier program saved and active.'
        : 'Freelancer tier program saved and disabled.'
    );
  }

  async function handleSaveReferralProgram(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingReferral(true);
    try {
      const res = await apiFetch<{ referral_program: ReferralProgram }>('/api/master/referrals', {
        method: 'POST',
        body: JSON.stringify(referral),
      });
      setReferral(res.referral_program);
      setNotice(
        res.referral_program.enabled
          ? 'Referral reward program saved and switched ON.'
          : 'Referral reward program saved and switched OFF.'
      );
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save referral reward program.');
    } finally {
      setSavingReferral(false);
    }
  }

  async function handleProjectApproval(projectId: string, status: 'ACTIVE' | 'REJECTED') {
    setError('');
    setNotice('');
    const note = (approvalNotes[projectId] || '').trim();
    try {
      await apiFetch(`/api/projects/${projectId}/approval`, {
        method: 'POST',
        body: JSON.stringify({ status, note: note || undefined }),
      });
      setApprovalNotes((prev) => {
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      setNotice(
        status === 'ACTIVE'
          ? 'Project approved and published live.'
          : 'Project rejected and builder notified.'
      );
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update project approval status.');
    }
  }

  async function handleVerify(entityType: 'PARTNER' | 'BUILDER' | 'AGENCY', entityId: string, status: 'VERIFIED' | 'REJECTED') {
    setError('');
    try {
      await apiFetch('/api/admin/verify', {
        method: 'POST',
        body: JSON.stringify({ entity_type: entityType, entity_id: entityId, status }),
      });
      setNotice(`${humanize(entityType)} marked ${humanize(status)}. Audit entry appended.`);
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    }
  }

  async function handleCreateTicket(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/support-tickets', {
        method: 'POST',
        body: JSON.stringify({ category: tCat, subject: tSubject }),
      });
      setTSubject('');
      setNotice('Support ticket opened.');
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ticket creation failed.');
    }
  }

  async function handleTicketStatus(ticketId: string, status: 'IN_REVIEW' | 'RESOLVED') {
    setError('');
    try {
      await apiFetch(`/api/support-tickets/${ticketId}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      await loadAdmin();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ticket update failed.');
    }
  }

  if (!data && !isMaster) {
    return (
      <div className="space-y-4">
        {error ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            {error}
          </div>
        ) : (
          <div className="h-48 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
        )}
      </div>
    );
  }

  const pendingApprovalCount = (data?.pending_projects || []).filter(
    (p) => p.status === 'PENDING_APPROVAL'
  ).length;
  const tabs: Array<['master' | 'builders' | 'policies' | 'queues' | 'tickets' | 'notifications' | 'audit', string]> = [];
  if (isMaster) tabs.push(['master', 'Master Controls']);
  if (data || isMaster) {
    tabs.push([
      'builders',
      data ? `Builders (${data.builders.length})` : 'Builders',
    ]);
  }
  if (canManagePolicies) tabs.push(['policies', 'Policies']);
  if (data) {
    tabs.push([
      'queues',
      pendingApprovalCount > 0
        ? `Approvals & Queues (${pendingApprovalCount})`
        : 'Verification Queues',
    ]);
    tabs.push(['tickets', `Support Tickets (${data.support_tickets.length})`]);
    tabs.push(['notifications', `Notifications (${data.notifications.length})`]);
    if (canViewAudit) {
      tabs.push(['audit', `Audit Logs (${data.audit_logs.length})`]);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {isMaster ? 'Master Controls, Verification & Audit' : 'Admin, Verification & Audit Console'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isMaster
              ? 'Full platform governance: toggle public Live Platform Ledger visibility, manage delegated Admin permissions, and inspect audit diffs.'
              : 'Delegated workspace scoped to the permissions assigned to your account by the Master administrator.'}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-800">
          <Shield className="h-3.5 w-3.5 text-[#EE2A24]" />
          {isMaster ? 'Master Account · All Rights' : `Admin · ${user.permissions?.length || 0} Assigned Rights`}
        </span>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setSubTab(k)}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'builders' && (
        <AdminBuildersView
          user={user}
          initialBuilderId={selectedBuilderId}
          onClearInitialBuilder={() => setSelectedBuilderId(null)}
          onDataChanged={() => {
            loadAdmin();
            onDataChanged();
          }}
        />
      )}

      {subTab === 'master' && isMaster && (
        <div className="space-y-6">
          {/* Home page Live Platform Ledger visibility toggle */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2">
                {showLiveLedger ? (
                  <Eye className="h-4 w-4 text-[#047857]" />
                ) : (
                  <EyeOff className="h-4 w-4 text-slate-500" />
                )}
                <h2 className="text-base font-semibold text-slate-900">
                  Live Platform Ledger Visibility
                </h2>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Choose whether the financial figures section (Gross Booked Value, Commission Entitlement, Builder Receipts, and Partner Payouts) appears on the public Home page. When hidden, financial totals are also omitted from the public API response.
              </p>
            </div>
            <button
              type="button"
              disabled={savingSettings}
              onClick={handleToggleLedger}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-5 py-2.5 text-xs font-bold transition-colors disabled:opacity-60 ${
                showLiveLedger
                  ? 'bg-[#047857] text-white hover:bg-[#065F46]'
                  : 'bg-[#0F172A] text-white hover:bg-slate-800'
              }`}
            >
              {showLiveLedger ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              <span>
                {savingSettings
                  ? 'Saving...'
                  : showLiveLedger
                  ? 'Visible on Home — Click to Hide'
                  : 'Hidden on Home — Click to Show'}
              </span>
            </button>
          </div>

          {/* Freelancer Tier Program controls (Silver / Gold / Platinum + rewards) */}
          <form onSubmit={handleSaveTierProgram} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <Award className="mt-0.5 h-4 w-4 shrink-0 text-[#C9971A]" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Freelancer Tier Program &amp; Rewards
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Configure booking thresholds, partner share %, and tour/cash rewards for Silver, Gold, and Platinum tiers — or disable the entire program.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingTiers}
                onClick={handleToggleTierEnabled}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
                  tierEnabled
                    ? 'bg-[#047857] text-white hover:bg-[#065F46]'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                }`}
              >
                {savingTiers
                  ? 'Updating...'
                  : tierEnabled
                  ? 'Program Active — Click to Disable'
                  : 'Program Disabled — Click to Activate'}
              </button>
            </div>

            <div className="space-y-3">
              {tiers.map((tier, idx) => (
                <div
                  key={tier.code}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#0F172A]">
                      {tier.code}
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={tier.active !== false}
                        onChange={(e) => updateTierField(idx, { active: e.target.checked })}
                        className="accent-[#047857]"
                      />
                      <span>Tier active</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">Display Name</label>
                      <input
                        required
                        value={tier.name}
                        onChange={(e) => updateTierField(idx, { name: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">Min Bookings</label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        required
                        value={tier.min_bookings}
                        onChange={(e) => updateTierField(idx, { min_bookings: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">Partner Share %</label>
                      <input
                        required
                        value={tier.share_pct ?? ''}
                        onChange={(e) => updateTierField(idx, { share_pct: e.target.value })}
                        placeholder="e.g. 90.00"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">Reward Type</label>
                      <select
                        value={tier.reward_type}
                        onChange={(e) =>
                          updateTierField(idx, { reward_type: e.target.value as TierRewardType })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                      >
                        <option value="PERK">Perk / Support</option>
                        <option value="CASH">Cash Reward</option>
                        <option value="TOUR">Tour Reward</option>
                        <option value="TOUR_AND_CASH">Tour + Cash</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">Reward Title</label>
                      <input
                        required
                        value={tier.reward_title}
                        onChange={(e) => updateTierField(idx, { reward_title: e.target.value })}
                        placeholder="e.g. Domestic Tour or Cash Reward"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">Reward Details</label>
                      <input
                        value={tier.reward_details}
                        onChange={(e) => updateTierField(idx, { reward_details: e.target.value })}
                        placeholder="Optional eligibility or payout note"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleResetDefaultTiers}
                className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Reset Default Tiers
              </button>
              <button
                type="submit"
                disabled={savingTiers}
                className="rounded-full bg-[#0F172A] px-6 py-2.5 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
              >
                {savingTiers ? 'Saving...' : 'Save Tier Program'}
              </button>
            </div>
          </form>

          {/* Referral Reward Program (switch ON/OFF and edit reward) */}
          <form onSubmit={handleSaveReferralProgram} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <Gift className="mt-0.5 h-4 w-4 shrink-0 text-[#EE2A24]" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Partner Referral Reward Program ({totalReferrals} referred)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Set the reward amount/perk and switch the referral program on or off for all partners.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReferral((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-xs font-bold transition-colors ${
                  referral.enabled
                    ? 'bg-[#047857] text-white hover:bg-[#065F46]'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                }`}
              >
                {referral.enabled ? 'Referral ON — Click to Disable' : 'Referral OFF — Click to Enable'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">Reward Type</label>
                <select
                  value={referral.reward_type}
                  onChange={(e) =>
                    setReferral((prev) => ({
                      ...prev,
                      reward_type: e.target.value as 'CASH' | 'TOUR' | 'PERK',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="CASH">Cash Bonus</option>
                  <option value="TOUR">Tour Reward</option>
                  <option value="PERK">Perk / Credit</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">Reward Amount (₹)</label>
                <input
                  required
                  value={referral.reward_amount}
                  onChange={(e) => setReferral((prev) => ({ ...prev, reward_amount: e.target.value }))}
                  placeholder="5000.00"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">Reward Title</label>
                <input
                  required
                  value={referral.reward_title}
                  onChange={(e) => setReferral((prev) => ({ ...prev, reward_title: e.target.value }))}
                  placeholder="Referral Bonus per Active Partner"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-medium text-slate-600">Reward Details</label>
                <input
                  value={referral.reward_details}
                  onChange={(e) => setReferral((prev) => ({ ...prev, reward_details: e.target.value }))}
                  placeholder="Eligibility terms shown to logged-in partners"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingReferral}
                className="rounded-full bg-[#EE2A24] px-6 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-60"
              >
                {savingReferral ? 'Saving...' : 'Save Referral Reward'}
              </button>
            </div>
          </form>

          {/* Create or update delegated Admin account */}
          <form onSubmit={handleSaveAdminAccount} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-start gap-2.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#EE2A24]" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Create or Update Delegated Admin Account
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Unlike the Master account (which has full rights to change anything), the Admin account can only access the exact capabilities checked below.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
                <input
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="e.g. Operations Admin"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Admin Email</label>
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="ops@dealkarta.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Password (min 8 chars; optional on update)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Set or reset password"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-slate-800">Assign Allowed Capabilities</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {PERMISSION_LIST.map((perm) => {
                  const checked = adminPerms.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs transition-colors ${
                        checked
                          ? 'border-[#EE2A24]/40 bg-[#FFF1F0]/60'
                          : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleNewAdminPerm(perm.key)}
                        className="mt-0.5 accent-[#EE2A24]"
                      />
                      <span>
                        <span className="block font-semibold text-slate-900">{perm.label}</span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                          {perm.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingAdmin}
                className="rounded-full bg-[#EE2A24] px-6 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-60"
              >
                {savingAdmin ? 'Saving...' : 'Save Admin Account'}
              </button>
            </div>
          </form>

          {/* Existing delegated Admin accounts with live permission toggles */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">
              Delegated Admin Accounts ({admins.length})
            </h2>
            {admins.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No delegated Admin account has been created yet. Use the form above to add one and assign specific rights.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {admins.map((admin) => (
                  <div
                    key={admin.user_id}
                    className="rounded-xl border border-slate-200 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{admin.full_name}</p>
                        <p className="font-mono text-xs text-slate-500">{admin.email}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            admin.status === 'ACTIVE' ? 'text-[#047857]' : 'text-red-700'
                          }`}
                        >
                          {humanize(admin.status)}
                        </span>
                        <button
                          type="button"
                          disabled={updatingAdminId === admin.user_id}
                          onClick={() => handleToggleAdminStatus(admin)}
                          className="rounded-full border border-slate-300 px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {admin.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {PERMISSION_LIST.map((perm) => {
                        const checked = admin.permissions.includes(perm.key);
                        return (
                          <label
                            key={perm.key}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                              checked
                                ? 'border-[#047857]/40 bg-emerald-50/50 text-slate-900'
                                : 'border-slate-200 bg-white text-slate-500'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={updatingAdminId === admin.user_id}
                              checked={checked}
                              onChange={() => handleToggleExistingPerm(admin, perm.key)}
                              className="accent-[#047857]"
                            />
                            <span className="truncate font-medium">{perm.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'queues' && data && (
        <div className="space-y-6">
          {/* Builder Project Approval Queue */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Project Approval Queue ({(data.pending_projects || []).length})
              </h2>
              <span className="text-[11px] text-slate-500">
                Builder submissions stay hidden until approved live
              </span>
            </div>
            {(data.pending_projects || []).length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                All builder project submissions have been reviewed.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 text-xs">
                {(data.pending_projects || []).map((proj) => (
                  <li key={proj.project_id} className="space-y-2.5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {proj.project_name}
                          <span className="ml-2 font-normal text-slate-500">
                            · {proj.builder_name} · {proj.city}
                          </span>
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {humanize(proj.category)} · RERA: {proj.rera_ref} · {formatDate(proj.created_at)}
                        </p>
                        {proj.approval_note && (
                          <p className="mt-1 text-[11px] text-slate-600">
                            Note: {proj.approval_note}
                          </p>
                        )}
                      </div>
                      <span
                        className={`font-semibold ${
                          proj.status === 'PENDING_APPROVAL' ? 'text-amber-700' : 'text-red-700'
                        }`}
                      >
                        {humanize(proj.status)}
                      </span>
                    </div>
                    {canApproveProjects && proj.status === 'PENDING_APPROVAL' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={approvalNotes[proj.project_id] || ''}
                          onChange={(e) =>
                            setApprovalNotes((prev) => ({ ...prev, [proj.project_id]: e.target.value }))
                          }
                          placeholder="Optional approval or rejection note for builder..."
                          className="min-w-[220px] flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-[11px] text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => handleProjectApproval(proj.project_id, 'ACTIVE')}
                          className="rounded-md bg-[#047857] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#065F46]"
                        >
                          Approve Live
                        </button>
                        <button
                          type="button"
                          onClick={() => handleProjectApproval(proj.project_id, 'REJECTED')}
                          className="rounded-md border border-slate-300 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Partner KYC Queue</h2>
              <ul className="mt-3 divide-y divide-slate-100 text-xs">
                {data.partners.map((pt) => (
                <li key={pt.partner_id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-slate-900">{pt.display_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{humanize(pt.partner_type)} · {pt.rera_ref || 'No RERA'}</p>
                    </div>
                    <span className={`font-medium ${pt.kyc_status === 'VERIFIED' ? 'text-emerald-700' : pt.kyc_status === 'REJECTED' ? 'text-red-700' : 'text-amber-700'}`}>
                      {humanize(pt.kyc_status)}
                    </span>
                  </div>
                  {canVerify && pt.kyc_status === 'PENDING' && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => handleVerify('PARTNER', pt.partner_id, 'VERIFIED')} className="rounded-md bg-[#EE2A24] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#C81E19]">Approve</button>
                      <button type="button" onClick={() => handleVerify('PARTNER', pt.partner_id, 'REJECTED')} className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700">Reject</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Builder Organisations</h2>
            <ul className="mt-3 divide-y divide-slate-100 text-xs">
              {data.builders.map((b) => (
                <li key={b.builder_id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBuilderId(b.builder_id);
                          setSubTab('builders');
                        }}
                        className="text-left font-medium text-slate-900 hover:text-[#0F766E] hover:underline"
                      >
                        {b.brand_name}
                      </button>
                      <p className="font-mono text-[11px] text-slate-500">{b.city} · {b.registration_ref}</p>
                    </div>
                    <span className={`font-medium ${b.verification_status === 'VERIFIED' ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {humanize(b.verification_status)}
                    </span>
                  </div>
                  {canVerify && b.verification_status === 'PENDING' && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => handleVerify('BUILDER', b.builder_id, 'VERIFIED')} className="rounded-md bg-[#EE2A24] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#C81E19]">Approve</button>
                      <button type="button" onClick={() => handleVerify('BUILDER', b.builder_id, 'REJECTED')} className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700">Reject</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Dealer Agencies</h2>
            <ul className="mt-3 divide-y divide-slate-100 text-xs">
              {data.agencies.map((a) => (
                <li key={a.agency_id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-slate-900">{a.trade_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{a.city} · {a.rera_ref || 'Pending RERA'}</p>
                    </div>
                    <span className={`font-medium ${a.verification_status === 'VERIFIED' ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {humanize(a.verification_status)}
                    </span>
                  </div>
                  {canVerify && a.verification_status === 'PENDING' && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => handleVerify('AGENCY', a.agency_id, 'VERIFIED')} className="rounded-md bg-[#EE2A24] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#C81E19]">Approve</button>
                      <button type="button" onClick={() => handleVerify('AGENCY', a.agency_id, 'REJECTED')} className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700">Reject</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
          </div>
        </div>
      )}

      {subTab === 'tickets' && data && (
        <div className="space-y-4">
          <form onSubmit={handleCreateTicket} className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <select value={tCat} onChange={(e) => setTCat(e.target.value as any)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              <option value="COMMISSION_QUERY">Commission Query</option>
              <option value="DUPLICATE_DISPUTE">Duplicate Dispute</option>
              <option value="PAYOUT_DELAY">Payout Delay</option>
              <option value="KYC_VERIFICATION">KYC Verification</option>
              <option value="PROJECT_DATA">Project Data</option>
            </select>
            <input required value={tSubject} onChange={(e) => setTSubject(e.target.value)} placeholder="Describe dispute or support request..." className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white">Open Ticket</button>
          </form>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium">Subject</th>
                  <th className="px-4 py-2.5 font-medium">Raised By</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.support_tickets.map((t) => (
                  <tr key={t.ticket_id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-800">{humanize(t.category)}</td>
                    <td className="px-4 py-2.5 text-slate-700">{t.subject}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{t.raised_by_name}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">{humanize(t.status)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      {canManageTickets && t.status !== 'RESOLVED' && (
                        <button type="button" onClick={() => handleTicketStatus(t.ticket_id, 'RESOLVED')} className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-50">
                          Resolve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'notifications' && data && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Channel</th>
                <th className="px-4 py-2.5 font-medium">Template</th>
                <th className="px-4 py-2.5 font-medium">Summary</th>
                <th className="px-4 py-2.5 font-medium">Sent</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.notifications.map((n) => (
                <tr key={n.notification_id}>
                  <td className="px-4 py-2.5 font-mono text-slate-700">{n.channel}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{n.template_code}</td>
                  <td className="px-4 py-2.5 text-slate-800">{n.summary}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-500 tabular-nums">{formatDate(n.sent_at)}</td>
                  <td className="px-4 py-2.5 font-medium text-emerald-700">{humanize(n.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'audit' && data && canViewAudit && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                  <th className="px-4 py-2.5 font-medium">Actor</th>
                  <th className="px-4 py-2.5 font-medium">Entity</th>
                  <th className="px-4 py-2.5 font-medium">Action</th>
                  <th className="px-4 py-2.5 font-medium">After Snapshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.audit_logs.map((log) => (
                  <tr key={log.audit_id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500 tabular-nums">{formatDate(log.created_at)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-800">{log.actor_name}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">{log.entity_type}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">{humanize(log.action)}</td>
                    <td className="max-w-md truncate px-4 py-2.5 font-mono text-[11px] text-slate-600">
                      {JSON.stringify(log.after_json)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {subTab === 'policies' && canManagePolicies && (() => {
        const activePolicy = policies.find((p) => p.slug === selectedSlug);
        return (
          <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-2.5">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#EE2A24]" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Website Policies Editor
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Edit About, Terms of Use, Privacy Policy, RERA Disclosure, and Grievance Redressal. Changes publish immediately to the live website footer and are audit-logged.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setPolicyMode('edit')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    policyMode === 'edit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setPolicyMode('preview')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    policyMode === 'preview' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Preview
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {policies.map((p) => (
                <button
                  key={p.slug}
                  type="button"
                  onClick={() => handleSelectPolicy(p.slug)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    selectedSlug === p.slug
                      ? 'border-[#0F172A] bg-[#0F172A] text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {policyMode === 'preview' ? (
              <div className="max-h-[460px] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/40 p-6">
                <h3 className="mb-3 font-display text-lg font-bold text-[#0F172A]">
                  {policyTitle || activePolicy?.title}
                </h3>
                <PolicyDocumentBody content={policyContent} />
              </div>
            ) : (
              <form onSubmit={handleSavePolicy} className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-[260px] flex-1">
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Policy Heading
                    </label>
                    <input
                      required
                      minLength={2}
                      maxLength={120}
                      value={policyTitle}
                      onChange={(e) => setPolicyTitle(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
                    />
                  </div>
                  {activePolicy?.updated_at && (
                    <p className="font-mono text-[11px] text-slate-500">
                      Last updated: {formatDate(activePolicy.updated_at)}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Policy Content (supports numbered sections like 1.1., A., bullet lines starting with &quot;- &quot;)
                  </label>
                  <textarea
                    required
                    minLength={10}
                    rows={16}
                    value={policyContent}
                    onChange={(e) => setPolicyContent(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-slate-900"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={savingPolicy}
                    onClick={handleResetPolicy}
                    className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Reset to Default
                  </button>
                  <button
                    type="submit"
                    disabled={savingPolicy}
                    className="rounded-full bg-[#EE2A24] px-6 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-60"
                  >
                    {savingPolicy ? 'Saving...' : 'Save & Publish Policy'}
                  </button>
                </div>
              </form>
            )}
          </div>
        );
      })()}
    </div>
  );
}
