import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { BrandLockup } from './BrandLogo';
import { apiFetch, formatDate } from '../lib/api';
import type { PublicBookingConsent } from '../types';

interface ConsentConfirmViewProps {
  token: string;
  onExit: () => void;
}

/**
 * Public customer consent form.
 * Strictly displays ONLY Project Name, Unit/Plot, and Size.
 * Price, discounts, and commissions are intentionally excluded.
 */
export function ConsentConfirmView({ token, onExit }: ConsentConfirmViewProps) {
  const [consent, setConsent] = useState<PublicBookingConsent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [submitting, setSubmitting] = useState<'confirm' | 'decline' | null>(null);
  const [confirmedRef, setConfirmedRef] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiFetch<PublicBookingConsent>(`/api/booking-consents/${encodeURIComponent(token)}`)
      .then((res) => {
        if (active) {
          setConsent(res);
          if (res.booking_ref) setConfirmedRef(res.booking_ref);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Invalid consent link.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleConfirm() {
    if (!agreed) {
      setError('Please tick the confirmation box to proceed.');
      return;
    }
    setSubmitting('confirm');
    setError('');
    try {
      const res = await apiFetch<{
        confirmed: boolean;
        booking_ref: string;
        confirmed_at: string;
      }>(`/api/booking-consents/${encodeURIComponent(token)}/confirm`, {
        method: 'POST',
      });
      setConfirmedRef(res.booking_ref);
      setConsent((prev) =>
        prev
          ? {
              ...prev,
              status: 'CONFIRMED',
              booking_ref: res.booking_ref,
              confirmed_at: res.confirmed_at,
            }
          : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm booking consent.');
    } finally {
      setSubmitting(null);
    }
  }

  async function handleDecline() {
    setSubmitting('decline');
    setError('');
    try {
      const res = await apiFetch<{ declined: boolean; declined_at: string }>(
        `/api/booking-consents/${encodeURIComponent(token)}/decline`,
        { method: 'POST' }
      );
      setConsent((prev) =>
        prev
          ? {
              ...prev,
              status: 'DECLINED',
              declined_at: res.declined_at,
            }
          : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to decline booking consent.');
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFB] text-[#111827]">
      <header className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex h-[74px] max-w-[960px] items-center justify-between px-4 sm:px-6">
          <BrandLockup onClick={onExit} />
          <button
            type="button"
            onClick={onExit}
            className="rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#EE2A24] hover:text-[#EE2A24]"
          >
            Back to DealKarta
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[600px] flex-1 items-center px-4 py-10 sm:px-6">
        <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="bg-[#0F172A] px-6 py-5 text-white">
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#FCA5A5]">
              Customer Booking Consent Form
            </p>
            <h1 className="mt-1 text-xl font-bold">
              Confirm Your Property Selection
            </h1>
          </div>

          <div className="p-6">
            {loading ? (
              <div className="space-y-3">
                <div className="h-5 w-2/3 animate-pulse rounded bg-slate-100" />
                <div className="h-28 animate-pulse rounded-xl bg-slate-100" />
                <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
              </div>
            ) : !consent ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error || 'This consent link is invalid or expired.'}</span>
                </div>
                <button
                  type="button"
                  onClick={onExit}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
                >
                  Go to Home
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-sm text-slate-700">
                  Hello <span className="font-bold text-[#0F172A]">{consent.customer_name}</span>, please verify the property details below and confirm your consent to complete the booking.
                </p>

                {/* Consent details: strictly Project Name, Unit/Plot, and Size (NO price!) */}
                <dl className="overflow-hidden rounded-xl border border-[#C7E6DF] bg-[#F2FAF8]">
                  <div className="flex items-center justify-between gap-4 border-b border-[#D9EFEA] px-4 py-3.5">
                    <dt className="text-xs font-medium text-slate-600">Project Name</dt>
                    <dd className="text-right text-sm font-bold text-[#0F172A]">
                      {consent.project_name}
                      {consent.project_city ? (
                        <span className="ml-1.5 text-xs font-normal text-slate-500">
                          · {consent.project_city}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-b border-[#D9EFEA] px-4 py-3.5">
                    <dt className="text-xs font-medium text-slate-600">Unit / Plot</dt>
                    <dd className="text-right text-sm font-semibold text-[#0F172A]">
                      {consent.unit_ref}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <dt className="text-xs font-medium text-slate-600">Size</dt>
                    <dd className="text-right text-sm font-bold text-[#0F766E]">
                      {consent.size_label}
                    </dd>
                  </div>
                </dl>

                {error && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                    {error}
                  </div>
                )}

                {consent.status === 'CONFIRMED' ? (
                  <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                      <div>
                        <p className="text-sm font-bold text-emerald-900">
                          Consent Confirmed — Property Booked
                        </p>
                        <p className="mt-1 text-xs text-emerald-800">
                          Thank you! Your booking is now confirmed
                          {confirmedRef ? (
                            <>
                              {' '}
                              with reference{' '}
                              <span className="font-mono font-bold">{confirmedRef}</span>
                            </>
                          ) : null}
                          . Our team will proceed with further documentation.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : consent.status === 'DECLINED' ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                    <p className="font-bold text-slate-900">Booking Consent Declined</p>
                    <p className="mt-1">
                      You declined this booking request. No booking was created and the property remains available.
                    </p>
                  </div>
                ) : consent.status === 'EXPIRED' ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                    <p className="font-bold">Consent Link Expired</p>
                    <p className="mt-1">
                      This consent link has expired. Please ask your DealKarta partner to send a fresh consent email.
                    </p>
                  </div>
                ) : !consent.inventory_available ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                    <p className="font-bold">Property No Longer Available</p>
                    <p className="mt-1">
                      This unit or plot has already been booked or updated. Please contact your partner for alternatives.
                    </p>
                  </div>
                ) : (
                  <>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={agreed}
                        onChange={(e) => setAgreed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#0F766E]"
                      />
                      <span>
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                          I confirm my consent to book this property
                        </span>
                        <span className="mt-1 block text-[11px] text-slate-600">
                          I confirm the project name and size listed above and authorise DealKarta to proceed with marking this unit/plot as booked under my name. Commercial pricing and any applicable discounts are handled separately with the builder/partner.
                        </span>
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <button
                        type="button"
                        disabled={submitting !== null}
                        onClick={handleDecline}
                        className="rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {submitting === 'decline' ? 'Declining...' : 'Decline'}
                      </button>
                      <button
                        type="button"
                        disabled={submitting !== null || !agreed}
                        onClick={handleConfirm}
                        className="rounded-lg bg-[#EE2A24] px-6 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-50"
                      >
                        {submitting === 'confirm'
                          ? 'Confirming...'
                          : 'Confirm Booking Consent'}
                      </button>
                    </div>

                    <p className="text-center text-[11px] text-slate-500">
                      Link valid until {formatDate(consent.expires_at)}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
