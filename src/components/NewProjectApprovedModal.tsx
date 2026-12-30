import { ArrowRight, Building2, CalendarCheck, MapPin, ShieldCheck, Sparkles, X } from 'lucide-react';
import { formatDate, formatINR, humanize } from '../lib/api';
import type { NewProjectAlert } from '../types';

interface NewProjectApprovedModalProps {
  alerts: NewProjectAlert[];
  busyId: string | null;
  onDismiss: (projectId: string) => void;
  onExploreProject: (projectId: string) => void;
}

function formatCommissionLabel(alert: NewProjectAlert): string | null {
  if (!alert.commission_rate_type || !alert.commission_rate_value) return null;
  const val = Number(alert.commission_rate_value);
  if (!Number.isFinite(val) || val <= 0) return null;
  if (alert.commission_rate_type === 'PERCENTAGE') return `${val}%`;
  if (alert.commission_rate_type === 'PER_SQYD') return `${formatINR(alert.commission_rate_value)} / sq yd`;
  if (alert.commission_rate_type === 'PER_UNIT') return `${formatINR(alert.commission_rate_value)} / unit`;
  if (alert.commission_rate_type === 'FIXED') return formatINR(alert.commission_rate_value);
  return `${val}`;
}

export function NewProjectApprovedModal({
  alerts,
  busyId,
  onDismiss,
  onExploreProject,
}: NewProjectApprovedModalProps) {
  if (!alerts.length) return null;
  const alert = alerts[0];
  const remainingCount = alerts.length - 1;
  const isBusy = busyId === alert.project_id;
  const commissionLabel = formatCommissionLabel(alert);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-launch-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Top Hero Image / Header */}
        <div className="relative h-40 w-full overflow-hidden bg-[#0F172A]">
          {alert.cover_image_url ? (
            <img
              src={alert.cover_image_url}
              alt={alert.project_name}
              className="h-full w-full object-cover opacity-85"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A] via-[#0F172A]/60 to-[#0F172A]/25" />

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onDismiss(alert.project_id)}
            aria-label="Close new project notification"
            className="absolute right-4 top-4 rounded-full bg-black/35 p-1.5 text-white/90 transition-colors hover:bg-black/55 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="absolute bottom-4 left-5 right-5 text-white">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EE2A24] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              <Sparkles className="h-3 w-3" />
              <span>New Project Approved &amp; Live</span>
            </div>
            <h2 id="new-project-launch-title" className="mt-2 truncate text-xl font-extrabold leading-tight">
              {alert.project_name}
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-200">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-white/80" />
              <span className="truncate">{alert.builder_name}</span>
            </p>
          </div>
        </div>

        {/* Basic Project Details */}
        <div className="space-y-4 p-6">
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <MapPin className="h-3 w-3" />
                <span>Location</span>
              </p>
              <p className="mt-1 font-bold text-[#0F172A]">{alert.city || 'India'}</p>
              {alert.address && (
                <p className="mt-0.5 truncate text-[11px] text-slate-500" title={alert.address}>
                  {alert.address}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Category
              </p>
              <p className="mt-1 font-bold text-[#0F172A]">{humanize(alert.category)}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {alert.available_units > 0
                  ? `${alert.available_units} unit${alert.available_units === 1 ? '' : 's'} open`
                  : 'Inventory updating'}
              </p>
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs">
            {alert.rera_ref && (
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>RERA Ref</span>
                </span>
                <span className="truncate font-mono text-[11px] font-semibold text-slate-900">
                  {alert.rera_ref}
                </span>
              </div>
            )}

            {alert.category === 'PLOTS' && alert.price_per_sqyd && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500">MRP Rate</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatINR(alert.price_per_sqyd)} / sq yd
                </span>
              </div>
            )}

            {commissionLabel && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500">Active Mandate</span>
                <span className="font-mono font-bold text-[#0F766E] tabular-nums">
                  {commissionLabel}
                  {alert.partner_share_pct ? ` · ${Number(alert.partner_share_pct)}% share` : ''}
                </span>
              </div>
            )}

            {alert.protection_days && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500">Lead Protection</span>
                <span className="font-semibold text-slate-900">{alert.protection_days} days</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2">
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <CalendarCheck className="h-3.5 w-3.5 text-slate-400" />
                <span>Approved Live</span>
              </span>
              <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                {formatDate(alert.approved_at)}
              </span>
            </div>
          </div>

          {alert.summary && (
            <p className="line-clamp-2 text-xs leading-relaxed text-slate-600">{alert.summary}</p>
          )}

          {remainingCount > 0 && (
            <p className="text-center text-[11px] font-medium text-slate-500">
              {remainingCount} more newly approved project{remainingCount === 1 ? '' : 's'} waiting.
            </p>
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onExploreProject(alert.project_id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#EE2A24] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-50"
            >
              <span>Explore Project</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onDismiss(alert.project_id)}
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
