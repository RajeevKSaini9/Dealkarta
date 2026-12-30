import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Award,
  BadgePercent,
  Building2,
  CheckCircle2,
  Gift,
  Lock,
  Search,
  ShieldCheck,
  UserPlus,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { apiFetch, formatINRCompact, formatRate, humanize } from '../lib/api';
import type { OverviewData, ProjectCard, TiersResponse } from '../types';
import { LeaderboardTable } from './LeaderboardView';
import { NewProjectBannerBadge } from './NewProjectBannerBadge';

interface OverviewViewProps {
  data: OverviewData;
  isAuthed: boolean;
  isMaster?: boolean;
  bootstrapAvailable?: boolean;
  hideDashboard?: boolean;
  hideBlueprint?: boolean;
  hideLeaderboard?: boolean;
  onNavigate: (tab: string) => void;
  onSelectProject: (project: ProjectCard) => void;
  onOpenAuth: () => void;
}

const HERO_IMG = '/src/assets/images/hero_skyline_towers_1798364279436.jpg';

const TICKER = [
  'Plots in Sohna · freelancer special price — login to see',
  'Commercial, Gurugram · best commission in the market',
  'GIFT City offices · fast DealKarta payouts',
  'Noida Expressway homes · login to get best deals',
  'Sanand NA plots · freelancer price drop',
  'Farm villas, Ahmedabad · special price + commission',
];

const STEPS = [
  {
    num: '01',
    icon: UserPlus,
    title: 'Register free',
    text: 'Sign up as a real estate freelancer or agency with PAN, GST, and RERA tracking.',
  },
  {
    num: '02',
    icon: Building2,
    title: 'Pick a verified project',
    text: 'Browse RERA-checked projects with timestamped availability and active mandate terms.',
  },
  {
    num: '03',
    icon: UserCheck,
    title: 'Submit protected leads',
    text: 'Capture DPDP consent and lock the active mandate version inside a 90-day window.',
  },
  {
    num: '04',
    icon: Wallet,
    title: 'Get paid cleanly',
    text: 'Track bookings, bank UTR receipts, TDS withholding, and partial payouts transparently.',
  },
];

