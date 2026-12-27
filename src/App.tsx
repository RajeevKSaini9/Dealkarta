import { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AuthPanel } from './components/AuthPanel';
import { BookingsView } from './components/BookingsView';
import { BrandLockup, BrandLogo } from './components/BrandLogo';
import { BuilderView } from './components/BuilderView';
import { CommissionView } from './components/CommissionView';
import { ErdExplorerView } from './components/ErdExplorerView';
import { FinanceView } from './components/FinanceView';
import { LeaderboardView } from './components/LeaderboardView';
import { LeadsView } from './components/LeadsView';
import { OverviewView } from './components/OverviewView';
import { PolicyModal } from './components/PolicyModal';
import { ProjectsView } from './components/ProjectsView';
import { apiFetch, isMasterUser, setAuthToken } from './lib/api';
import type { AuthStatus, AuthUser, ErdResponse, OverviewData, PolicyEntry, ProjectCard } from './types';

type TabKey =
  | 'overview'
  | 'projects'
  | 'commission'
  | 'leaderboard'
  | 'erd'
  | 'builder'
  | 'dashboard';

type DashSubTab = 'leads' | 'bookings' | 'finance' | 'admin';

const PRIMARY_NAV: Array<{ key: TabKey; label: string }> = [
  { key: 'projects', label: 'Projects' },
  { key: 'commission', label: 'Commission Model' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'erd', label: 'Blueprint' },
  { key: 'builder', label: 'For Builders' },
];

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

  async function refreshCore() {
    try {
      const [statusRes, ovRes, erdRes, polRes] = await Promise.all([
        apiFetch<AuthStatus>('/api/auth/status'),
        apiFetch<OverviewData>('/api/overview'),
        apiFetch<ErdResponse>('/api/erd'),
        apiFetch<{ policies: PolicyEntry[] }>('/api/policies').catch(() => ({ policies: [] })),
      ]);
      setAuthStatus(statusRes);
      setOverview(ovRes);
      setErd(erdRes);
      setPolicies(polRes.policies);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to DealKarta API.');
    }
  }

  useEffect(() => {
    refreshCore();
  }, []);

  function handleSelectProject(p: ProjectCard) {
    setInitialProjectId(p.project_id);
    setActiveTab('projects');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleAuthenticated(nextUser: AuthUser) {
    setUser(nextUser);
    setAuthModalOpen(false);
    refreshCore();
  }

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    if (activeTab === 'dashboard') {
      setActiveTab('overview');
    }
    refreshCore();
  }

  function handleNavigate(tab: string) {
    if (tab === 'leads' || tab === 'bookings' || tab === 'finance' || tab === 'admin') {
      setDashTab(tab);
      setActiveTab('dashboard');
    } else {
      setActiveTab(tab as TabKey);
    }
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFB] text-[#111827]">
      {/* Exact DealKarta sticky header */}
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[74px] max-w-[1280px] items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <BrandLockup onClick={() => handleNavigate('overview')} />

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main Navigation">
            {PRIMARY_NAV.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleNavigate(item.key)}
                  className={`whitespace-nowrap shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors duration-150 ${
                    active
                      ? 'bg-[#FFF1F0] text-[#EE2A24]'
                      : 'text-slate-700 hover:text-[#EE2A24]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            {user && (
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className={`whitespace-nowrap shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors duration-150 ${
                  activeTab === 'dashboard'
                    ? 'bg-[#FFF1F0] text-[#EE2A24]'
                    : 'text-slate-700 hover:text-[#EE2A24]'
                }`}
              >
                Dashboard
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <div className="hidden items-center gap-3 sm:flex">
                <span className="max-w-[150px] truncate text-xs font-semibold text-slate-600">
                  {user.full_name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="whitespace-nowrap rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition-colors hover:border-[#EE2A24] hover:text-[#EE2A24]"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="whitespace-nowrap rounded-full bg-[#EE2A24] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19]"
              >
                {authStatus?.bootstrap_available ? 'Claim Master' : 'Login / Register'}
              </button>
            )}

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

        {/* Mobile menu */}
        {mobileMenuOpen && (
          <div className="border-t border-[#E5E7EB] bg-white px-4 py-3 lg:hidden">
            <div className="grid grid-cols-2 gap-1.5">
              {PRIMARY_NAV.map((item) => {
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
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className={`rounded-xl px-3 py-2 text-left text-sm font-semibold ${
                  activeTab === 'dashboard'
                    ? 'bg-[#FFF1F0] text-[#EE2A24]'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                Dashboard
              </button>
            </div>
            {user && (
              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                <span className="text-xs font-medium text-slate-600">{user.full_name}</span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-bold text-[#EE2A24]"
                >
                  Sign Out
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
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
            onNavigate={handleNavigate}
            onSelectProject={handleSelectProject}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeTab === 'projects' && (
          <ProjectsView
            user={user}
            initialProjectId={initialProjectId}
            onClearInitialProject={() => setInitialProjectId(null)}
            onOpenAuth={() => setAuthModalOpen(true)}
            onDataChanged={refreshCore}
          />
        )}

        {activeTab === 'commission' && (
          <CommissionView
            isAuthed={Boolean(user)}
            onOpenAuth={() => setAuthModalOpen(true)}
            onNavigate={handleNavigate}
          />
        )}

        {activeTab === 'leaderboard' && (
          <LeaderboardView
            isAuthed={Boolean(user)}
            onOpenAuth={() => setAuthModalOpen(true)}
            onNavigate={handleNavigate}
          />
        )}

        {activeTab === 'builder' && (
          <BuilderView
            user={user}
            onOpenAuth={() => setAuthModalOpen(true)}
            onDataChanged={refreshCore}
          />
        )}

        {activeTab === 'erd' && erd && <ErdExplorerView erd={erd} />}

        {activeTab === 'dashboard' &&
          (user ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
                    Partner &amp; Operations Workspace
                  </p>
                  <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[#0F172A]">
                    {user.full_name}
                  </h1>
                </div>
                <div className="flex flex-wrap gap-1 rounded-full bg-slate-100 p-1">
                  {(
                    [
                      ['leads', 'Leads & Pipeline'],
                      ['bookings', 'Bookings'],
                      ['finance', 'Finance Ledger'],
                      ['admin', isMasterUser(user) ? 'Master & Audit' : 'Admin & Audit'],
                    ] as Array<[DashSubTab, string]>
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setDashTab(k)}
                      className={`whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                        dashTab === k
                          ? 'bg-white text-[#EE2A24] shadow-sm'
                          : 'text-slate-600 hover:text-[#0F172A]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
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

      {/* Clean White DealKarta Footer matching reference screenshot */}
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

          <div className="space-y-3 text-xs md:col-span-2">
            <p className="font-bold uppercase tracking-wider text-[#0F172A]">For partners</p>
            <ul className="space-y-2.5 text-slate-500">
              <li>
                <button
                  type="button"
                  onClick={() => (user ? handleNavigate('dashboard') : setAuthModalOpen(true))}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Become a freelancer
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => (user ? handleNavigate('dashboard') : setAuthModalOpen(true))}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Join as a dealer
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => (user ? handleNavigate('dashboard') : setAuthModalOpen(true))}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Create partner account
                </button>
              </li>
            </ul>
          </div>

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
            </ul>
          </div>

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
              <li>
                <button
                  type="button"
                  onClick={() => handleNavigate('commission')}
                  className="transition-colors hover:text-[#0F172A]"
                >
                  Commission policy
                </button>
              </li>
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
          onClose={() => setAuthModalOpen(false)}
        />
      )}
    </div>
  );
}
