import { useEffect, useState } from 'react';
import { Award, Crown, Gift, Lock, Trophy } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { TiersResponse } from '../types';

interface LeaderboardRow {
  rank: number;
  partner_id: string;
  first_name: string;
  city: string;
  region: string;
  bookings: number;
  leads: number;
  tier_code?: string | null;
  tier_name?: string | null;
  tier_share_pct?: string | null;
}

interface LeaderboardResponse {
  month: string;
  tier_program_enabled?: boolean;
  rates_hidden?: boolean;
  available_regions?: string[];
  rows: LeaderboardRow[];
}

const PODIUM = [
  'bg-[#C9971A] text-[#0F172A]',
  'bg-slate-300 text-[#0F172A]',
  'bg-[#D97706] text-white',
];

const TIER_STYLES: Record<string, string> = {
  PLATINUM: 'bg-[#0F172A] text-[#F5D061]',
  GOLD: 'bg-[#FEF3C7] text-[#8A6A12]',
  SILVER: 'bg-slate-100 text-slate-700',
};

export function LeaderboardTable({
  region = '',
  limit = 10,
  compact = false,
  isAuthed = false,
}: {
  region?: string;
  limit?: number;
  compact?: boolean;
  isAuthed?: boolean;
}) {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = region ? `?region=${encodeURIComponent(region)}` : '';
    apiFetch<LeaderboardResponse>(`/api/leaderboard${qs}`)
      .then(setData)
      .catch(() => setData({ month: 'This month', rows: [] }))
      .finally(() => setLoading(false));
  }, [region, isAuthed]);

  const rows = (data?.rows ?? []).slice(0, limit);

  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between bg-[#0F172A] px-5 py-4 text-white">
        <p className="flex items-center gap-2 font-display font-bold">
          <Trophy className="h-5 w-5 text-[#F5D061]" />
          <span>Top freelancers</span>
        </p>
        <span className="text-xs font-semibold text-slate-300">
          {data?.month ?? 'This month'}
        </span>
      </div>

      <ul className="divide-y divide-slate-100">
        {loading && <li className="h-24 animate-pulse bg-slate-50" />}
        {!loading &&
          rows.map((r) => (
            <li
              key={r.partner_id}
              className={`flex items-center gap-4 px-5 ${compact ? 'py-3' : 'py-4'}`}
            >
              <span
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full font-display font-extrabold ${
                  PODIUM[r.rank - 1] ?? 'bg-slate-100 text-slate-600'
                }`}
              >
                {r.rank === 1 ? <Crown className="h-4 w-4" /> : r.rank}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-bold text-[#0F172A]">{r.first_name}</p>
                  {data?.tier_program_enabled && r.tier_name && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        TIER_STYLES[r.tier_code || 'SILVER'] || TIER_STYLES.SILVER
                      }`}
                    >
                      <Award className="h-2.5 w-2.5" />
                      {r.tier_name}
                      {!data.rates_hidden && r.tier_share_pct ? ` · ${r.tier_share_pct}%` : ''}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">{r.city || 'India'}</p>
              </div>
              <div className="text-right">
                <p className="font-display text-lg font-extrabold text-[#EE2A24] tabular-nums">
                  {r.bookings}
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  booking{r.bookings === 1 ? '' : 's'} · {r.leads} lead{r.leads === 1 ? '' : 's'}
                </p>
              </div>
            </li>
          ))}
        {!loading && rows.length === 0 && (
          <li className="px-5 py-10 text-center text-sm text-slate-500">
            The race for {data?.month ?? 'this month'} has just begun — your name could be first.
          </li>
        )}
      </ul>
    </div>
  );
}

