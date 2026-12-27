import { useEffect, useState, type FormEvent } from 'react';
import { Calculator, Plus } from 'lucide-react';
import { apiFetch, formatDate, formatINR, formatRate, hasUserPerm, humanize } from '../lib/api';
import type { AuthUser, BookingItem } from '../types';

interface BookingsViewProps {
  user: AuthUser;
  onDataChanged: () => void;
}

export function BookingsView({ user, onDataChanged }: BookingsViewProps) {
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [eligibleLeads, setEligibleLeads] = useState<
    Array<{ lead_id: string; lead_ref: string; customer_name: string; project_name: string }>
  >([]);
  const [showNew, setShowNew] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create booking fields
  const [leadId, setLeadId] = useState('');
  const [unitRef, setUnitRef] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [saleValue, setSaleValue] = useState('35000000.00');
  const [areaSqyd, setAreaSqyd] = useState('240.00');

  const canCreateBooking = hasUserPerm(user, 'manage_bookings', 'OPS', 'BUILDER');
  const canCalculate = hasUserPerm(user, 'manage_finance', 'OPS', 'FINANCE');

  async function loadBookings() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        bookings: BookingItem[];
        eligible_leads: Array<{ lead_id: string; lead_ref: string; customer_name: string; project_name: string }>;
      }>('/api/bookings');
      setBookings(res.bookings);
      setEligibleLeads(res.eligible_leads);
      if (!leadId && res.eligible_leads[0]) setLeadId(res.eligible_leads[0].lead_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bookings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBookings();
  }, []);

  async function handleCreateBooking(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          lead_id: leadId,
          unit_ref: unitRef,
          booking_ref: bookingRef,
          sale_value: saleValue,
          area_sqyd: areaSqyd,
        }),
      });
      setShowNew(false);
      setUnitRef('');
      setBookingRef('');
      setNotice('Booking confirmed. Note: booking alone does not prove builder cash receipt.');
      await loadBookings();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking creation failed.');
    }
  }

  async function handleCalculateCommission(bookingId: string) {
    setError('');
    try {
      const res = await apiFetch<{
        commission_record?: { applied_tier_code?: string | null; applied_partner_share_pct?: string | null };
        snapshot: { gross_commission: string; partner_amount: string };
      }>(
        `/api/bookings/${bookingId}/calculate-commission`,
        { method: 'POST' }
      );
      const tierLabel = res.commission_record?.applied_tier_code
        ? ` · ${humanize(res.commission_record.applied_tier_code)} tier (${res.commission_record.applied_partner_share_pct}% share)`
        : '';
      setNotice(
        `Commission snapshot locked: Gross ${formatINR(res.snapshot.gross_commission)} · Partner ${formatINR(res.snapshot.partner_amount)}${tierLabel}.`
      );
      await loadBookings();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Commission calculation failed.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Bookings, Milestones &amp; Locked Commission Engine
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Commission entitlements are computed with BigInt fixed-point arithmetic using each lead's locked <span className="font-mono">mandate_version_id</span>, never the latest active mandate.
          </p>
        </div>

        {canCreateBooking && eligibleLeads.length > 0 && (
          <button
            type="button"
            onClick={() => setShowNew((v) => !v)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C81E19]"
          >
            <Plus className="h-4 w-4" />
            <span>Record Booking</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {showNew && (
        <form onSubmit={handleCreateBooking} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Convert Lead to Booking</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <select required value={leadId} onChange={(e) => setLeadId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs lg:col-span-2">
              {eligibleLeads.map((l) => (
                <option key={l.lead_id} value={l.lead_id}>
                  {l.lead_ref} · {l.customer_name} ({l.project_name})
                </option>
              ))}
            </select>
            <input required value={unitRef} onChange={(e) => setUnitRef(e.target.value)} placeholder="Unit Ref (e.g. B-904)" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
            <input required value={bookingRef} onChange={(e) => setBookingRef(e.target.value)} placeholder="Booking Ref" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
            <input required value={saleValue} onChange={(e) => setSaleValue(e.target.value)} placeholder="Sale Value (INR)" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
          </div>
          <div className="flex items-center justify-between gap-3">
            <input value={areaSqyd} onChange={(e) => setAreaSqyd(e.target.value)} placeholder="Area (sq yd)" className="w-40 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowNew(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700">Cancel</button>
              <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white">Confirm Booking</button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
      ) : bookings.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          No bookings recorded yet.
        </div>
      ) : (
        <div className="space-y-4">
          {bookings.map((b) => (
            <div key={b.booking_id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-slate-500">
                    {b.booking_ref} · Lead {b.lead_ref} · Unit {b.unit_ref} · {formatDate(b.booked_at)}
                  </p>
                  <h2 className="mt-1 text-base font-semibold text-slate-900">
                    {b.project_name} — {b.customer_name}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {b.snapshot_rate_value
                      ? `Partner: ${b.partner_name} · Locked Mandate v${b.locked_mandate_version_no} (${formatRate(b.snapshot_rate_type || undefined, b.snapshot_rate_value)} · ${humanize(b.snapshot_trigger_code || '')})`
                      : `Partner: ${b.partner_name} · Stage: ${humanize(b.status)}`}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">Sale Value ({b.currency})</p>
                  <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {formatINR(b.sale_value)}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <p className="mb-2 text-xs font-medium text-slate-500">
                    Collection &amp; Registration Milestones ({b.milestones.length})
                  </p>
                  {b.milestones.length === 0 ? (
                    <p className="text-xs text-slate-500">No milestones logged yet.</p>
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      {b.milestones.map((m) => (
                        <div key={m.milestone_id} className="flex items-center justify-between border-b border-slate-50 pb-1.5">
                          <span className="text-slate-700">{humanize(m.milestone_type)}</span>
                          <span className="font-mono text-slate-900 tabular-nums">{formatINR(m.amount)}</span>
                          <span className={`font-medium ${m.received_at ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {m.received_at ? `Received ${formatDate(m.received_at)}` : `Due ${formatDate(m.due_at)}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col justify-between border-t border-slate-100 pt-3 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
                  {b.commission_record ? (
                    <dl className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <dt className="text-slate-500">Gross Entitlement</dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatINR(b.commission_record.gross_commission)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Partner Share</dt>
                        <dd className="font-mono font-semibold text-emerald-700 tabular-nums">
                          {formatINR(b.commission_record.partner_amount)}
                          {b.commission_record.applied_tier_code && (
                            <span className="ml-1 font-sans text-[10px] font-semibold text-[#8A6A12]">
                              ({humanize(b.commission_record.applied_tier_code)} · {b.commission_record.applied_partner_share_pct}%)
                            </span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Platform Fee</dt>
                        <dd className="font-mono text-slate-700 tabular-nums">
                          {formatINR(b.commission_record.platform_amount)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Ledger Status</dt>
                        <dd className="font-medium text-slate-900">
                          {humanize(b.commission_record.status)}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <div className="flex h-full flex-col items-start justify-between gap-3">
                      <p className="text-xs text-slate-600">
                        Commission entitlement not yet calculated. Calculating locks the snapshot against mandate <span className="font-mono">v{b.locked_mandate_version_no}</span>.
                      </p>
                      {canCalculate && (
                        <button
                          type="button"
                          onClick={() => handleCalculateCommission(b.booking_id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          <Calculator className="h-3.5 w-3.5" />
                          <span>Calculate Commission Snapshot</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
