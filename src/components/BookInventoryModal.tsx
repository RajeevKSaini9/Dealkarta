import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Copy, ExternalLink, Mail, X } from 'lucide-react';
import { apiFetch, formatINR, formatRate, humanize } from '../lib/api';
import type { MyTierStatus, TiersResponse } from '../types';

export interface BookableInventoryTarget {
  inventory_kind: 'PLOT' | 'UNIT';
  inventory_id: string;
  project_id: string;
  project_name: string;
  project_city: string;
  label: string;
  sublabel: string;
  sale_value: number | null;
  area_sqyd?: number | null;
  commission_rate_type?: 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT' | null;
  commission_rate_value?: string | null;
  tds_pct?: string | null;
}

interface BookInventoryModalProps {
  target: BookableInventoryTarget;
  onClose: () => void;
  onBooked: (result: { customer_email: string; unit_ref: string; email_delivered: boolean }) => void;
}

function estimateGrossCommission(target: BookableInventoryTarget): number {
  const rateVal = Number(target.commission_rate_value || 0);
  if (!Number.isFinite(rateVal) || rateVal <= 0 || !target.commission_rate_type) return 0;
  if (target.commission_rate_type === 'PERCENTAGE') {
    return target.sale_value ? (target.sale_value * rateVal) / 100 : 0;
  }
  if (target.commission_rate_type === 'FIXED' || target.commission_rate_type === 'PER_UNIT') {
    return rateVal;
  }
  if (target.commission_rate_type === 'PER_SQYD') {
    const area = Number(target.area_sqyd || 0);
    return area > 0 ? area * rateVal : 0;
  }
  return 0;
}