export function LeaderboardView({
  isAuthed,
  onOpenAuth,
  onNavigate,
}: {
  isAuthed: boolean;
  onOpenAuth: () => void;
  onNavigate: (tab: string) => void;
}) {
  const [region, setRegion] = useState('');
  const [regions, setRegions] = useState<string[]>([]);
  const [tiersData, setTiersData] = useState<TiersResponse | null>(null);

  useEffect(() => {
    apiFetch<TiersResponse>('/api/tiers')
      .then(setTiersData)
      .catch(() => setTiersData(null));
    apiFetch<LeaderboardResponse>('/api/leaderboard')
      .then((res) => setRegions(res.available_regions || []))
      .catch(() => setRegions([]));
  }, [isAuthed]);

  return (
    <div className="space-y-8 py-4">
      <div>
        <p className="text-sm font-bold uppercase tracking-wider text-[#EE2A24]">Monthly leaderboard</p>
        <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-[#0F172A] sm:text-5xl">
          The DealKarta champions
        </h1>
        <p className="mt-3 max-w-2xl text-slate-600">
          Ranked by bookings closed this month, then by leads registered. Powered live by the shared DealKarta MERN database.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {[['', 'All markets'], ...regions.map((r) => [r, r])].map(([val, label]) => (
          <button
            key={label}
            type="button"
            onClick={() => setRegion(val)}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
              region === val
                ? 'bg-[#EE2A24] text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:text-[#EE2A24]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <LeaderboardTable region={region} limit={25} isAuthed={isAuthed} />
        </div>

        <aside className="space-y-5 lg:col-span-4">
          {tiersData?.enabled && tiersData.tiers.length > 0 && (
            <div className="rounded-3xl border border-slate-200 bg-white p-6">
              <p className="flex items-center gap-2 font-display text-lg font-extrabold text-[#0F172A]">
                <Gift className="h-5 w-5 text-[#EE2A24]" />
                <span>Tier rewards</span>
              </p>

              {tiersData.my_tier && (
                <div className="mt-4 rounded-2xl bg-[#0F172A] p-4 text-white">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#F5D061]">
                    Your current tier
                  </p>
                  <p className="mt-1 font-display text-xl font-extrabold">
                    {tiersData.my_tier.current_name || 'Silver'}
                    {tiersData.my_tier.current_share_pct && (
                      <span className="ml-2 font-mono text-sm font-bold text-[#F5D061]">
                        {tiersData.my_tier.current_share_pct}% share
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-slate-300 tabular-nums">
                    {tiersData.my_tier.bookings_count} confirmed booking(s)
                    {tiersData.my_tier.next_name
                      ? ` · ${tiersData.my_tier.remaining_bookings} more to unlock ${tiersData.my_tier.next_name}`
                      : ' · Top tier unlocked'}
                  </p>
                </div>
              )}

              <ul className="mt-4 divide-y divide-slate-100 text-xs">
                {tiersData.tiers.map((t) => (
                  <li key={t.code} className="py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0F172A]">
                        {t.name}
                        <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500">
                          ({t.min_bookings}+ bookings)
                        </span>
                      </span>
                      {!tiersData.rates_hidden && t.share_pct ? (
                        <span className="font-mono font-bold text-[#8A6A12] tabular-nums">
                          {t.share_pct}%
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#EE2A24]">
                          <Lock className="h-2.5 w-2.5" />
                          Best rate
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-slate-600">{t.reward_title}</p>
                  </li>
                ))}
              </ul>

              {tiersData.rates_hidden && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="mt-4 w-full rounded-full bg-[#0F172A] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800"
                >
                  Login to get best deals
                </button>
              )}
            </div>
          )}

          <div className="rounded-3xl border border-[#C9971A]/30 bg-[#FFF4E5] p-6">
            <p className="font-display text-lg font-extrabold text-[#0F172A]">Climb the ranks</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">
              Every protected lead you submit and every confirmed booking automatically advances your monthly ranking.
            </p>
            <button
              type="button"
              onClick={() => (isAuthed ? onNavigate('leads') : onOpenAuth())}
              className="mt-5 w-full rounded-full bg-[#EE2A24] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
            >
              {isAuthed ? 'Register a Lead' : 'Join DealKarta Free'}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
