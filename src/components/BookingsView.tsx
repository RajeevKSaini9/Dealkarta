import { useEffect, useState, type FormEvent } from 'react';
import { Calculator, CheckCircle2, ChevronDown, ChevronUp, Eye, Plus, UserCheck, X } from 'lucide-react';
import { apiFetch, fetchProtectedBlob, formatDate, formatINR, formatRate, hasUserPerm, humanize } from '../lib/api';
import type { AuthUser, BookingItem, BookingPaymentEntry } from '../types';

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
  const canCompletePayment = hasUserPerm(user, 'manage_bookings', 'OPS', 'FINANCE');
  const [completingId, setCompletingId] = useState<string | null>(null);

  // Client payment tracking fields
  const [paymentModes, setPaymentModes] = useState<Record<string, 'ADD' | 'SET'>>({});
  const [paymentAmounts, setPaymentAmounts] = useState<Record<string, string>>({});
  const [paymentNotes, setPaymentNotes] = useState<Record<string, string>>({});
  const [savingPaymentId, setSavingPaymentId] = useState<string | null>(null);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [previewProof, setPreviewProof] = useState<{
    title: string;
    mime_type: string;
    objectUrl: string;
  } | null>(null);

  async function handleViewProof(entry: BookingPaymentEntry) {
    if (!entry.proof_url) return;
    setError('');
    try {
      const blob = await fetchProtectedBlob(entry.proof_url);
      if (previewProof?.objectUrl) URL.revokeObjectURL(previewProof.objectUrl);
      const objectUrl = URL.createObjectURL(blob);
      setPreviewProof({
        title: entry.transaction_id ? `Payment Receipt · TXN ${entry.transaction_id}` : 'Payment Receipt',
        mime_type: entry.proof_mime_type || blob.type,
        objectUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open payment proof.');
    }
  }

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

  async function handleRecordClientPayment(e: FormEvent, booking: BookingItem) {
    e.preventDefault();
    const amount = (paymentAmounts[booking.booking_id] || '').trim();
    const mode = paymentModes[booking.booking_id] || 'ADD';
    const note = (paymentNotes[booking.booking_id] || '').trim();
    if (!amount) {
      setError('Please enter a client payment amount in INR.');
      return;
    }

    setError('');
    setNotice('');
    setSavingPaymentId(booking.booking_id);
    try {
      await apiFetch(`/api/bookings/${booking.booking_id}/record-payment`, {
        method: 'POST',
        body: JSON.stringify({ mode, amount, note }),
      });
      setPaymentAmounts((prev) => ({ ...prev, [booking.booking_id]: '' }));
      setPaymentNotes((prev) => ({ ...prev, [booking.booking_id]: '' }));
      setNotice(`Client payment updated for ${booking.project_name} · ${booking.unit_ref}.`);
      await loadBookings();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update client payment.');
    } finally {
      setSavingPaymentId(null);
    }
  }

  async function handleCompletePayment(bookingId: string, unitRef: string) {
    setError('');
    setNotice('');
    setCompletingId(bookingId);
    try {
      await apiFetch(`/api/bookings/${bookingId}/complete-payment`, { method: 'POST' });
      setNotice(`Complete payment confirmed for ${unitRef}. Booking and inventory status changed to Sold.`);
      await loadBookings();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark payment complete.');
    } finally {
      setCompletingId(null);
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
            Track client payment progress against each project's commission release threshold and compute locked commission snapshots using each lead's <span className="font-mono">mandate_version_id</span>.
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
          {bookings.map((b) => {
            const isSold = b.payment_status === 'PAID' || b.status === 'SOLD';
            const paidAmount = b.client_paid_amount || '0.00';
            const paidPct = b.client_paid_pct ?? 0;
            const releasePct = b.commission_release_pct ?? 25;
            const releaseEligible = Boolean(b.commission_release_eligible);
            const mode = paymentModes[b.booking_id] || 'ADD';
            const historyOpen = Boolean(expandedHistoryIds[b.booking_id]);

            return (
              <div key={b.booking_id} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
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
                    {b.assigned_managers && b.assigned_managers.length > 0 && (
                      <p className="mt-1 inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900 ring-1 ring-amber-200/70">
                        <UserCheck className="h-3 w-3 text-amber-700" />
                        <span className="font-bold">Assigned Manager:</span>
                        <span>
                          {b.assigned_managers
                            .map((m) => `${m.full_name} (${m.mobile})`)
                            .join(', ')}
                        </span>
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2 text-right">
                    <div>
                      <p className="text-xs text-slate-500">Sale Value ({b.currency})</p>
                      <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                        {formatINR(b.sale_value)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {releaseEligible && (
                        <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          Commission Release Eligible
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isSold
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isSold ? 'Sold · Payment Complete' : 'Booked · Payment Pending'}
                      </span>
                      {canCompletePayment && !isSold && b.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          disabled={completingId === b.booking_id}
                          onClick={() => handleCompletePayment(b.booking_id, b.unit_ref)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-3 py-1 text-[11px] font-bold text-white transition-colors hover:bg-[#0D625B] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {completingId === b.booking_id
                              ? 'Updating...'
                              : 'Mark Payment Complete (Sold)'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Client Payment Progress & Inline Update Form */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700">
                      Client Paid:{' '}
                      <span className="font-mono text-[#0F172A] tabular-nums">
                        {formatINR(paidAmount)}
                      </span>{' '}
                      <span className="text-slate-500">of {formatINR(b.sale_value)}</span>
                    </span>
                    <span className="font-mono font-bold text-[#0F766E] tabular-nums">
                      {paidPct}% paid · Release at {releasePct}%
                    </span>
                  </div>
                  <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full transition-all ${
                        releaseEligible ? 'bg-[#0F766E]' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, paidPct))}%` }}
                    />
                    <span
                      className="absolute top-0 h-full w-0.5 bg-[#EE2A24]"
                      style={{ left: `${Math.min(100, Math.max(1, releasePct))}%` }}
                      title={`Commission release threshold: ${releasePct}%`}
                    />
                  </div>

                  {canCompletePayment && !isSold && b.status !== 'CANCELLED' && (
                    <form
                      onSubmit={(e) => handleRecordClientPayment(e, b)}
                      className="flex flex-wrap items-center gap-2 pt-1"
                    >
                      <select
                        value={mode}
                        onChange={(e) =>
                          setPaymentModes((prev) => ({
                            ...prev,
                            [b.booking_id]: e.target.value as 'ADD' | 'SET',
                          }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                      >
                        <option value="ADD">Add Payment (+₹)</option>
                        <option value="SET">Set Total Paid (₹)</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={paymentAmounts[b.booking_id] || ''}
                        onChange={(e) =>
                          setPaymentAmounts((prev) => ({
                            ...prev,
                            [b.booking_id]: e.target.value,
                          }))
                        }
                        placeholder="Amount in INR"
                        className="w-40 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                      />
                      <input
                        type="text"
                        maxLength={220}
                        value={paymentNotes[b.booking_id] || ''}
                        onChange={(e) =>
                          setPaymentNotes((prev) => ({
                            ...prev,
                            [b.booking_id]: e.target.value,
                          }))
                        }
                        placeholder="Note (e.g. Installment / UTR)"
                        className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                      />
                      <button
                        type="submit"
                        disabled={savingPaymentId === b.booking_id}
                        className="whitespace-nowrap rounded-lg bg-[#0F172A] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                      >
                        {savingPaymentId === b.booking_id ? 'Updating...' : 'Update Payment'}
                      </button>
                    </form>
                  )}

                  {b.payment_history && b.payment_history.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistoryIds((prev) => ({
                            ...prev,
                            [b.booking_id]: !prev[b.booking_id],
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#0F172A]"
                      >
                        {historyOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        <span>Payment History ({b.payment_history.length})</span>
                      </button>
                      {historyOpen && (
                        <div className="mt-2 space-y-1.5 rounded-lg border border-slate-200/70 bg-white p-2.5 text-[11px]">
                          {b.payment_history.map((ph) => (
                            <div
                              key={ph.payment_id}
                              className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5 last:border-b-0 last:pb-0"
                            >
                              <div className="flex flex-wrap items-center gap-2 text-slate-700">
                                <span className="font-semibold">
                                  {ph.mode === 'SET' ? 'Set to' : '+'} {formatINR(ph.amount)}
                                </span>
                                {ph.transaction_id && (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0F766E]">
                                    TXN: {ph.transaction_id}
                                  </span>
                                )}
                                <span>— {ph.note}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                {ph.proof_url && (
                                  <button
                                    type="button"
                                    onClick={() => handleViewProof(ph)}
                                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]"
                                  >
                                    <Eye className="h-3 w-3" />
                                    <span>View Receipt</span>
                                  </button>
                                )}
                                <span className="font-mono text-slate-500 tabular-nums">
                                  {ph.paid_pct_after}% total · {formatDate(ph.recorded_at)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 lg:grid-cols-12">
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
            );
          })}
        </div>
      )}

      {previewProof && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h3 className="text-sm font-bold text-[#0F172A]">{previewProof.title}</h3>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewProof.objectUrl);
                  setPreviewProof(null);
                }}
                aria-label="Close receipt preview"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center overflow-auto bg-slate-100 p-4">
              {previewProof.mime_type.includes('pdf') ? (
                <iframe
                  src={previewProof.objectUrl}
                  title={previewProof.title}
                  className="h-[68vh] w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewProof.objectUrl}
                  alt={previewProof.title}
                  className="max-h-[68vh] rounded-lg object-contain shadow-sm"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
