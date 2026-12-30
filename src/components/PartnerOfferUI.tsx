import { useState } from 'react';
import { ArrowRight, CalendarClock, ChevronLeft, ChevronRight, Gift, X } from 'lucide-react';
import { formatDate } from '../lib/api';
import type { PartnerOffer, PartnerOfferCtaTarget, PartnerOfferTheme } from '../types';

export const OFFER_THEME_STYLES: Record<
  PartnerOfferTheme,
  {
    bannerBg: string;
    bannerBorder: string;
    badgeBg: string;
    badgeText: string;
    highlightBg: string;
    highlightText: string;
    modalHeader: string;
    modalAccentText: string;
    ctaBg: string;
    ctaText: string;
  }
> = {
  GOLD: {
    bannerBg: 'bg-gradient-to-r from-[#FFFBEB] via-[#FEF3C7] to-[#FFFBEB]',
    bannerBorder: 'border-amber-300',
    badgeBg: 'bg-amber-900',
    badgeText: 'text-amber-50',
    highlightBg: 'bg-white/80 border-amber-300',
    highlightText: 'text-amber-900',
    modalHeader: 'bg-gradient-to-br from-[#78350F] via-[#B45309] to-[#D97706]',
    modalAccentText: 'text-[#FDE68A]',
    ctaBg: 'bg-[#0F172A] hover:bg-slate-800',
    ctaText: 'text-white',
  },
  RED: {
    bannerBg: 'bg-gradient-to-r from-[#FFF1F0] via-[#FFE4E2] to-[#FFF1F0]',
    bannerBorder: 'border-red-200',
    badgeBg: 'bg-[#EE2A24]',
    badgeText: 'text-white',
    highlightBg: 'bg-white/90 border-red-200',
    highlightText: 'text-[#C81E19]',
    modalHeader: 'bg-gradient-to-br from-[#991B1B] via-[#C81E19] to-[#EE2A24]',
    modalAccentText: 'text-[#FECACA]',
    ctaBg: 'bg-[#EE2A24] hover:bg-[#C81E19]',
    ctaText: 'text-white',
  },
  TEAL: {
    bannerBg: 'bg-gradient-to-r from-[#F0FDFA] via-[#CCFBF1] to-[#F0FDFA]',
    bannerBorder: 'border-teal-300',
    badgeBg: 'bg-[#0F766E]',
    badgeText: 'text-white',
    highlightBg: 'bg-white/90 border-teal-200',
    highlightText: 'text-[#0F766E]',
    modalHeader: 'bg-gradient-to-br from-[#134E4A] via-[#0F766E] to-[#0D9488]',
    modalAccentText: 'text-[#99F6E4]',
    ctaBg: 'bg-[#0F766E] hover:bg-[#115E59]',
    ctaText: 'text-white',
  },
  NAVY: {
    bannerBg: 'bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#0F172A]',
    bannerBorder: 'border-slate-700',
    badgeBg: 'bg-[#F5D061]',
    badgeText: 'text-[#0F172A]',
    highlightBg: 'bg-white/10 border-white/20',
    highlightText: 'text-[#F5D061]',
    modalHeader: 'bg-gradient-to-br from-[#020617] via-[#0F172A] to-[#1E293B]',
    modalAccentText: 'text-[#F5D061]',
    ctaBg: 'bg-[#EE2A24] hover:bg-[#C81E19]',
    ctaText: 'text-white',
  },
};

export const CTA_TARGET_TAB_MAP: Record<Exclude<PartnerOfferCtaTarget, 'NONE'>, string> = {
  PROJECTS: 'projects',
  COMMISSION: 'commission',
  MYSALE: 'mysale',
  LEADERBOARD: 'leaderboard',
  ACCOUNT: 'account',
};

interface PartnerOfferBannerProps {
  offers: PartnerOffer[];
  onNavigateTarget: (target: PartnerOfferCtaTarget) => void;
  onHideForSession: (offerId: string) => void;
}

