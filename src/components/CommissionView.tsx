import { useEffect, useState } from 'react';
import { Award, Building, Check, Copy, Gift, Lock, Rocket, Tag, Users, X } from 'lucide-react';
import { apiFetch, formatINR, humanize } from '../lib/api';
import type { ReferralResponse, TiersResponse } from '../types';

interface CommissionViewProps {
  isAuthed: boolean;
  onOpenAuth: () => void;
  onNavigate: (tab: string) => void;
}

const OPTIONS = [
  {
    id: 'builder-direct',
    icon: Building,
    tag: 'Option 1',
    title: 'Builder Direct',
    color: 'bg-[#E0E7FF] text-[#312E81]',
    points: [
      'Commission paid straight by the builder to you',
      'DealKarta negotiates a better rate card than a solo freelancer gets',
      'Best when you have GST & a channel-partner agreement with the builder',
      'DealKarta earns a separate platform fee from the builder — never from you',
    ],
  },
  {
    id: 'via-dealkarta',
    icon: Rocket,
    tag: 'Option 2',
    title: 'Via DealKarta',
    color: 'bg-[#FEE2E2] text-[#7F1D1D]',
    points: [
      'Higher % — DealKarta pools volume and shares the upside with you',
      'Payout released within the days shown on each project',
      'No paperwork with the builder; we invoice & collect for you',
      'Ideal for new freelancers without builder empanelment',
    ],
  },
  {
    id: 'special-price',
    icon: Tag,
    tag: 'Option 3',
    title: 'Freelancer Special Price',
    color: 'bg-[#FEF3C7] text-[#78350F]',
    points: [
      'For plotting & land projects where % commission is rare',
      'Buy at a freelancer rate well below the market rate',
      'Keep the full price spread when your client buys at market rate',
      'Bulk-block pricing negotiated by DealKarta with developers',
    ],
  },
];

const MATRIX = [
  { f: 'Joining fee', a: 'Often ₹ – ₹₹', b: 'Empanelment needed', c: 'Free' },
  { f: 'Commission share', a: 'Dealer keeps a big cut', b: 'Standard rate', c: 'Best in the market' },
  { f: 'Projects you can sell', a: 'Only their tie-ups', b: 'One builder', c: 'All listed builders' },
  { f: 'Dedicated manager', a: 'no', b: 'Sometimes', c: 'yes' },
  { f: 'Live lead tracking', a: 'no', b: 'no', c: 'yes' },
  { f: 'Plot special price', a: 'no', b: 'Rare', c: 'yes' },
];

function MatrixCell({ value }: { value: string }) {
  if (value === 'yes') return <Check className="mx-auto h-5 w-5 text-[#047857]" />;
  if (value === 'no') return <X className="mx-auto h-5 w-5 text-slate-400" />;
  return <>{value}</>;
}

const REWARD_LABELS: Record<string, string> = {
  PERK: 'Perk',
  CASH: 'Cash Reward',
  TOUR: 'Tour Reward',
  TOUR_AND_CASH: 'Tour + Cash',
};

