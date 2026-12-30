import { ArrowRight, PartyPopper, X } from 'lucide-react';
import { formatDate, formatINR } from '../lib/api';
import type { CommissionReleaseAlert } from '../types';

interface CommissionReleaseModalProps {
  alerts: CommissionReleaseAlert[];
  busyId: string | null;
  onDismiss: (bookingId: string) => void;
  onViewBookings: (bookingId: string) => void;
}

export function CommissionReleaseModal({
  alerts,
  busyId,
  onDismiss,
  onViewBookings,
}: CommissionReleaseModalProps) {
  if (!alerts.length) return null;
  const alert = alerts[0];
  const remainingCount = alerts.length - 1;
  const isBusy = busyId === alert.booking_id;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="commission-release-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-2xl">
        <div className="relative bg-[#0F766E] px-6 py-5 text-white">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onDismiss(alert.booking_id)}
            aria-label="Close commission release notification"
            className="absolute right-4 top-4 rounded-full p-1.5 text-white/80 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 text-[#F5D061]">
            <PartyPopper className="h-6 w-6" />
          </div>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-wider text-[#F5D061]">
            Commission Release Milestone Reached
          </p>
          <h2 id="commission-release-title" className="mt-1 text-xl font-extrabold leading-snug">
            Your commission is ready for release!
          </h2>
        </div>

        <div className="space-y-4 p-6">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-[#0F172A]">{alert.project_name}</p>
                <p className="mt-0.5 text-slate-600">
                  {alert.unit_ref} · {alert.project_city}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                {alert.client_paid_pct}% Paid
              </span>
            </div>

            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-600">
                <span>Client payment received</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatINR(alert.client_paid_amount)} / {formatINR(alert.sale_value)}
                </span>
              </div>
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-[#0F766E] transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, alert.client_paid_pct))}%` }}
                />
                <span
                  className="absolute top-0 h-full w-0.5 bg-[#EE2A24]"
                  style={{ left: `${Math.min(100, Math.max(1, alert.commission_release_pct))}%` }}
                  title={`Release threshold: ${alert.commission_release_pct}%`}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Release threshold: <span className="font-semibold text-slate-700">{alert.commission_release_pct}%</span> · Reached {formatDate(alert.reached_at)} · Client: {alert.customer_name}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-[#C7E6DF] bg-[#F2FAF8] p-3.5">
              <p className="text-[11px] font-semibold text-[#0F766E]">Partner Earnings</p>
              <p className="mt-1 font-mono text-base font-extrabold text-[#0F172A] tabular-nums">
                {formatINR(alert.partner_amount)}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-600">
                {alert.applied_tier_name ? `${alert.applied_tier_name} · ` : ''}
                {alert.applied_partner_share_pct}% share
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-semibold text-slate-600">Est. Net After TDS</p>
              <p className="mt-1 font-mono text-base font-extrabold text-emerald-800 tabular-nums">
                {formatINR(alert.net_partner_payable)}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-500">Ref {alert.booking_ref}</p>
            </div>
          </div>

          {remainingCount > 0 && (
            <p className="text-center text-[11px] font-medium text-slate-500">
              {remainingCount} more booking{remainingCount === 1 ? '' : 's'} reached commission release.
            </p>
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onViewBookings(alert.booking_id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#EE2A24] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-50"
            >
              <span>View My Bookings</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onDismiss(alert.booking_id)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              {isBusy ? 'Saving...' : 'Got it'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