export function PartnerOfferBanner({
  offers,
  onNavigateTarget,
  onHideForSession,
}: PartnerOfferBannerProps) {
  const [index, setIndex] = useState(0);
  if (!offers.length) return null;

  const safeIdx = index % offers.length;
  const offer = offers[safeIdx];
  const style = OFFER_THEME_STYLES[offer.theme] || OFFER_THEME_STYLES.GOLD;
  const isDark = offer.theme === 'NAVY';

  return (
    <div
      className={`mx-auto mt-4 w-full max-w-[1280px] px-4 sm:px-6 lg:px-8`}
    >
      <div
        className={`relative flex flex-col gap-3 rounded-2xl border px-4 py-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between ${style.bannerBg} ${style.bannerBorder}`}
      >
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${style.badgeBg} ${style.badgeText}`}
          >
            <Gift className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${style.badgeBg} ${style.badgeText}`}
              >
                {offer.badge_label || 'Special Scheme'}
              </span>
              {offer.highlight_value && (
                <span
                  className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-extrabold ${style.highlightBg} ${style.highlightText}`}
                >
                  {offer.highlight_value}
                </span>
              )}
              {offer.valid_until && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                    isDark ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  <CalendarClock className="h-3 w-3" />
                  <span>Valid till {formatDate(offer.valid_until)}</span>
                </span>
              )}
            </div>
            <p className={`mt-1 text-sm font-bold leading-snug ${isDark ? 'text-white' : 'text-[#0F172A]'}`}>
              {offer.title}
            </p>
            {offer.message && (
              <p className={`mt-0.5 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                {offer.message}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2">
          {offers.length > 1 && (
            <div className={`flex items-center gap-1 rounded-lg px-1.5 py-1 ${isDark ? 'bg-white/10 text-white' : 'bg-white/70 text-slate-700'}`}>
              <button
                type="button"
                onClick={() => setIndex((i) => (i - 1 + offers.length) % offers.length)}
                aria-label="Previous offer"
                className="rounded p-0.5 hover:bg-black/10"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono text-[10px] font-bold tabular-nums">
                {safeIdx + 1}/{offers.length}
              </span>
              <button
                type="button"
                onClick={() => setIndex((i) => (i + 1) % offers.length)}
                aria-label="Next offer"
                className="rounded p-0.5 hover:bg-black/10"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {offer.cta_target !== 'NONE' && offer.cta_label && (
            <button
              type="button"
              onClick={() => onNavigateTarget(offer.cta_target)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${style.ctaBg} ${style.ctaText}`}
            >
              <span>{offer.cta_label}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onHideForSession(offer.offer_id)}
            aria-label="Hide offer banner"
            className={`rounded-lg p-1.5 transition-colors ${
              isDark
                ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                : 'text-slate-500 hover:bg-black/5 hover:text-slate-900'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

interface PartnerOfferModalProps {
  offers: PartnerOffer[];
  busyId: string | null;
  onDismiss: (offerId: string, navigateTarget?: PartnerOfferCtaTarget) => void;
}

export function PartnerOfferModal({ offers, busyId, onDismiss }: PartnerOfferModalProps) {
  if (!offers.length) return null;
  const offer = offers[0];
  const remaining = offers.length - 1;
  const isBusy = busyId === offer.offer_id;
  const style = OFFER_THEME_STYLES[offer.theme] || OFFER_THEME_STYLES.GOLD;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="partner-offer-modal-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className={`relative px-6 py-6 text-white ${style.modalHeader}`}>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onDismiss(offer.offer_id)}
            aria-label="Close offer notification"
            className="absolute right-4 top-4 rounded-full bg-black/25 p-1.5 text-white/85 transition-colors hover:bg-black/45 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15">
            <Gift className={`h-6 w-6 ${style.modalAccentText}`} />
          </div>

          <p className={`mt-3 text-[11px] font-bold uppercase tracking-wider ${style.modalAccentText}`}>
            {offer.badge_label || 'Special Partner Scheme'}
          </p>

          <h2 id="partner-offer-modal-title" className="mt-1 text-xl font-extrabold leading-snug">
            {offer.title}
          </h2>

          {offer.highlight_value && (
            <div className="mt-3 inline-flex items-center rounded-xl bg-white/15 px-3 py-1.5 font-mono text-sm font-extrabold text-white">
              {offer.highlight_value}
            </div>
          )}
        </div>

        <div className="space-y-4 p-6">
          <p className="text-sm leading-relaxed text-slate-700">{offer.message}</p>

          {offer.valid_until && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              <CalendarClock className="h-4 w-4 shrink-0 text-slate-500" />
              <span>
                Scheme valid until <span className="font-bold text-slate-900">{formatDate(offer.valid_until)}</span>
              </span>
            </div>
          )}

          {remaining > 0 && (
            <p className="text-center text-[11px] font-medium text-slate-500">
              {remaining} more partner offer{remaining === 1 ? '' : 's'} available.
            </p>
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            {offer.cta_target !== 'NONE' && offer.cta_label && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onDismiss(offer.offer_id, offer.cta_target)}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors disabled:opacity-50 ${style.ctaBg} ${style.ctaText}`}
              >
                <span>{offer.cta_label}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onDismiss(offer.offer_id)}
              className={`rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 ${
                offer.cta_target !== 'NONE' && offer.cta_label ? '' : 'flex-1'
              }`}
            >
              {isBusy ? 'Saving...' : 'Got it'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