export function CommissionView({ isAuthed, onOpenAuth, onNavigate }: CommissionViewProps) {
  const [tiersData, setTiersData] = useState<TiersResponse | null>(null);
  const [refData, setRefData] = useState<ReferralResponse | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    apiFetch<TiersResponse>('/api/tiers')
      .then(setTiersData)
      .catch(() => setTiersData(null));
    apiFetch<ReferralResponse>('/api/referrals')
      .then(setRefData)
      .catch(() => setRefData(null));
  }, [isAuthed]);

  function copyReferralCode(code: string) {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="space-y-12 py-4">
      <div>
        <p className="text-sm font-bold uppercase tracking-wider text-[#EE2A24]">Commission model</p>
        <h1 className="mt-2 max-w-3xl text-4xl font-extrabold tracking-tight text-[#0F172A] sm:text-5xl">
          You choose how you get paid — on every single lead.
        </h1>
        <p className="mt-4 max-w-2xl text-base text-slate-600 sm:text-lg">
          Every project offers one or more of these options. When you register a lead, DealKarta locks the exact mandate version and route permanently.
        </p>
      </div>

      {!isAuthed && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[#0F172A] p-6 text-white">
          <div>
            <p className="flex items-center gap-2 font-display text-xl font-extrabold">
              <Lock className="h-5 w-5 text-[#F5D061]" /> Best commission in the market
            </p>
            <p className="mt-1 text-sm text-slate-300">
              Exact rates and freelancer prices are unlocked inside the verified partner workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="whitespace-nowrap rounded-full bg-[#EE2A24] px-7 py-3 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
          >
            Login to get best deals
          </button>
        </div>
      )}

      {/* 3 Commission Option Cards */}
      <div className="grid gap-6 lg:grid-cols-3">
        {OPTIONS.map((o) => {
          const Icon = o.icon;
          return (
            <div
              key={o.id}
              className="rounded-3xl border border-slate-200 bg-white p-7 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
            >
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${o.color}`}>
                <Icon className="h-3.5 w-3.5" />
                <span>{o.tag}</span>
              </span>
              <h2 className="mt-4 font-display text-2xl font-bold text-[#0F172A]">{o.title}</h2>
              <ul className="mt-5 space-y-3 text-sm text-slate-600">
                {o.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {/* Freelancer Tier Program (manageable from Master Controls) */}
      {tiersData?.enabled && tiersData.tiers.length > 0 && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
                Freelancer tier program
              </p>
              <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-3xl">
                Unlock higher shares, tours &amp; cash rewards
              </h2>
            </div>
            {tiersData.my_tier && (
              <div className="rounded-2xl border border-[#C9971A]/40 bg-[#FFFBF0] px-4 py-2.5 text-xs text-[#0F172A]">
                <span className="font-bold">Your tier: {tiersData.my_tier.current_name || 'Silver'}</span>
                <span className="mx-2 text-slate-400">·</span>
                <span className="tabular-nums">{tiersData.my_tier.bookings_count} confirmed booking(s)</span>
                {tiersData.my_tier.next_name && (
                  <>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="font-semibold text-[#8A6A12] tabular-nums">
                      {tiersData.my_tier.remaining_bookings} more to {tiersData.my_tier.next_name}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {tiersData.tiers.map((tier) => {
              const isPlatinum = tier.code === 'PLATINUM';
              const isGold = tier.code === 'GOLD';
              const isMine = tiersData.my_tier?.current_code === tier.code;
              const style = isPlatinum
                ? 'bg-[#0F172A] text-white border-[#C9971A]/50'
                : isGold
                ? 'bg-[#FFFBF0] text-[#0F172A] border-[#C9971A]/60'
                : 'bg-white text-[#0F172A] border-slate-200';
              return (
                <div
                  key={tier.code}
                  className={`flex flex-col justify-between rounded-3xl border p-6 ${style} ${
                    isMine ? 'ring-2 ring-[#EE2A24]' : ''
                  }`}
                >
                  <div>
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
                      <div className="mt-5">
                        <p className={`text-[11px] font-semibold uppercase tracking-wide ${isPlatinum ? 'text-slate-400' : 'text-slate-500'}`}>
                          Partner commission share
                        </p>
                        <p className={`mt-1 font-mono text-3xl font-extrabold tabular-nums ${isPlatinum ? 'text-[#F5D061]' : 'text-[#8A6A12]'}`}>
                          {tier.share_pct}%
                        </p>
                      </div>
                    ) : (
                      <div className="mt-5">
                        <p className={`text-xs font-bold uppercase tracking-wide ${isPlatinum ? 'text-[#F5D061]' : 'text-[#EE2A24]'}`}>
                          Best commission in the market
                        </p>
                        <button
                          type="button"
                          onClick={onOpenAuth}
                          className={`mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold underline-offset-2 hover:underline ${
                            isPlatinum ? 'text-slate-200' : 'text-slate-700'
                          }`}
                        >
                          <Lock className="h-3.5 w-3.5" />
                          <span>Login to get best deals</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div
                    className={`mt-6 border-t pt-4 ${
                      isPlatinum ? 'border-white/15' : 'border-slate-200/80'
                    }`}
                  >
                    <p
                      className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider ${
                        isPlatinum ? 'text-[#F5D061]' : 'text-[#EE2A24]'
                      }`}
                    >
                      <Gift className="h-3 w-3" />
                      <span>{REWARD_LABELS[tier.reward_type] || humanize(tier.reward_type)}</span>
                    </p>
                    <p className="mt-1 text-sm font-bold">{tier.reward_title}</p>
                    {tier.reward_details && (
                      <p className={`mt-1 text-xs leading-relaxed ${isPlatinum ? 'text-slate-300' : 'text-slate-600'}`}>
                        {tier.reward_details}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Partner Referral Reward Program (controlled by Master) */}
      {refData?.enabled && refData.program && (
        <section className="flex flex-wrap items-center justify-between gap-6 rounded-3xl border border-[#C9971A]/40 bg-[#FFFBF0] p-7">
          <div className="max-w-xl space-y-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
              <Users className="h-3.5 w-3.5" />
              <span>Partner referral program</span>
            </p>
            <h2 className="font-display text-2xl font-extrabold text-[#0F172A]">
              {refData.program.reward_title}
            </h2>
            {refData.program.reward_details && (
              <p className="text-sm leading-relaxed text-slate-600">
                {refData.program.reward_details}
              </p>
            )}
            {!refData.rates_hidden && refData.program.reward_amount && refData.program.reward_type === 'CASH' && (
              <p className="pt-1 font-mono text-lg font-extrabold text-[#8A6A12] tabular-nums">
                {formatINR(refData.program.reward_amount)} per qualifying referral
              </p>
            )}
          </div>

          {refData.my_referral ? (
            <div className="w-full max-w-xs space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Your personal referral code
              </p>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                <span className="font-mono text-base font-extrabold tracking-wider text-[#0F172A]">
                  {refData.my_referral.referral_code}
                </span>
                <button
                  type="button"
                  onClick={() => copyReferralCode(refData.my_referral!.referral_code)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                >
                  <Copy className="h-3 w-3" />
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="text-xs text-slate-600 tabular-nums">
                {refData.my_referral.referrals_count} partner{refData.my_referral.referrals_count === 1 ? '' : 's'} joined via your code
              </p>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-[#EE2A24] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#C81E19]"
            >
              <Lock className="h-4 w-4" />
              <span>Login to get referral code</span>
            </button>
          )}
        </section>
      )}

      {/* Comparison Matrix */}
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-5">
          <h2 className="font-display text-xl font-bold text-[#0F172A]">Why freelancers choose DealKarta™</h2>
          <p className="mt-1 text-sm text-slate-600">
            Side-by-side comparison against traditional local dealers and single-builder tie-ups.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-6 py-3.5 font-semibold">Feature</th>
                <th className="px-6 py-3.5 text-center font-semibold">Local Dealer</th>
                <th className="px-6 py-3.5 text-center font-semibold">Single Builder</th>
                <th className="bg-[#FFF1F0] px-6 py-3.5 text-center font-bold text-[#EE2A24]">DealKarta™</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MATRIX.map((row) => (
                <tr key={row.f}>
                  <td className="px-6 py-3.5 font-semibold text-[#0F172A]">{row.f}</td>
                  <td className="px-6 py-3.5 text-center text-slate-600">
                    <MatrixCell value={row.a} />
                  </td>
                  <td className="px-6 py-3.5 text-center text-slate-600">
                    <MatrixCell value={row.b} />
                  </td>
                  <td className="bg-[#FFF1F0]/50 px-6 py-3.5 text-center font-semibold text-[#0F172A]">
                    <MatrixCell value={row.c} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6">
        <div>
          <h3 className="font-display text-lg font-bold text-[#0F172A]">Want to inspect the calculation engine?</h3>
          <p className="text-sm text-slate-600">
            Every booking uses BigInt fixed-point decimal math locked to the lead's exact mandate version.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="rounded-full bg-[#0F172A] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
        >
          Browse Active Mandates
        </button>
      </div>
    </div>
  );
}
