import { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Building2,
  ClipboardList,
  GitBranch,
  HardHat,
  Home,
  IndianRupee,
  LogOut,
  Menu,
  Percent,
  ReceiptIndianRupee,
  ShieldCheck,
  Sparkles,
  UserCircle2,
  Wallet,
  X,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AuthPanel } from './components/AuthPanel';
import { BookingsView } from './components/BookingsView';
import { BrandLockup, BrandLogo } from './components/BrandLogo';
import { BuilderView } from './components/BuilderView';
import { CommissionReleaseModal } from './components/CommissionReleaseModal';
import { CommissionView } from './components/CommissionView';
import { ConsentConfirmView } from './components/ConsentConfirmView';
import { ErdExplorerView } from './components/ErdExplorerView';
import { FinanceView } from './components/FinanceView';
import { LeaderboardView } from './components/LeaderboardView';
import { LeadsView } from './components/LeadsView';
import { OverviewView } from './components/OverviewView';
import { BuilderGuideView } from './components/BuilderGuideView';
import { PartnerAccountView } from './components/PartnerAccountView';
import { PartnerGuideView } from './components/PartnerGuideView';
import { PartnerMySalesView } from './components/PartnerMySalesView';
import { SignUpGuideView } from './components/SignUpGuideView';
import { PolicyModal } from './components/PolicyModal';
import { ProjectsView } from './components/ProjectsView';
import { NewProjectApprovedModal } from './components/NewProjectApprovedModal';
import {
  CTA_TARGET_TAB_MAP,
  PartnerOfferBanner,
  PartnerOfferModal,
} from './components/PartnerOfferUI';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { apiFetch, isMasterUser, setAuthToken } from './lib/api';
import type {
  AuthStatus,
  AuthUser,
  CommissionReleaseAlert,
  NewProjectAlert,
  PartnerOffer,
  PartnerOfferCtaTarget,
  ErdResponse,
  OverviewData,
  PolicyEntry,
  ProjectCard,
} from './types';

type TabKey =
  | 'overview'
  | 'projects'
  | 'commission'
  | 'leaderboard'
  | 'erd'
  | 'builder'
  | 'signup-guide'
  | 'guide'
  | 'builder-guide'
  | 'mysale'
  | 'account'
  | 'dashboard';

type DashSubTab = 'leads' | 'bookings' | 'finance' | 'admin';

const PRIMARY_NAV: Array<{ key: TabKey; label: string }> = [
  { key: 'projects', label: 'Projects' },
  { key: 'commission', label: 'Commission Model' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'signup-guide', label: 'Sign Up Guide' },
  { key: 'guide', label: 'Partner Guide' },
  { key: 'builder-guide', label: 'Builder Guide' },
  { key: 'builder', label: 'For Builders' },
];

const NAV_ICONS: Record<TabKey, typeof Home> = {
  overview: Home,
  projects: Building2,
  commission: Percent,
  leaderboard: Award,
  erd: GitBranch,
  builder: HardHat,
  'signup-guide': BookOpen,
  guide: BookOpen,
  'builder-guide': BookOpen,
  mysale: ReceiptIndianRupee,
  account: UserCircle2,
  dashboard: ShieldCheck,
};