export function BookInventoryModal({ target, onClose, onBooked }: BookInventoryModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');

  const [tier, setTier] = useState<MyTierStatus | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [sentState, setSentState] = useState<{
    project_name: string;
    unit_ref: string;
    size_label: string;
    customer_email: string;
    email_delivered: boolean;
    email_mode: 'smtp' | 'preview';
    email_error: string | null;
    consent_url: string | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<TiersResponse>('/api/tiers')
      .then((res) => {
        if (active && res.my_tier) setTier(res.my_tier);
      })
      .catch(() => {
        // Non-blocking preview fetch
      });
    return () => {
      active = false;
    };
  }, []);

  const preview = useMemo(() => {
    const sharePct = Number(tier?.current_share_pct || 85);
    const tdsPct = Number(target.tds_pct || 20);
    const gross = estimateGrossCommission(target);
    const partnerAmt = (gross * sharePct) / 100;
    const netAmt = partnerAmt - (partnerAmt * tdsPct) / 100;
    return {
      sharePct,
      tdsPct,
      gross,
      partnerAmt,
      netAmt,
    };
  }, [target, tier]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        consent_request: {
          project_name: string;
          unit_ref: string;
          size_label: string;
          customer_email: string;
        };
        email_delivered: boolean;
        email_mode: 'smtp' | 'preview';
        email_error: string | null;
        consent_url: string | null;
      }>('/api/partners/book-inventory', {
        method: 'POST',
        body: JSON.stringify({
          inventory_kind: target.inventory_kind,
          inventory_id: target.inventory_id,
          customer_name: customerName.trim(),
          customer_mobile: customerMobile.trim(),
          customer_email: customerEmail.trim(),
        }),
      });
      setSentState({
        project_name: res.consent_request.project_name,
        unit_ref: res.consent_request.unit_ref,
        size_label: res.consent_request.size_label,
        customer_email: res.consent_request.customer_email,
        email_delivered: res.email_delivered,
        email_mode: res.email_mode,
        email_error: res.email_error,
        consent_url: res.consent_url,
      });
      onBooked({
        customer_email: res.consent_request.customer_email,
        unit_ref: res.consent_request.unit_ref,
        email_delivered: res.email_delivered,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send booking consent form.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCopyLink(url: string) {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Book ${target.label}`}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
              {target.inventory_kind === 'PLOT' ? 'Book Plot' : 'Book Unit'}
            </p>
            <h3 className="mt-0.5 text-lg font-bold text-[#0F172A]">
              {target.label} · {target.project_name}
            </h3>
            <p className="text-xs text-slate-500">
              {target.sublabel} · {target.project_city}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[82vh] overflow-y-auto px-5 py-4">
          {sentState ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                <div>
                  <p className="text-sm font-bold text-emerald-900">
                    {sentState.email_delivered
                      ? 'Consent Form Emailed to Customer'
                      : 'Consent Form Ready — Awaiting Customer Confirmation'}
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-800">
                    Sent for <span className="font-semibold">{sentState.customer_email}</span>. This {target.inventory_kind === 'PLOT' ? 'plot' : 'unit'} will remain <span className="font-semibold">Available</span> and will appear in <span className="font-semibold">Booked</span> inventory everywhere (your account, builder, and backend) only after the customer confirms.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Included in Customer Consent Form (Price Hidden)
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-slate-500">Project Name</p>
                    <p className="mt-0.5 font-semibold text-slate-900">{sentState.project_name}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Size</p>
                    <p className="mt-0.5 font-bold text-[#0F766E]">{sentState.size_label}</p>
                  </div>
                </div>
                <p className="mt-2.5 text-[11px] text-slate-500">
                  No price, discount, or commission information is shown to the customer.
                </p>
              </div>

              {sentState.consent_url && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                  <p className="font-semibold">
                    {sentState.email_error
                      ? `Email delivery fallback: ${sentState.email_error}`
                      : 'SMTP email is not configured yet in this environment.'}
                  </p>
                  <p className="mt-1 text-[11px] text-amber-800">
                    Share or open this consent link to verify the customer confirmation step:
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyLink(sentState.consent_url!)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{copiedLink ? 'Copied' : 'Copy Consent Link'}</span>
                    </button>
                    <a
                      href={sentState.consent_url}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-800 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-900"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open Consent Form</span>
                    </a>
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-[#0F766E] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0D625B]"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Partner-only internal earnings preview */}
              <div className="rounded-xl border border-[#C7E6DF] bg-[#F2FAF8] p-3.5">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#0F766E]">
                  Your Projected Earnings Preview (Private — Not Emailed to Client)
                </p>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-slate-600">Project Commission</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                      {target.commission_rate_type && target.commission_rate_value
                        ? formatRate(target.commission_rate_type, target.commission_rate_value)
                        : 'Active mandate required'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-600">Your Level &amp; Share</p>
                    <p className="mt-0.5 text-xs font-bold text-[#8A6A12]">
                      {tier?.current_name ? humanize(tier.current_name) : 'Partner'} · {preview.sharePct}% share
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-600">Projected Income</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#0F766E] tabular-nums">
                      {preview.partnerAmt > 0 ? formatINR(preview.partnerAmt) : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-600">Est. Net (after {preview.tdsPct}% TDS)</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                      {preview.netAmt > 0 ? formatINR(preview.netAmt) : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Client Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Rajesh Verma"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Client Mobile <span className="text-red-500">*</span>
                    </label>
                    <input
                      required
                      minLength={10}
                      maxLength={18}
                      value={customerMobile}
                      onChange={(e) => setCustomerMobile(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Client Email ID <span className="text-red-500">*</span>
                    </label>
                    <input
                      required
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="buyer@example.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                <div>
                  <p className="font-semibold text-slate-900">
                    Customer consent email will be sent automatically
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    The consent form will show only <span className="font-semibold">Project Name</span> and <span className="font-semibold">Size</span> (no price). Once the customer confirms, this {target.inventory_kind === 'PLOT' ? 'plot' : 'unit'} will show as <span className="font-semibold">Booked</span> everywhere.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !target.sale_value || target.sale_value <= 0}
                  className="rounded-lg bg-[#EE2A24] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-50"
                >
                  {submitting ? 'Sending Consent...' : 'Confirm Booking'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