export function OverviewView({
  data,
  isAuthed,
  isMaster,
  bootstrapAvailable,
  hideDashboard,
  hideBlueprint,
  hideLeaderboard,
  onNavigate,
  onSelectProject,
  onOpenAuth,
}: OverviewViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [tiersData, setTiersData] = useState<TiersResponse | null>(null);

  useEffect(() => {
    apiFetch<TiersResponse>('/api/tiers')
      .then(setTiersData)
      .catch(() => setTiersData(null));
  }, [isAuthed]);

  function handleHeroSearch(e: FormEvent) {
    e.preventDefault();
    onNavigate('projects');
  }

  return (
    <div className="-mx-4 -mt-6 sm:-mx-6 lg:-mx-8 lg:-mt-8">
      {/* 1. Full-bleed Dark Hero matching DealKarta preview */}
      <section className="relative overflow-hidden bg-[#0F172A] text-white">
        <img
          src={HERO_IMG}
          alt="Contemporary residential towers distributed through DealKarta"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-35"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0F172A]/95 via-[#0F172A]/82 to-[#0F172A]/60" />

        <div className="relative mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 px-4 py-14 sm:px-6 md:py-20 lg:grid-cols-12 lg:px-8">
          <div className="space-y-6 lg:col-span-7">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#F5D061]">
              DealKarta™ · Real Estate Freelancer Portal · NCR &amp; Gujarat
            </p>
            <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-white sm:text-6xl">
              Sell any project.
              <span className="mt-1 block bg-gradient-to-b from-[#F5D061] via-[#C9971A] to-[#B8860B] bg-clip-text text-transparent">
                Keep better commissions.
              </span>
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-200">
              Free registration for real estate freelancers and channel partners. Verified builder inventory, locked mandate snapshots, 90-day lead protection, and auditable payouts.
            </p>

            {/* Hero search bar */}
            <form
              onSubmit={handleHeroSearch}
              className="flex max-w-xl items-center gap-2 rounded-full bg-white p-1.5 shadow-xl shadow-black/25"
            >
              <div className="flex flex-1 items-center gap-2 pl-4">
                <Search className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search Gurugram, Noida, Pune, Bengaluru or RERA..."
                  className="w-full bg-transparent py-2 text-sm text-[#111827] placeholder:text-slate-400 outline-none"
                />
              </div>
              <button
                type="submit"
                className="shrink-0 whitespace-nowrap rounded-full bg-[#EE2A24] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
              >
                Explore
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-6 pt-1 text-xs font-medium text-slate-300">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#F5D061]" />
                {data.counts.projects} RERA-verified projects
              </span>
              <span className="flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-[#F5D061]" />
                Zero joining fee
              </span>
            </div>
          </div>

          {/* Right White LoginBanner card matching DealKarta preview */}
          <div className="relative overflow-hidden rounded-3xl border border-white/30 bg-white/95 p-7 text-[#111827] shadow-2xl shadow-black/30 backdrop-blur-md lg:col-span-5">
            <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#F5D061]/30 blur-2xl" />
            <span className="relative inline-flex items-center gap-1.5 rounded-full bg-[#EE2A24] px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
              <BadgePercent className="h-3.5 w-3.5" />
              <span>Best commission in the market</span>
            </span>

            <p className="relative mt-4 font-display text-3xl font-extrabold leading-tight text-[#0F172A]">
              Login to get <span className="text-[#EE2A24]">best deals</span>
            </p>

            <ul className="relative mt-5 space-y-3 text-sm text-slate-700">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" />
                <span>Freelancer special prices across residential, commercial &amp; plots</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" />
                <span>Builder Direct, Via DealKarta, or Freelancer Special Price routes</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" />
                <span>Immutable mandate snapshot locked on every lead submitted</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" />
                <span>Separate entitlement, UTR cash receipts &amp; TDS payout tracking</span>
              </li>
            </ul>

            <div className="relative mt-6 flex flex-col gap-2.5">
              {isAuthed ? (
                !hideDashboard && (
                  <button
                    type="button"
                    onClick={() => onNavigate('dashboard')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#EE2A24] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
                  >
                    <span>Open Partner Dashboard</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#EE2A24] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
                >
                  <span>{bootstrapAvailable ? 'Claim Master Account' : 'Login / Register Free'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('commission')}
                className="w-full rounded-full border border-slate-200 bg-white px-6 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#EE2A24] hover:text-[#EE2A24]"
              >
                Compare Commission Model
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Infinite Scrolling Ticker Bar */}
      <div className="overflow-hidden border-b border-slate-800 bg-[#0B1220] py-3 text-xs font-medium text-slate-200">
        <div className="animate-dealkarta-ticker flex w-max items-center gap-10 whitespace-nowrap">
          {[...TICKER, ...TICKER].map((line, i) => (
            <span key={i} className="inline-flex items-center gap-3">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F5D061]" aria-hidden="true" />
              <span>{line}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="mx-auto max-w-[1280px] space-y-16 px-4 py-14 sm:px-6 md:py-16 lg:px-8">
        {/* 3. Featured inventory */}
        <section>
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
                Verified builders
              </p>
              <h2 className="mt-1 text-3xl font-extrabold tracking-tight text-[#0F172A]">
                Featured inventory
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-bold text-[#EE2A24] hover:underline"
            >
              <span>View all projects</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
            {data.featured_projects.map((p) => {
              const mv = p.active_mandate_version;
              const stale = p.latest_inventory?.is_stale;
              return (
                <button
                  key={p.project_id}
                  type="button"
                  onClick={() => onSelectProject(p)}
                  className={`group flex flex-col overflow-hidden rounded-3xl border bg-white text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C9971A] hover:shadow-lg ${
                    p.is_new_project ? 'border-[#EE2A24]/45 ring-1 ring-[#EE2A24]/20' : 'border-slate-200'
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                    {p.cover_image_url && (
                      <img
                        src={p.cover_image_url}
                        alt={p.project_name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    )}
                    <NewProjectBannerBadge isNew={p.is_new_project} until={p.new_project_until} variant="card" />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/60 to-transparent" />
                    <span className="absolute bottom-3 left-3 text-xs font-semibold text-white">
                      {p.city} · {humanize(p.category)}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <h3 className="font-display text-base font-bold text-[#0F172A] group-hover:text-[#EE2A24]">
                        {p.project_name}
                      </h3>
                      <p className="mt-1 truncate font-mono text-[11px] text-slate-500">
                        {p.rera_ref}
                      </p>
                    </div>

                    <div className="mt-4 flex items-end justify-between gap-2 border-t border-slate-100 pt-3">
                      {!data.rates_hidden && !p.rates_hidden && mv?.rate_value !== null && mv?.rate_value !== undefined ? (
                        <div>
                          <p className="text-[11px] text-slate-500">
                            Mandate v{mv.version_no || 1}
                          </p>
                          <p className="font-mono text-sm font-bold text-[#8A6A12] tabular-nums">
                            {formatRate(mv.rate_type, mv.rate_value)}
                          </p>
                        </div>
                      ) : (
                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-bold uppercase tracking-wide text-[#EE2A24]">
                            Best commission in the market
                          </p>
                          <p className="flex items-center gap-1 text-xs font-bold text-[#8A6A12]">
                            <Lock className="h-3 w-3 shrink-0" />
                            <span className="truncate">Login to get best deals</span>
                          </p>
                        </div>
                      )}
                      <p
                        className={`shrink-0 text-right text-[11px] font-semibold tabular-nums ${
                          stale ? 'text-amber-700' : 'text-[#047857]'
                        }`}
                      >
                        {p.latest_inventory
                          ? `${p.latest_inventory.available_units} units${stale ? ' · stale' : ''}`
                          : 'No snapshot'}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. From sign-up to payout in four simple steps */}
        <section id="how-it-works" className="scroll-mt-24">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
              How it works
            </p>
            <h2 className="mt-1 text-3xl font-extrabold tracking-tight text-[#0F172A]">
              From sign-up to payout in four simple steps
            </h2>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => {
              const Icon = s.icon;
              return (
                <div
                  key={s.num}
                  className="rounded-3xl border border-slate-200 bg-white p-6 transition-all hover:border-[#C9971A]/70 hover:shadow-md"
                >
                  <div className="flex items-center justify-between">
                    <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#FFF1F0] text-[#EE2A24]">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="font-mono text-xs font-bold text-[#C9971A]">{s.num}</span>
                  </div>
                  <h3 className="mt-4 font-display text-lg font-bold text-[#0F172A]">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{s.text}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 4a. Freelancer Tiers & Rewards (shown when enabled in Master Controls) */}
        {tiersData?.enabled && tiersData.tiers.length > 0 && (
          <section>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
                  Partner rewards program
                </p>
                <h2 className="mt-1 text-3xl font-extrabold tracking-tight text-[#0F172A]">
                  Grow your tier. Unlock tours &amp; cash rewards.
                </h2>
              </div>
              <button
                type="button"
                onClick={() => (isAuthed ? onNavigate('commission') : onOpenAuth())}
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-bold text-[#EE2A24] hover:underline"
              >
                <span>{isAuthed ? 'View tier details' : 'Login to get best deals'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {tiersData.tiers.map((tier) => {
                const isPlatinum = tier.code === 'PLATINUM';
                const isGold = tier.code === 'GOLD';
                const cardStyle = isPlatinum
                  ? 'border-[#C9971A]/50 bg-[#0F172A] text-white'
                  : isGold
                  ? 'border-[#C9971A]/60 bg-[#FFFBF0] text-[#0F172A]'
                  : 'border-slate-200 bg-white text-[#0F172A]';
                return (
                  <div
                    key={tier.code}
                    className={`rounded-3xl border p-6 transition-all hover:shadow-md ${cardStyle}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                          isPlatinum
                            ? 'bg-[#F5D061]/20 text-[#F5D061]'
                            : isGold
                            ? 'bg-[#FEF3C7] text-[#8A6A12]'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Award className="h-3.5 w-3.5" />
                        {tier.name}
                      </span>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          isPlatinum ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {tier.min_bookings}+ booking{tier.min_bookings === 1 ? '' : 's'}
                      </span>
                    </div>

                    {!tiersData.rates_hidden && tier.share_pct ? (
                      <p
                        className={`mt-4 font-mono text-2xl font-extrabold tabular-nums ${
                          isPlatinum ? 'text-[#F5D061]' : 'text-[#8A6A12]'
                        }`}
                      >
                        {tier.share_pct}% share
                      </p>
                    ) : (
                      <div className="mt-4">
                        <p className={`text-xs font-bold uppercase tracking-wide ${isPlatinum ? 'text-[#F5D061]' : 'text-[#EE2A24]'}`}>
                          Best commission in the market
                        </p>
                        <button
                          type="button"
                          onClick={onOpenAuth}
                          className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold underline-offset-2 hover:underline ${
                            isPlatinum ? 'text-slate-200' : 'text-slate-700'
                          }`}
                        >
                          <Lock className="h-3 w-3" />
                          <span>Login to get best deals</span>
                        </button>
                      </div>
                    )}

                    <div
                      className={`mt-4 flex items-start gap-2.5 border-t pt-4 ${
                        isPlatinum ? 'border-white/15' : 'border-slate-200/80'
                      }`}
                    >
                      <Gift className={`mt-0.5 h-4 w-4 shrink-0 ${isPlatinum ? 'text-[#F5D061]' : 'text-[#EE2A24]'}`} />
                      <div>
                        <p className="text-sm font-bold">{tier.reward_title}</p>
                        {tier.reward_details && (
                          <p className={`mt-0.5 text-xs ${isPlatinum ? 'text-slate-300' : 'text-slate-500'}`}>
                            {tier.reward_details}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 4b. Platform stats strip (right above Live Platform Ledger) */}
        <section aria-label="Platform highlights">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { value: String(data.counts.projects), label: 'Live projects' },
              { value: String(data.counts.cities_covered), label: 'Cities covered' },
              { value: String(data.counts.partners), label: 'Freelancers joined' },
              { value: '₹0', label: 'Joining fee' },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-2xl border border-slate-200 bg-white px-6 py-5"
              >
                <p className="font-display text-3xl font-extrabold tracking-tight text-[#0F172A] tabular-nums">
                  {stat.value}
                </p>
                <p className="mt-1 text-sm font-medium text-slate-500">
                  {stat.label}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 5. Standardised, verified and transparent — on every deal (optional, controlled by Master) */}
        {data.show_live_ledger ? (
          <section>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-3xl">
                <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
                  Live platform ledger
                </p>
                <h2 className="mt-1 text-3xl font-extrabold tracking-tight text-[#0F172A]">
                  Standardised, verified and transparent — on every deal.
                </h2>
              </div>
              {data.rates_hidden && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-2 rounded-full bg-[#EE2A24] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Login to get best deals</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-3xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
              <div className="p-6">
                <p className="text-xs font-semibold text-slate-500">Gross Booked Value</p>
                <p className="mt-2 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                  {!data.rates_hidden && data.financials.gross_booked_value !== null
                    ? formatINRCompact(data.financials.gross_booked_value)
                    : 'Login to see'}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {data.counts.bookings} confirmed bookings · distinct from receipt
                </p>
              </div>
              <div className="p-6">
                <p className="text-xs font-semibold text-slate-500">Commission Entitlement</p>
                <p className="mt-2 font-mono text-xl font-bold text-[#8A6A12] tabular-nums">
                  {!data.rates_hidden && data.financials.gross_commission_entitlement !== null
                    ? formatINRCompact(data.financials.gross_commission_entitlement)
                    : 'Best commission'}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {data.rates_hidden ? 'Login to get best deals' : 'Locked mandate snapshots · BigInt 2dp'}
                </p>
              </div>
              <div className="p-6">
                <p className="text-xs font-semibold text-slate-500">Builder Receipts Verified</p>
                <p className="mt-2 font-mono text-2xl font-bold text-[#047857] tabular-nums">
                  {!data.rates_hidden && data.financials.builder_receipts_verified !== null
                    ? formatINRCompact(data.financials.builder_receipts_verified)
                    : 'Login to see'}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  Unique bank UTR matched · funds received
                </p>
              </div>
              <div className="p-6">
                <p className="text-xs font-semibold text-slate-500">Partner Payouts Settled</p>
                <p className="mt-2 font-mono text-2xl font-bold text-[#EE2A24] tabular-nums">
                  {!data.rates_hidden && data.financials.partner_payouts_settled !== null
                    ? formatINRCompact(data.financials.partner_payouts_settled)
                    : 'Login to see'}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  Supports partial payments &amp; retries
                </p>
              </div>
            </div>
          </section>
        ) : isMaster ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-3 text-xs text-slate-600">
            <span>Live Platform Ledger is currently hidden from public visitors.</span>
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="font-semibold text-[#EE2A24] hover:underline"
            >
              Show in Master Controls
            </button>
          </div>
        ) : null}

        {/* 6. This month's top dealmakers */}
        {!hideLeaderboard && (
          <section className="grid items-start gap-8 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
                Monthly leaderboard
              </p>
              <h2 className="text-3xl font-extrabold tracking-tight text-[#0F172A]">
                This month&apos;s top dealmakers
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                Live standings calculated directly from verified bookings and registered leads in the shared DealKarta MERN database.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('leaderboard')}
                className="inline-flex items-center gap-2 rounded-full bg-[#0F172A] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800"
              >
                <span>View full leaderboard</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
            <div className="lg:col-span-7">
              <LeaderboardTable limit={5} compact isAuthed={isAuthed} />
            </div>
          </section>
        )}

        {/* 7. Bottom Conversion CTA: Your network. Our inventory. */}
        <section className="relative overflow-hidden rounded-3xl bg-[#0F172A] px-6 py-12 text-center text-white sm:px-10 md:py-16">
          <div className="pointer-events-none absolute -left-20 -top-20 h-64 w-64 rounded-full bg-[#EE2A24]/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -right-20 h-64 w-64 rounded-full bg-[#C9971A]/25 blur-3xl" />
          <div className="relative mx-auto max-w-2xl space-y-5">
            <h2 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
              Your network.{' '}
              <span className="bg-gradient-to-b from-[#F5D061] via-[#C9971A] to-[#B8860B] bg-clip-text text-transparent">
                Our inventory.
              </span>
            </h2>
            <p className="text-sm text-slate-300 sm:text-base">
              Join DealKarta free to explore verified projects across cities, submit protected leads, and track auditable commissions.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {!isAuthed ? (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="rounded-full bg-[#EE2A24] px-8 py-3 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
                >
                  Join DealKarta Free
                </button>
              ) : !hideDashboard ? (
                <button
                  type="button"
                  onClick={() => onNavigate('dashboard')}
                  className="rounded-full bg-[#EE2A24] px-8 py-3 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
                >
                  Open Dashboard
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('projects')}
                  className="rounded-full bg-[#EE2A24] px-8 py-3 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
                >
                  Explore Projects
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