const DASH_ICONS: Record<DashSubTab, typeof ClipboardList> = {
  leads: ClipboardList,
  bookings: ReceiptIndianRupee,
  finance: IndianRupee,
  admin: ShieldCheck,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [dashTab, setDashTab] = useState<DashSubTab>('leads');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [erd, setErd] = useState<ErdResponse | null>(null);
  const [initialProjectId, setInitialProjectId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [policies, setPolicies] = useState<PolicyEntry[]>([]);
  const [activePolicySlug, setActivePolicySlug] = useState<string | null>(null);
  const [commissionAlerts, setCommissionAlerts] = useState<CommissionReleaseAlert[]>([]);
  const [dismissingAlertId, setDismissingAlertId] = useState<string | null>(null);
  const [newProjectAlerts, setNewProjectAlerts] = useState<NewProjectAlert[]>([]);
  const [dismissingProjectAlertId, setDismissingProjectAlertId] = useState<string | null>(null);
  const [bannerOffers, setBannerOffers] = useState<PartnerOffer[]>([]);
  const [popupOffers, setPopupOffers] = useState<PartnerOffer[]>([]);
  const [hiddenBannerIds, setHiddenBannerIds] = useState<string[]>([]);
  const [dismissingOfferId, setDismissingOfferId] = useState<string | null>(null);
  const [publicBannerOffers, setPublicBannerOffers] = useState<PartnerOffer[]>([]);
  const [publicPopupOffers, setPublicPopupOffers] = useState<PartnerOffer[]>([]);
  const [seenPublicOfferIds, setSeenPublicOfferIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('dealkarta_seen_home_offers');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map((id) => String(id)) : [];
    } catch {
      return [];
    }
  });
  const [consentToken, setConsentToken] = useState<string | null>(() => {
    try {
      const param = new URLSearchParams(window.location.search).get('consent');
      return param && param.trim().length >= 32 ? param.trim() : null;
    } catch {
      return null;
    }
  });
  const [resetParams, setResetParams] = useState<{ token: string; email: string } | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const token = (sp.get('reset_token') || '').trim();
      const email = (sp.get('reset_email') || '').trim();
      if (token.length >= 32) {
        return { token, email };
      }
      return null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!resetParams) return;
    setAuthModalOpen(true);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('reset_token');
      url.searchParams.delete('reset_email');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore URL cleanup error
    }
  }, [resetParams]);

  const isStaff = Boolean(
    user &&
      (isMasterUser(user) ||
        user.roles.some((r) => r === 'ADMIN' || r === 'OPS' || r === 'FINANCE') ||
        (user.permissions?.length || 0) > 0)
  );
  const isBuilderOnly = Boolean(user && !isStaff && user.roles.includes('BUILDER'));
  const isPartnerOnly = Boolean(
    user &&
      !isStaff &&
      !user.roles.includes('BUILDER') &&
      (user.roles.includes('PARTNER') || user.roles.includes('AGENCY_OWNER'))
  );

  async function refreshCommissionAlerts(targetUser?: AuthUser | null) {
    const activeUser = targetUser === undefined ? user : targetUser;
    if (!activeUser) {
      setCommissionAlerts([]);
      return;
    }
    const staff =
      isMasterUser(activeUser) ||
      activeUser.roles.some((r) => r === 'ADMIN' || r === 'OPS' || r === 'FINANCE') ||
      (activeUser.permissions?.length || 0) > 0;
    const partnerOnly =
      !staff &&
      !activeUser.roles.includes('BUILDER') &&
      (activeUser.roles.includes('PARTNER') || activeUser.roles.includes('AGENCY_OWNER'));
    if (!partnerOnly) {
      setCommissionAlerts([]);
      return;
    }
    try {
      const res = await apiFetch<{ alerts: CommissionReleaseAlert[] }>('/api/partners/commission-alerts');
      setCommissionAlerts(res.alerts || []);
    } catch {
      // ignore alert fetch errors
    }
  }

  async function refreshNewProjectAlerts(targetUser?: AuthUser | null) {
    const activeUser = targetUser === undefined ? user : targetUser;
    if (!activeUser) {
      setNewProjectAlerts([]);
      return;
    }
    const staff =
      isMasterUser(activeUser) ||
      activeUser.roles.some((r) => r === 'ADMIN' || r === 'OPS' || r === 'FINANCE') ||
      (activeUser.permissions?.length || 0) > 0;
    const partnerOnly =
      !staff &&
      !activeUser.roles.includes('BUILDER') &&
      (activeUser.roles.includes('PARTNER') || activeUser.roles.includes('AGENCY_OWNER'));
    if (!partnerOnly) {
      setNewProjectAlerts([]);
      return;
    }
    try {
      const res = await apiFetch<{ alerts: NewProjectAlert[] }>('/api/partners/new-project-alerts');
      setNewProjectAlerts(res.alerts || []);
    } catch {
      // ignore alert fetch errors
    }
  }

  async function refreshPartnerOffers(targetUser?: AuthUser | null) {
    const activeUser = targetUser === undefined ? user : targetUser;
    if (!activeUser) {
      setBannerOffers([]);
      setPopupOffers([]);
      return;
    }
    const staff =
      isMasterUser(activeUser) ||
      activeUser.roles.some((r) => r === 'ADMIN' || r === 'OPS' || r === 'FINANCE') ||
      (activeUser.permissions?.length || 0) > 0;
    const partnerOnly =
      !staff &&
      !activeUser.roles.includes('BUILDER') &&
      (activeUser.roles.includes('PARTNER') || activeUser.roles.includes('AGENCY_OWNER'));
    if (!partnerOnly) {
      setBannerOffers([]);
      setPopupOffers([]);
      return;
    }
    try {
      const res = await apiFetch<{ banner_offers: PartnerOffer[]; popup_offers: PartnerOffer[] }>(
        '/api/partners/offers'
      );
      setBannerOffers(res.banner_offers || []);
      setPopupOffers(res.popup_offers || []);
    } catch {
      // ignore offer fetch errors
    }
  }

  async function refreshCore() {
    try {
      const [statusRes, ovRes, erdRes, polRes, pubOffersRes] = await Promise.all([
        apiFetch<AuthStatus>('/api/auth/status'),
        apiFetch<OverviewData>('/api/overview'),
        apiFetch<ErdResponse>('/api/erd'),
        apiFetch<{ policies: PolicyEntry[] }>('/api/policies').catch(() => ({ policies: [] })),
        apiFetch<{ banner_offers: PartnerOffer[]; popup_offers: PartnerOffer[] }>('/api/public/offers').catch(() => ({
          banner_offers: [],
          popup_offers: [],
        })),
      ]);
      setAuthStatus(statusRes);
      setOverview(ovRes);
      setErd(erdRes);
      setPolicies(polRes.policies);
      setPublicBannerOffers(pubOffersRes.banner_offers || []);
      setPublicPopupOffers(pubOffersRes.popup_offers || []);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to DealKarta API.');
    }
    if (isPartnerOnly) {
      refreshCommissionAlerts();
      refreshNewProjectAlerts();
      refreshPartnerOffers();
    }
  }

  useEffect(() => {
    refreshCore();
  }, []);

  useEffect(() => {
    if (isPartnerOnly && activeTab === 'overview') {
      refreshCommissionAlerts(user);
    }
    if (isPartnerOnly && (activeTab === 'overview' || activeTab === 'projects')) {
      refreshNewProjectAlerts(user);
      refreshPartnerOffers(user);
    }
  }, [user?.user_id, activeTab, isPartnerOnly]);

  useEffect(() => {
    if (!isPartnerOnly || !user) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshNewProjectAlerts(user);
        refreshPartnerOffers(user);
      }
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [user?.user_id, isPartnerOnly]);

  async function handleDismissAlert(bookingId: string, goToAccount = false) {
    setDismissingAlertId(bookingId);
    try {
      await apiFetch(`/api/partners/commission-alerts/${bookingId}/dismiss`, {
        method: 'POST',
      });
    } catch {
      // remove locally even if already dismissed
    } finally {
      setCommissionAlerts((prev) => prev.filter((a) => a.booking_id !== bookingId));
      setDismissingAlertId(null);
      if (goToAccount) {
        handleNavigate('mysale');
      }
    }
  }

  async function handleDismissProjectAlert(projectId: string, goToProject = false) {
    setDismissingProjectAlertId(projectId);
    try {
      await apiFetch(`/api/partners/new-project-alerts/${projectId}/dismiss`, {
        method: 'POST',
      });
    } catch {
      // remove locally even if already dismissed
    } finally {
      setNewProjectAlerts((prev) => prev.filter((a) => a.project_id !== projectId));
      setDismissingProjectAlertId(null);
      if (goToProject) {
        setInitialProjectId(projectId);
        setActiveTab('projects');
        setMobileMenuOpen(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }

  function handleOfferNavigate(target: PartnerOfferCtaTarget) {
    if (target === 'NONE') return;
    if (!user && (target === 'MYSALE' || target === 'ACCOUNT')) {
      setAuthModalOpen(true);
      return;
    }
    const tab = CTA_TARGET_TAB_MAP[target];
    if (tab) handleNavigate(tab);
  }

  function handleDismissPublicOffer(offerId: string, navigateTarget?: PartnerOfferCtaTarget) {
    setSeenPublicOfferIds((prev) => {
      const next = Array.from(new Set([...prev, offerId]));
      try {
        window.localStorage.setItem('dealkarta_seen_home_offers', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
    if (navigateTarget && navigateTarget !== 'NONE') {
      handleOfferNavigate(navigateTarget);
    }
  }

  async function handleDismissOffer(offerId: string, navigateTarget?: PartnerOfferCtaTarget) {
    setDismissingOfferId(offerId);
    try {
      await apiFetch(`/api/partners/offers/${offerId}/dismiss`, { method: 'POST' });
    } catch {
      // dismiss locally even if already seen
    } finally {
      setPopupOffers((prev) => prev.filter((o) => o.offer_id !== offerId));
      setDismissingOfferId(null);
      if (navigateTarget && navigateTarget !== 'NONE') {
        handleOfferNavigate(navigateTarget);
      }
    }
  }

  function handleSelectProject(p: ProjectCard) {
    setInitialProjectId(p.project_id);
    setActiveTab('projects');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const visibleNav = PRIMARY_NAV.filter((item) => {
    if (item.key === 'erd') return false;
    // Public logged-out visitors see ONLY "Sign Up Guide" (with both Partner & Builder sign-up processes)
    if (!user) {
      if (item.key === 'guide' || item.key === 'builder-guide') return false;
      return true;
    }
    // Partners see ONLY "Partner Guide" (detailed post-login operations guide)
    if (isPartnerOnly) {
      if (item.key === 'builder' || item.key === 'signup-guide' || item.key === 'builder-guide') return false;
      return true;
    }
    // Builders see ONLY "Builder Guide" (detailed post-login operations guide)
    if (isBuilderOnly) {
      if (
        item.key === 'leaderboard' ||
        item.key === 'commission' ||
        item.key === 'signup-guide' ||
        item.key === 'guide'
      ) {
        return false;
      }
      return true;
    }
    // Staff/Admin can inspect all guides
    return true;
  });
  const showDashboardTab = Boolean(user && isStaff);
  const showAccountTab = Boolean(user && isPartnerOnly);
  const showMySaleTab = Boolean(user && isPartnerOnly);

  function isTabAllowed(tab: TabKey, targetUser: AuthUser | null): boolean {
    if (tab === 'erd') return false;
    if (!targetUser) {
      return tab !== 'dashboard' && tab !== 'account' && tab !== 'mysale' && tab !== 'guide' && tab !== 'builder-guide';
    }
    const staff =
      isMasterUser(targetUser) ||
      targetUser.roles.some((r) => r === 'ADMIN' || r === 'OPS' || r === 'FINANCE') ||
      (targetUser.permissions?.length || 0) > 0;
    if (staff) return tab !== 'account' && tab !== 'mysale';
    const builderOnly = targetUser.roles.includes('BUILDER');
    const partnerOnly =
      !builderOnly &&
      (targetUser.roles.includes('PARTNER') || targetUser.roles.includes('AGENCY_OWNER'));
    if (partnerOnly && (tab === 'dashboard' || tab === 'builder' || tab === 'signup-guide' || tab === 'builder-guide')) return false;
    if (builderOnly && (tab === 'overview' || tab === 'commission' || tab === 'dashboard' || tab === 'leaderboard' || tab === 'signup-guide' || tab === 'guide' || tab === 'account' || tab === 'mysale')) return false;
    return true;
  }

  function handleAuthenticated(nextUser: AuthUser) {
    setUser(nextUser);
    setAuthModalOpen(false);
    const staff =
      isMasterUser(nextUser) ||
      nextUser.roles.some((r) => r === 'ADMIN' || r === 'OPS' || r === 'FINANCE') ||
      (nextUser.permissions?.length || 0) > 0;
    const builderOnly = !staff && nextUser.roles.includes('BUILDER');
    if (builderOnly) {
      setActiveTab('builder');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (!isTabAllowed(activeTab, nextUser)) {
      setActiveTab('projects');
    }
    refreshCore();
    refreshCommissionAlerts(nextUser);
    refreshNewProjectAlerts(nextUser);
    refreshPartnerOffers(nextUser);
  }

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    setCommissionAlerts([]);
    setNewProjectAlerts([]);
    setBannerOffers([]);
    setPopupOffers([]);
    setHiddenBannerIds([]);
    setMobileMenuOpen(false);
    if (activeTab === 'builder' || activeTab === 'dashboard' || activeTab === 'account' || activeTab === 'mysale' || activeTab === 'guide' || activeTab === 'builder-guide') {
      setActiveTab('overview');
    }
    refreshCore();
  }

  function handleNavigate(tab: string) {
    if (tab === 'leads' || tab === 'bookings' || tab === 'finance' || tab === 'admin') {
      if (!showDashboardTab && user) {
        setActiveTab('projects');
      } else {
        setDashTab(tab);
        setActiveTab('dashboard');
      }
    } else if (isTabAllowed(tab as TabKey, user)) {
      setActiveTab(tab as TabKey);
    } else {
      setActiveTab('projects');
    }
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (consentToken) {
    return (
      <ConsentConfirmView
        token={consentToken}
        onExit={() => {
          setConsentToken(null);
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('consent');
            window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          } catch {
            // ignore history error
          }
          refreshCore();
        }}
      />
    );
  }

  const portalLabel = isStaff
    ? isMasterUser(user)
      ? 'Master Backend Console'
      : 'Admin Backend Console'
    : isBuilderOnly
    ? 'Builder Portal'
    : 'Partner Portal';

  const backendItems: Array<{ key: DashSubTab; label: string }> = [
    { key: 'leads', label: 'Leads & Pipeline' },
    { key: 'bookings', label: 'Bookings' },
    { key: 'finance', label: 'Finance Ledger' },
    { key: 'admin', label: isMasterUser(user) ? 'Master & Audit' : 'Admin & Audit' },
  ];

  const mainContent = (
    <main className={`mx-auto w-full flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 ${user ? 'max-w-[1360px]' : 'max-w-[1280px]'}`}>
      {loadError && (
        <div className="mb-6 rounded-xl border border-red-200 bg-[#FFF1F0] px-4 py-3 text-sm text-[#7F1D1D]">
          {loadError}
        </div>
      )}

      {activeTab === 'overview' && overview && (
        <OverviewView
          data={overview}
          isAuthed={Boolean(user)}
          isMaster={isMasterUser(user)}
          bootstrapAvailable={Boolean(authStatus?.bootstrap_available)}
          hideDashboard={isPartnerOnly || isBuilderOnly}
          hideBlueprint
          hideLeaderboard={isBuilderOnly}
          onNavigate={handleNavigate}
          onSelectProject={handleSelectProject}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      )}

      {activeTab === 'projects' && (
        <ProjectsView
          user={user}
          builderScope={isBuilderOnly}
          builderLayout={isBuilderOnly}
          initialProjectId={initialProjectId}
          onClearInitialProject={() => setInitialProjectId(null)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onDataChanged={refreshCore}
        />
      )}

      {activeTab === 'commission' && !isBuilderOnly && (
        <CommissionView
          isAuthed={Boolean(user)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onNavigate={handleNavigate}
        />
      )}

      {activeTab === 'leaderboard' && !isBuilderOnly && (
        <LeaderboardView
          isAuthed={Boolean(user)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onNavigate={handleNavigate}
        />
      )}

      {activeTab === 'builder' && !isPartnerOnly && (
        <BuilderView
          user={user}
          onOpenAuth={() => setAuthModalOpen(true)}
          onDataChanged={refreshCore}
        />
      )}

      {activeTab === 'signup-guide' && (!user || isStaff) && (
        <SignUpGuideView
          onOpenAuth={() => setAuthModalOpen(true)}
          onNavigate={handleNavigate}
        />
      )}

      {activeTab === 'guide' && (isPartnerOnly || isStaff) && (
        <PartnerGuideView
          user={user}
          onNavigate={handleNavigate}
          onOpenAuth={() => setAuthModalOpen(true)}
        />
      )}

      {activeTab === 'builder-guide' && (isBuilderOnly || isStaff) && (
        <BuilderGuideView
          user={user}
          onNavigate={handleNavigate}
        />
      )}

      {activeTab === 'erd' && !isPartnerOnly && !isBuilderOnly && erd && (
        <ErdExplorerView erd={erd} />
      )}

      {activeTab === 'mysale' && showMySaleTab && user && (
        <PartnerMySalesView
          onNavigateProjects={() => handleNavigate('projects')}
          onDataChanged={refreshCore}
        />
      )}

      {activeTab === 'account' && showAccountTab && user && (
        <PartnerAccountView
          user={user}
          onUserUpdated={(patch) => setUser((prev) => (prev ? { ...prev, ...patch } : prev))}
          onNavigateProjects={() => handleNavigate('projects')}
          onDataChanged={refreshCore}
        />
      )}

      {activeTab === 'dashboard' && showDashboardTab &&
        (user ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
                  {portalLabel}
                </p>
                <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[#0F172A]">
                  {backendItems.find((i) => i.key === dashTab)?.label || 'Operations Workspace'}
                </h1>
              </div>
              <p className="text-xs font-medium text-slate-500">
                Signed in as <span className="font-semibold text-slate-800">{user.full_name}</span>
              </p>
            </div>

            {dashTab === 'leads' && <LeadsView user={user} onDataChanged={refreshCore} />}
            {dashTab === 'bookings' && <BookingsView user={user} onDataChanged={refreshCore} />}
            {dashTab === 'finance' && <FinanceView user={user} onDataChanged={refreshCore} />}
            {dashTab === 'admin' && <AdminView user={user} onDataChanged={refreshCore} />}
          </div>
        ) : (
          <AuthPanel
            authStatus={authStatus}
            onAuthenticated={handleAuthenticated}
            inline
          />
        ))}
    </main>
  );

  const footerContent = (
    <footer className="mt-10 border-t border-slate-200 bg-white text-slate-600">
      <div className="mx-auto grid max-w-[1280px] grid-cols-2 gap-10 px-4 py-14 sm:px-6 md:grid-cols-12 lg:px-8">
        <div className="col-span-2 space-y-4 md:col-span-4">
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            className="block text-left transition-opacity hover:opacity-90"
            aria-label="Go to DealKarta home"
          >
            <BrandLogo variant="full" className="h-32" />
          </button>
          <p className="max-w-xs text-xs leading-relaxed text-slate-500">
            Verified partners, state-aware RERA disclosure and transparent versioned commission mandates.
          </p>
          <p className="text-xs font-medium text-slate-600">
            Contact:{' '}
            <a
              href="mailto:info@dealkarta.com"
              className="font-semibold text-[#0F172A] transition-colors hover:text-[#EE2A24]"
            >
              info@dealkarta.com
            </a>
          </p>
        </div>

        <div className="space-y-3 text-xs md:col-span-2">
          <p className="font-bold uppercase tracking-wider text-[#0F172A]">Discover</p>
          <ul className="space-y-2.5 text-slate-500">
            <li>
              <button
                type="button"
                onClick={() => handleNavigate('projects')}
                className="transition-colors hover:text-[#0F172A]"
              >
                Live projects
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('overview');
                  setMobileMenuOpen(false);
                  setTimeout(() => {
                    document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' });
                  }, 60);
                }}
                className="transition-colors hover:text-[#0F172A]"
              >
                How it works
              </button>
            </li>
          </ul>
        </div>

        {!isBuilderOnly && (
          <div className="space-y-3 text-xs md:col-span-2">
            <p className="font-bold uppercase tracking-wider text-[#0F172A]">For partners</p>
            <ul className="space-y-2.5 text-slate-500">
              <li>
                <button
                  type="button"
                  onClick={() => (user ? handleNavigate(showDashboardTab ? 'dashboard' : showAccountTab ? 'account' : 'projects') : setAuthModalOpen(true))}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Become a freelancer
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => (user ? handleNavigate(showDashboardTab ? 'dashboard' : showAccountTab ? 'account' : 'projects') : setAuthModalOpen(true))}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Join as a dealer
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => (user ? handleNavigate(showDashboardTab ? 'dashboard' : showAccountTab ? 'account' : 'projects') : setAuthModalOpen(true))}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  {showAccountTab ? 'My account' : 'Create partner account'}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNavigate(user && isPartnerOnly ? 'guide' : 'signup-guide')}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  {user && isPartnerOnly ? 'Partner guide' : 'Sign up guide'}
                </button>
              </li>
            </ul>
          </div>
        )}

        {!isPartnerOnly && (
          <div className="space-y-3 text-xs md:col-span-2">
            <p className="font-bold uppercase tracking-wider text-[#0F172A]">For builders</p>
            <ul className="space-y-2.5 text-slate-500">
              <li>
                <button
                  type="button"
                  onClick={() => handleNavigate('builder')}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Partner with us
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => (user ? handleNavigate('builder') : setAuthModalOpen(true))}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Builder sign in
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNavigate(user && isBuilderOnly ? 'builder-guide' : 'signup-guide')}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  {user && isBuilderOnly ? 'Builder guide' : 'Sign up guide'}
                </button>
              </li>
            </ul>
          </div>
        )}

        <div className="space-y-3 text-xs md:col-span-2">
          <p className="font-bold uppercase tracking-wider text-[#0F172A]">Company &amp; legal</p>
          <ul className="space-y-2.5 text-slate-500">
            <li>
              <button
                type="button"
                onClick={() => setActivePolicySlug('about')}
                className="transition-colors hover:text-[#0F172A]"
              >
                About DealKarta
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => setActivePolicySlug('terms')}
                className="transition-colors hover:text-[#0F172A]"
              >
                Terms of use
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => setActivePolicySlug('privacy')}
                className="transition-colors hover:text-[#0F172A]"
              >
                Privacy policy
              </button>
            </li>
            {!isBuilderOnly && (
              <li>
                <button
                  type="button"
                  onClick={() => handleNavigate('commission')}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Commission policy
                </button>
              </li>
            )}
            <li>
              <button
                type="button"
                onClick={() => setActivePolicySlug('rera')}
                className="transition-colors hover:text-[#0F172A]"
              >
                RERA disclosure
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => setActivePolicySlug('grievance')}
                className="transition-colors hover:text-[#0F172A]"
              >
                Grievance redressal
              </button>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-100 py-4 text-center text-[11px] text-slate-400">
        © {new Date().getFullYear()} DealKarta™ · Real Estate Freelancer Portal
      </div>
    </footer>
  );

  function renderSidebarContent(closeOnMobile = false) {
    if (!user) return null;
    const HomeIcon = NAV_ICONS.overview;
    const AccountIcon = NAV_ICONS.account;

    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <BrandLockup onClick={() => handleNavigate(isBuilderOnly ? 'builder' : 'overview')} />
            <p className="mt-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
              {portalLabel}
            </p>
          </div>
          {closeOnMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Workspace Navigation">
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Menu
            </p>
            {!isBuilderOnly && (
              <button
                type="button"
                onClick={() => handleNavigate('overview')}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeTab === 'overview'
                    ? 'bg-[#FFF1F0] text-[#EE2A24]'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F172A]'
                }`}
              >
                <HomeIcon className="h-4 w-4 shrink-0" />
                <span className="truncate">Home</span>
              </button>
            )}

            {visibleNav.map((item) => {
              const Icon = isBuilderOnly && item.key === 'builder' ? HomeIcon : NAV_ICONS[item.key];
              const label = isBuilderOnly && item.key === 'builder' ? 'Builder Home' : item.label;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleNavigate(item.key)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[#FFF1F0] text-[#EE2A24]'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}

            {showMySaleTab && (
              <button
                type="button"
                onClick={() => handleNavigate('mysale')}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeTab === 'mysale'
                    ? 'bg-[#FFF1F0] text-[#EE2A24]'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F172A]'
                }`}
              >
                <ReceiptIndianRupee className="h-4 w-4 shrink-0" />
                <span className="truncate">MY Sale</span>
              </button>
            )}

            {showAccountTab && (
              <button
                type="button"
                onClick={() => handleNavigate('account')}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
                  activeTab === 'account'
                    ? 'bg-[#FFF1F0] text-[#EE2A24]'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F172A]'
                }`}
              >
                <AccountIcon className="h-4 w-4 shrink-0" />
                <span className="truncate">My Account</span>
              </button>
            )}
          </div>

          {showDashboardTab && (
            <div className="space-y-1 border-t border-slate-100 pt-4">
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Backend Workspace
              </p>
              {backendItems.map((item) => {
                const Icon = DASH_ICONS[item.key];
                const active = activeTab === 'dashboard' && dashTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavigate(item.key)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-[#FFF1F0] text-[#EE2A24]'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {isPartnerOnly && commissionAlerts.length > 0 && (
            <button
              type="button"
              onClick={() => handleNavigate('overview')}
              className="flex w-full items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-left text-xs font-bold text-[#0F766E] hover:bg-emerald-100"
            >
              <Wallet className="h-4 w-4 shrink-0" />
              <span>
                {commissionAlerts.length} Commission Release Alert{commissionAlerts.length === 1 ? '' : 's'}
              </span>
            </button>
          )}

          {isPartnerOnly && newProjectAlerts.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setInitialProjectId(newProjectAlerts[0].project_id);
                handleNavigate('projects');
              }}
              className="flex w-full items-center gap-2 rounded-xl border border-red-200 bg-[#FFF1F0] px-3 py-2.5 text-left text-xs font-bold text-[#EE2A24] hover:bg-red-100"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>
                {newProjectAlerts.length} New Project Launch{newProjectAlerts.length === 1 ? '' : 'es'}
              </span>
            </button>
          )}
        </nav>

        <div className="space-y-2 border-t border-slate-200 p-4">
          <div className="mb-1 min-w-0">
            <p className="truncate text-sm font-bold text-[#0F172A]">{user.full_name}</p>
            <p className="truncate text-[11px] text-slate-500">{user.email}</p>
          </div>
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 transition-colors hover:border-[#EE2A24] hover:text-[#EE2A24]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFB] text-[#111827]">
      {user ? (
        <div className="flex min-h-screen flex-1">
          {/* Desktop Left Sidebar for Partner, Builder, and Backend logins */}
          <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col">
            {renderSidebarContent(false)}
          </aside>

          {/* Mobile Slide-Over Sidebar Drawer */}
          {mobileMenuOpen && (
            <div className="fixed inset-0 z-50 flex lg:hidden">
              <div
                className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden="true"
              />
              <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
                {renderSidebarContent(true)}
              </aside>
            </div>
          )}

          {/* Right Column: compact mobile header + main workspace + footer */}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-md lg:hidden">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50"
                  aria-label="Open navigation sidebar"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <BrandLockup onClick={() => handleNavigate('overview')} />
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <PWAInstallButton variant="compact" />
                <span className="hidden truncate text-[11px] font-bold uppercase tracking-wider text-[#0F766E] sm:inline">
                  {portalLabel}
                </span>
              </div>
            </header>

            {isPartnerOnly && (() => {
              const visibleBannerOffers = bannerOffers.filter(
                (o) => !hiddenBannerIds.includes(o.offer_id)
              );
              return visibleBannerOffers.length > 0 ? (
                <PartnerOfferBanner
                  offers={visibleBannerOffers}
                  onNavigateTarget={handleOfferNavigate}
                  onHideForSession={(id) =>
                    setHiddenBannerIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
                  }
                />
              ) : null;
            })()}

            {mainContent}
            {footerContent}
          </div>
        </div>
      ) : (
        <>
          {/* Public logged-out top navigation header */}
          <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur-md">
            <div className="mx-auto flex h-[74px] max-w-[1280px] items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
              <BrandLockup onClick={() => handleNavigate('overview')} />

              <nav className="hidden items-center gap-1 lg:flex" aria-label="Main Navigation">
                {visibleNav.map((item) => {
                  const active = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleNavigate(item.key)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold transition-colors duration-150 ${
                        active
                          ? 'bg-[#FFF1F0] text-[#EE2A24]'
                          : 'text-slate-700 hover:text-[#EE2A24]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </nav>

              <div className="flex shrink-0 items-center gap-2.5">
                <PWAInstallButton variant="header" />
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="whitespace-nowrap rounded-full bg-[#EE2A24] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19]"
                >
                  {authStatus?.bootstrap_available ? 'Claim Master' : 'Login / Register'}
                </button>

                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  className="rounded-full border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
                  aria-label="Toggle navigation menu"
                >
                  {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {mobileMenuOpen && (
              <div className="border-t border-[#E5E7EB] bg-white px-4 py-3 lg:hidden">
                <div className="grid grid-cols-2 gap-1.5">
                  {visibleNav.map((item) => {
                    const active = activeTab === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleNavigate(item.key)}
                        className={`rounded-xl px-3 py-2 text-left text-sm font-semibold ${
                          active ? 'bg-[#FFF1F0] text-[#EE2A24]' : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </header>

          {!user && activeTab === 'overview' && (() => {
            const visiblePublicBanners = publicBannerOffers.filter(
              (o) => !hiddenBannerIds.includes(o.offer_id)
            );
            return visiblePublicBanners.length > 0 ? (
              <PartnerOfferBanner
                offers={visiblePublicBanners}
                onNavigateTarget={handleOfferNavigate}
                onHideForSession={(id) =>
                  setHiddenBannerIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
                }
              />
            ) : null;
          })()}

          {mainContent}
          {footerContent}
        </>
      )}

      {/* Commission Release Milestone Pop-Up on Partner Home Page */}
      {isPartnerOnly && activeTab === 'overview' && commissionAlerts.length > 0 && (
        <CommissionReleaseModal
          alerts={commissionAlerts}
          busyId={dismissingAlertId}
          onDismiss={(id) => handleDismissAlert(id, false)}
          onViewBookings={(id) => handleDismissAlert(id, true)}
        />
      )}

      {/* Newly Approved Project Launch Pop-Up in Partner Portal */}
      {isPartnerOnly &&
        newProjectAlerts.length > 0 &&
        !(activeTab === 'overview' && commissionAlerts.length > 0) && (
          <NewProjectApprovedModal
            alerts={newProjectAlerts}
            busyId={dismissingProjectAlertId}
            onDismiss={(id) => handleDismissProjectAlert(id, false)}
            onExploreProject={(id) => handleDismissProjectAlert(id, true)}
          />
        )}

      {/* Custom Partner Scheme / Offer Pop-Up (non-overlapping priority) */}
      {isPartnerOnly &&
        popupOffers.length > 0 &&
        newProjectAlerts.length === 0 &&
        !(activeTab === 'overview' && commissionAlerts.length > 0) && (
          <PartnerOfferModal
            offers={popupOffers}
            busyId={dismissingOfferId}
            onDismiss={handleDismissOffer}
          />
        )}

      {/* Custom Home Page Offer Pop-Up for visitors */}
      {!user &&
        activeTab === 'overview' &&
        !authModalOpen &&
        !activePolicySlug &&
        (() => {
          const unseenHomePopups = publicPopupOffers.filter(
            (o) => !seenPublicOfferIds.includes(o.offer_id)
          );
          return unseenHomePopups.length > 0 ? (
            <PartnerOfferModal
              offers={unseenHomePopups}
              busyId={null}
              onDismiss={handleDismissPublicOffer}
            />
          ) : null;
        })()}

      {activePolicySlug && (() => {
        const activePolicy = policies.find((p) => p.slug === activePolicySlug);
        return activePolicy ? (
          <PolicyModal policy={activePolicy} onClose={() => setActivePolicySlug(null)} />
        ) : null;
      })()}

      {authModalOpen && (
        <AuthPanel
          authStatus={authStatus}
          onAuthenticated={handleAuthenticated}
          initialResetToken={resetParams?.token || null}
          initialResetEmail={resetParams?.email || null}
          onClearResetToken={() => setResetParams(null)}
          onClose={() => {
            setAuthModalOpen(false);
            setResetParams(null);
          }}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
