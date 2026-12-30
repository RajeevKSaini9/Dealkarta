import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileImage,
  Mail,
  Phone,
  ReceiptIndianRupee,
  RefreshCw,
  TrendingUp,
  Upload,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  apiFetch,
  fetchProtectedBlob,
  formatDate,
  formatINR,
  formatRate,
} from '../lib/api';
import type {
  BookingPaymentEntry,
  PartnerBookingItem,
  PartnerMeResponse,
} from '../types';

interface PartnerMySalesViewProps {
  onNavigateProjects: () => void;
  onDataChanged: () => void;
}

export function PartnerMySalesView({
  onNavigateProjects,
  onDataChanged,
}: PartnerMySalesViewProps) {
  const [data, setData] = useState<PartnerMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'BOOKED' | 'SOLD'>('ALL');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});

  // Update Payment Modal state
  const [activeBooking, setActiveBooking] = useState<PartnerBookingItem | null>(null);
  const [mode, setMode] = useState<'ADD' | 'SET'>('ADD');
  const [amount, setAmount] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [note, setNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofLocalPreview, setProofLocalPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Receipt Preview Modal state
  const [previewProof, setPreviewProof] = useState<{
    title: string;
    mime_type: string;
    objectUrl: string;
  } | null>(null);

  async function loadSales() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<PartnerMeResponse>('/api/partners/me');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your sales.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSales();
  }, []);

  useEffect(() => {
    return () => {
      if (proofLocalPreview) URL.revokeObjectURL(proofLocalPreview);
    };
  }, [proofLocalPreview]);

  useEffect(() => {
    return () => {
      if (previewProof?.objectUrl) URL.revokeObjectURL(previewProof.objectUrl);
    };
  }, [previewProof]);

  function openUpdateModal(booking: PartnerBookingItem) {
    if (proofLocalPreview) URL.revokeObjectURL(proofLocalPreview);
    setActiveBooking(booking);
    setMode('ADD');
    setAmount('');
    setTransactionId('');
    setNote('');
    setProofFile(null);
    setProofLocalPreview(null);
    setModalError('');
  }

  function closeUpdateModal() {
    if (submitting) return;
    if (proofLocalPreview) URL.revokeObjectURL(proofLocalPreview);
    setActiveBooking(null);
    setProofFile(null);
    setProofLocalPreview(null);
    setModalError('');
  }

  function handleProofFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setModalError('');

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setModalError('Please upload a JPG, PNG, WebP image, or PDF receipt.');
      return;
    }
    const maxBytes = file.type === 'application/pdf' ? 10 * 1024 * 1024 : 8 * 1024 * 1024;
    if (file.size > maxBytes) {
      setModalError(`File exceeds the ${file.type === 'application/pdf' ? 10 : 8} MB limit.`);
      return;
    }

    if (proofLocalPreview) URL.revokeObjectURL(proofLocalPreview);
    setProofFile(file);
    setProofLocalPreview(file.type.startsWith('image/') ? URL.createObjectURL(file) : null);
  }

  function removeProofFile() {
    if (proofLocalPreview) URL.revokeObjectURL(proofLocalPreview);
    setProofFile(null);
    setProofLocalPreview(null);
  }

  async function handleSubmitPayment(e: FormEvent) {
    e.preventDefault();
    if (!activeBooking) return;
    setModalError('');
    setError('');
    setNotice('');

    const cleanAmount = amount.trim();
    const numericAmt = Number(cleanAmount);
    if (!cleanAmount || !Number.isFinite(numericAmt) || (mode === 'ADD' ? numericAmt <= 0 : numericAmt < 0)) {
      setModalError('Please enter a valid payment amount in INR.');
      return;
    }
    if (!transactionId.trim()) {
      setModalError('Please enter the Transaction ID / UTR reference.');
      return;
    }

    setSubmitting(true);
    try {
      let proofFilename = '';
      let proofMimeType = '';

      if (proofFile) {
        const contentBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read selected picture.'));
          reader.readAsDataURL(proofFile);
        });

        const uploaded = await apiFetch<{
          filename: string;
          mime_type: string;
        }>('/api/uploads/payment-proof', {
          method: 'POST',
          body: JSON.stringify({
            filename: proofFile.name,
            mime_type: proofFile.type,
            content_base64: contentBase64,
          }),
        });
        proofFilename = uploaded.filename;
        proofMimeType = uploaded.mime_type;
      }

      const res = await apiFetch<{
        newly_eligible?: boolean;
        marked_sold?: boolean;
      }>(`/api/bookings/${activeBooking.booking_id}/record-payment`, {
        method: 'POST',
        body: JSON.stringify({
          mode,
          amount: cleanAmount,
          transaction_id: transactionId.trim(),
          note: note.trim(),
          proof_filename: proofFilename || undefined,
          proof_mime_type: proofMimeType || undefined,
        }),
      });

      const bookingRef = `${activeBooking.project_name} · ${activeBooking.unit_ref}`;
      const savedId = activeBooking.booking_id;
      if (proofLocalPreview) URL.revokeObjectURL(proofLocalPreview);
      setActiveBooking(null);
      setProofFile(null);
      setProofLocalPreview(null);
      setExpandedHistoryIds((prev) => ({ ...prev, [savedId]: true }));

      setNotice(
        res.marked_sold
          ? `Payment updated for ${bookingRef}. Full payment received — status changed to Sold!`
          : res.newly_eligible
          ? `Payment updated for ${bookingRef}. Commission release threshold reached!`
          : `Payment updated for ${bookingRef} with Transaction ID ${transactionId.trim()}.`
      );
      await loadSales();
      onDataChanged();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to update payment.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleViewProof(entry: BookingPaymentEntry) {
    if (!entry.proof_url) return;
    setError('');
    try {
      const blob = await fetchProtectedBlob(entry.proof_url);
      if (previewProof?.objectUrl) URL.revokeObjectURL(previewProof.objectUrl);
      const objectUrl = URL.createObjectURL(blob);
      setPreviewProof({
        title: entry.transaction_id
          ? `Payment Receipt · TXN ${entry.transaction_id}`
          : 'Payment Receipt',
        mime_type: entry.proof_mime_type || blob.type,
        objectUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open payment proof.');
    }
  }

  async function handleDownloadProof(entry: BookingPaymentEntry) {
    if (!entry.proof_url) return;
    setError('');
    try {
      const blob = await fetchProtectedBlob(entry.proof_url);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = entry.proof_filename || `receipt_${entry.transaction_id || entry.payment_id}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download receipt.');
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
        </div>
        <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error || 'Unable to load your sales inventory.'}
      </div>
    );
  }

  const allBookings = data.bookings || [];
  const filteredBookings = allBookings.filter((b) => {
    const isSold = b.payment_status === 'PAID' || b.inventory_status === 'SOLD';
    if (statusFilter === 'SOLD') return isSold;
    if (statusFilter === 'BOOKED') return !isSold;
    return true;
  });

  const activePaid = activeBooking ? Number(activeBooking.client_paid_amount || 0) : 0;
  const activeSaleVal = activeBooking ? Number(activeBooking.sale_value || 0) : 0;
  const activeRemaining = Math.max(0, activeSaleVal - activePaid);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
            Partner Portal
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#0F172A]">
            MY Sale
          </h1>
          <p className="mt-0.5 text-xs text-slate-600">
            View your booked and sold inventory, track client payment progress, and upload payment updates with Transaction ID and receipt picture.
          </p>
          {data.tds_info && (
            <p className="mt-1.5 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset bg-slate-50 text-slate-700 ring-slate-200">
              {data.tds_info.reason}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={loadSales}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice('')} className="text-emerald-700">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-amber-800">Booked Units</p>
            <Wallet className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#0F172A] tabular-nums">
            {data.income_summary.booked_count}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Projected: <span className="font-mono font-semibold text-slate-800">{formatINR(data.income_summary.projected_pending_partner)}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-800">Sold Units</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-900 tabular-nums">
            {data.income_summary.sold_count}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Earned: <span className="font-mono font-semibold text-slate-800">{formatINR(data.income_summary.sold_confirmed_partner)}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-600">Total Sale Value</p>
            <ReceiptIndianRupee className="h-4 w-4 text-[#0F766E]" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-[#0F172A] tabular-nums">
            {formatINR(data.income_summary.total_sale_value)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Across {allBookings.length} booking{allBookings.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#C7E6DF] bg-[#F2FAF8] p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#0F766E]">Total Projected Income</p>
            <TrendingUp className="h-4 w-4 text-[#0F766E]" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-[#0F172A] tabular-nums">
            {formatINR(data.income_summary.total_partner_income)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Net after {Number(data.tds_info?.tds_pct ?? 20)}% TDS: <span className="font-mono font-semibold text-slate-900">{formatINR(data.income_summary.total_net_income)}</span>
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[#0F172A]">
          My Booked &amp; Sold Inventory ({filteredBookings.length})
        </h2>
        <div className="flex items-center gap-1 rounded-full bg-slate-100 p-1 text-xs font-semibold">
          {(
            [
              ['ALL', `All (${allBookings.length})`],
              ['BOOKED', `Booked (${data.income_summary.booked_count})`],
              ['SOLD', `Sold (${data.income_summary.sold_count})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-full px-3.5 py-1.5 transition-colors ${
                statusFilter === key
                  ? 'bg-white text-[#EE2A24] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Inventory Cards */}
      {filteredBookings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-sm font-semibold text-slate-800">
            {allBookings.length === 0
              ? 'You have not booked any plot or unit yet.'
              : 'No booked or sold units match this filter.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Browse live projects and book an available plot or unit to track it here and upload payment updates.
          </p>
          {allBookings.length === 0 && (
            <button
              type="button"
              onClick={onNavigateProjects}
              className="mt-4 rounded-full bg-[#EE2A24] px-5 py-2 text-xs font-bold text-white hover:bg-[#C81E19]"
            >
              Browse Live Projects
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredBookings.map((b) => {
            const isSold = b.payment_status === 'PAID' || b.inventory_status === 'SOLD';
            const paidPct = b.client_paid_pct ?? 0;
            const releasePct = b.commission_release_pct ?? 25;
            const history = b.payment_history || [];
            const historyOpen = Boolean(expandedHistoryIds[b.booking_id]);

            return (
              <div
                key={b.booking_id}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isSold
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isSold ? 'Sold' : 'Booked'}
                      </span>
                      {!isSold && b.commission_release_eligible && (
                        <span className="inline-flex rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-[#0F766E]">
                          Commission Release Ready!
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-slate-500">
                        {b.booking_ref}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-lg font-extrabold text-[#0F172A]">
                      {b.project_name} · {b.unit_ref}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Buyer: <span className="font-semibold text-slate-900">{b.customer_name}</span> · {b.project_city} · Booked {formatDate(b.booked_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-right">
                      <p className="text-[11px] font-medium text-slate-500">Sale Value</p>
                      <p className="font-mono text-lg font-extrabold text-[#0F172A] tabular-nums">
                        {formatINR(b.sale_value)}
                      </p>
                    </div>
                    {!isSold && (
                      <button
                        type="button"
                        onClick={() => openUpdateModal(b)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#EE2A24] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#C81E19]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Update Payment</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress + Earnings */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs lg:col-span-7">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700">
                        Client Paid:{' '}
                        <span className="font-mono text-[#0F172A] tabular-nums">
                          {formatINR(b.client_paid_amount || '0.00')}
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
                          b.commission_release_eligible ? 'bg-[#0F766E]' : 'bg-amber-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, paidPct))}%` }}
                      />
                      <span
                        className="absolute top-0 h-full w-0.5 bg-[#EE2A24]"
                        style={{ left: `${Math.min(100, Math.max(1, releasePct))}%` }}
                        title={`Commission release threshold: ${releasePct}%`}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {isSold
                        ? `100% payment completed${b.paid_at ? ` on ${formatDate(b.paid_at)}` : ''}.`
                        : `Remaining balance: ${formatINR(Math.max(0, Number(b.sale_value || 0) - Number(b.client_paid_amount || 0)).toFixed(2))}`}
                    </p>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 rounded-xl border border-[#C7E6DF] bg-[#F2FAF8] p-4 text-xs lg:col-span-5">
                    <div>
                      <dt className="text-[11px] font-medium text-slate-600">Commission &amp; Level</dt>
                      <dd className="mt-0.5 font-semibold text-[#0F172A]">
                        {formatRate(b.rate_type, b.rate_value)}
                      </dd>
                      <dd className="text-[11px] text-[#8A6A12]">
                        {b.applied_tier_name ? `${b.applied_tier_name} · ` : ''}
                        {b.applied_partner_share_pct}% share
                      </dd>
                    </div>
                    <div className="text-right">
                      <dt className="text-[11px] font-medium text-[#0F766E]">
                        {b.commission_finalized ? 'Locked Income' : 'Projected Income'}
                      </dt>
                      <dd className="mt-0.5 font-mono text-base font-extrabold text-[#0F766E] tabular-nums">
                        {formatINR(b.partner_amount)}
                      </dd>
                      <dd className="font-mono text-[10px] text-slate-600 tabular-nums">
                        Net ({Number(b.tds_pct)}% TDS): {formatINR(b.net_partner_payable)}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Assigned Builder Manager(s) for Presentations & Booking Procedures */}
                {b.assigned_managers && b.assigned_managers.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs">
                    <p className="flex items-center gap-1.5 font-bold text-amber-900">
                      <UserCheck className="h-3.5 w-3.5 text-amber-700" />
                      <span>Assigned Manager(s) — Presentations &amp; Booking Assistance</span>
                    </p>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {b.assigned_managers.map((m) => (
                        <div
                          key={m.manager_id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-white px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#0F172A]">{m.full_name}</p>
                            <p className="text-[11px] text-slate-500">{m.designation}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-700">
                            <a
                              href={`tel:${m.mobile}`}
                              className="inline-flex items-center gap-1 font-mono font-semibold text-[#0F766E] hover:underline"
                            >
                              <Phone className="h-3 w-3" />
                              {m.mobile}
                            </a>
                            <a
                              href={`mailto:${m.email}`}
                              className="inline-flex items-center gap-1 font-mono text-slate-600 hover:underline"
                            >
                              <Mail className="h-3 w-3" />
                              {m.email}
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Payment History with Transaction ID & Receipt Preview */}
                {history.length > 0 && (
                  <div className="border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistoryIds((prev) => ({
                          ...prev,
                          [b.booking_id]: !prev[b.booking_id],
                        }))
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-[#0F172A]"
                    >
                      {historyOpen ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                      <span>Payment History &amp; Receipts ({history.length})</span>
                    </button>

                    {historyOpen && (
                      <div className="mt-3 space-y-2">
                        {history.map((ph) => (
                          <div
                            key={ph.payment_id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                                  {ph.mode === 'SET' ? 'Set to' : '+'} {formatINR(ph.amount)}
                                </span>
                                {ph.transaction_id && (
                                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F766E] ring-1 ring-[#C7E6DF]">
                                    TXN: {ph.transaction_id}
                                  </span>
                                )}
                                <span className="text-[11px] text-slate-500">
                                  {ph.paid_pct_after}% total · {formatDate(ph.recorded_at)}
                                </span>
                              </div>
                              {ph.note && (
                                <p className="text-[11px] text-slate-600">{ph.note}</p>
                              )}
                            </div>

                            {ph.proof_url && (
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleViewProof(ph)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E]"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>View Receipt</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDownloadProof(ph)}
                                  aria-label="Download payment receipt"
                                  className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E]"
                                >
                                  <Download className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Update Payment Modal */}
      {activeBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-payment-modal-title"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#EE2A24]">
                  Update Client Payment
                </p>
                <h2 id="update-payment-modal-title" className="mt-0.5 text-lg font-extrabold text-[#0F172A]">
                  {activeBooking.project_name} · {activeBooking.unit_ref}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Buyer: {activeBooking.customer_name} · Remaining:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {formatINR(activeRemaining.toFixed(2))}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={closeUpdateModal}
                aria-label="Close update payment modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitPayment} className="space-y-4 p-6">
              {modalError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {modalError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Update Type
                  </label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as 'ADD' | 'SET')}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-[#0F766E]"
                  >
                    <option value="ADD">Add Payment (+₹)</option>
                    <option value="SET">Set Total Paid (₹)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Amount (INR) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={mode === 'ADD' ? 'e.g. 500000' : 'e.g. 1500000'}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Transaction ID / UTR *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  placeholder="e.g. UTR402918273645"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Payment Receipt Picture / Proof
                </label>
                {proofFile ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-[#C7E6DF] bg-[#F2FAF8] p-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {proofLocalPreview ? (
                        <img
                          src={proofLocalPreview}
                          alt="Payment proof preview"
                          className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F766E] ring-1 ring-[#C7E6DF]">
                          <FileImage className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#0F172A]">
                          {proofFile.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {(proofFile.size / 1024).toFixed(0)} KB
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={removeProofFile}
                      aria-label="Remove payment proof"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-red-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition-colors hover:border-[#0F766E] hover:bg-[#F2FAF8]">
                    <Upload className="h-5 w-5 text-[#0F766E]" />
                    <span className="text-xs font-semibold text-slate-800">
                      Click to upload payment screenshot or receipt
                    </span>
                    <span className="text-[11px] text-slate-500">
                      JPG, PNG, WebP (max 8 MB) or PDF (max 10 MB)
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={handleProofFileSelected}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={220}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Booking tranche paid via NEFT"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={closeUpdateModal}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0D625B] disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{submitting ? 'Uploading & Saving...' : 'Save Payment Update'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment Receipt Preview Modal */}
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
