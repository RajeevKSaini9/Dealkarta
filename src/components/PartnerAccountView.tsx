import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Mail,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  apiFetch,
  fetchProtectedBlob,
  formatDate,
  formatINR,
  formatRate,
  humanize,
} from '../lib/api';
import type {
  AuthUser,
  KycDocType,
  PartnerKycDocument,
  PartnerMeResponse,
} from '../types';

interface PartnerAccountViewProps {
  user: AuthUser;
  onUserUpdated: (patch: Partial<AuthUser>) => void;
  onNavigateProjects: () => void;
  onDataChanged: () => void;
}

const DOC_TYPES: Array<{ value: KycDocType; label: string }> = [
  { value: 'PAN_CARD', label: 'PAN Card' },
  { value: 'AADHAAR_ID', label: 'Aadhaar / ID Proof' },
  { value: 'RERA_CERT', label: 'RERA Certificate' },
  { value: 'BANK_CHEQUE', label: 'Cancelled Cheque / Bank Proof' },
  { value: 'GST_CERT', label: 'GST Certificate' },
  { value: 'OTHER', label: 'Other KYC Document' },
];

export function PartnerAccountView({
  user,
  onUserUpdated,
  onNavigateProjects,
  onDataChanged,
}: PartnerAccountViewProps) {
  const [data, setData] = useState<PartnerMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Editable profile fields
  const [fullName, setFullName] = useState(user.full_name || '');
  const [displayName, setDisplayName] = useState(user.full_name || '');
  const [mobile, setMobile] = useState(user.mobile || '');
  const [partnerType, setPartnerType] = useState<'FREELANCER' | 'CONSULTANT' | 'DEALER'>('FREELANCER');
  const [panRef, setPanRef] = useState('');
  const [gstRef, setGstRef] = useState('');
  const [reraRef, setReraRef] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Inventory filter
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'BOOKED' | 'SOLD'>('ALL');
  const [copiedRef, setCopiedRef] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [previewConsentLink, setPreviewConsentLink] = useState<{
    email: string;
    url: string;
  } | null>(null);

  // KYC upload state
  const [docType, setDocType] = useState<KycDocType>('PAN_CARD');
  const [docTitle, setDocTitle] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [submittingKyc, setSubmittingKyc] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    mime_type: string;
    objectUrl: string;
  } | null>(null);

  async function loadAccount() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<PartnerMeResponse>('/api/partners/me');
      setData(res);
      setFullName(res.user.full_name || '');
      setDisplayName(res.partner.display_name || res.user.full_name || '');
      setMobile(res.user.mobile || '');
      setPartnerType(res.partner.partner_type || 'FREELANCER');
      setPanRef(res.partner.pan_ref || '');
      setGstRef(res.partner.gst_ref || '');
      setReraRef(res.partner.rera_ref || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load partner account.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAccount();
  }, []);

  useEffect(() => {
    return () => {
      if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
    };
  }, [previewDoc]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{
        user: { full_name: string; mobile: string | null };
      }>('/api/partners/me', {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: fullName.trim(),
          display_name: displayName.trim() || fullName.trim(),
          mobile: mobile.trim(),
          partner_type: partnerType,
          pan_ref: panRef.trim(),
          gst_ref: gstRef.trim(),
          rera_ref: reraRef.trim(),
        }),
      });
      onUserUpdated({
        full_name: res.user.full_name,
        mobile: res.user.mobile,
      });
      setNotice('Profile updated successfully.');
      await loadAccount();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleKycFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setError('KYC file must be under 6 MB.');
      return;
    }

    setUploadingDoc(true);
    setError('');
    setNotice('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });

      const uploaded = await apiFetch<{
        filename: string;
        mime_type: string;
      }>('/api/uploads/kyc-doc', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mime_type: file.type || 'application/octet-stream',
          content_base64: dataUrl,
        }),
      });

      const finalTitle =
        docTitle.trim() ||
        DOC_TYPES.find((d) => d.value === docType)?.label ||
        file.name;

      await apiFetch('/api/partners/kyc-documents', {
        method: 'POST',
        body: JSON.stringify({
          pan_ref: panRef.trim() || undefined,
          gst_ref: gstRef.trim() || undefined,
          rera_ref: reraRef.trim() || undefined,
          documents: [
            {
              doc_type: docType,
              title: finalTitle,
              filename: uploaded.filename,
              mime_type: uploaded.mime_type,
            },
          ],
        }),
      });

      setDocTitle('');
      setNotice(`Uploaded "${finalTitle}". Click "Submit KYC for Verification" below to send it to Admin.`);
      await loadAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload KYC document.');
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleSubmitKyc() {
    setSubmittingKyc(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ message?: string }>('/api/partners/submit-kyc', {
        method: 'POST',
        body: JSON.stringify({
          pan_ref: panRef.trim() || undefined,
          gst_ref: gstRef.trim() || undefined,
          rera_ref: reraRef.trim() || undefined,
        }),
      });
      setNotice(res.message || 'KYC submitted to Admin Verification Queue for review.');
      await loadAccount();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit KYC for verification.');
    } finally {
      setSubmittingKyc(false);
    }
  }

  async function handlePreviewDoc(doc: PartnerKycDocument) {
    setError('');
    try {
      const blob = await fetchProtectedBlob(doc.url);
      if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
      const objectUrl = URL.createObjectURL(blob);
      setPreviewDoc({
        title: doc.title,
        mime_type: doc.mime_type || blob.type,
        objectUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview document.');
    }
  }

  async function handleDownloadDoc(doc: PartnerKycDocument) {
    setError('');
    try {
      const blob = await fetchProtectedBlob(doc.url);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.title.replace(/[^a-zA-Z0-9._-]+/g, '_') || doc.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download document.');
    }
  }

  async function handleResendConsent(consentRequestId: string, customerEmail: string) {
    setError('');
    setNotice('');
    setResendingId(consentRequestId);
    try {
      const res = await apiFetch<{
        email_delivered: boolean;
        consent_url: string | null;
      }>(`/api/partners/consent-requests/${consentRequestId}/resend`, {
        method: 'POST',
      });
      if (res.consent_url) {
        setPreviewConsentLink({ email: customerEmail, url: res.consent_url });
      }
      setNotice(
        res.email_delivered
          ? `Consent email resent to ${customerEmail}.`
          : `New consent link generated for ${customerEmail}.`
      );
      await loadAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend consent email.');
    } finally {
      setResendingId(null);
    }
  }

  function handleCopyReferral() {
    if (!data?.partner.referral_code) return;
    navigator.clipboard?.writeText(data.partner.referral_code).catch(() => {});
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 1800);
  }

  const allBookings = data?.bookings || [];
  const consentRequests = data?.consent_requests || [];
  const openConsentRequests = consentRequests.filter((cr) => cr.status !== 'CONFIRMED');
  const filteredBookings = allBookings.filter((b) => {
    const isSold = b.payment_status === 'PAID' || b.inventory_status === 'SOLD';
    if (statusFilter === 'SOLD') return isSold;
    if (statusFilter === 'BOOKED') return !isSold;
    return true;
  });

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          <div className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          <div className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          <div className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
        </div>
        <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error || 'No partner profile found for this account.'}
      </div>
    );
  }

  const kycBadgeClass =
    data.partner.kyc_status === 'VERIFIED'
      ? 'bg-emerald-100 text-emerald-800'
      : data.partner.kyc_status === 'REJECTED'
      ? 'bg-red-100 text-red-700'
      : 'bg-amber-100 text-amber-800';

  const tierProgressPct =
    data.tier.next_min_bookings && data.tier.next_min_bookings > 0
      ? Math.min(100, Math.round((data.tier.bookings_count / data.tier.next_min_bookings) * 100))
      : 100;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#EE2A24]">
              Partner Account
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${kycBadgeClass}`}>
              KYC: {humanize(data.partner.kyc_status)}
            </span>
            {data.tds_info && (
              <span
                title={data.tds_info.reason}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  data.tds_info.pan_verified_for_5pct
                    ? 'bg-emerald-50 text-[#0F766E] ring-1 ring-[#C7E6DF]'
                    : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                }`}
              >
                Auto TDS: {Number(data.tds_info.tds_pct)}%
                {data.tds_info.pan_verified_for_5pct ? ' (PAN Verified)' : ' (PAN Pending)'}
              </span>
            )}
            {data.tier.current_name && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-[#8A6A12]">
                <Award className="h-3 w-3" />
                {data.tier.current_name} · {data.tier.current_share_pct}% share
              </span>
            )}
          </div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#0F172A]">
            {data.user.full_name}
          </h1>
          <p className="mt-0.5 text-xs text-slate-600">
            {data.user.email}
            {data.user.mobile ? ` · ${data.user.mobile}` : ''} · {humanize(data.partner.partner_type)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="text-slate-500">Referral:</span>
            <span className="font-mono font-bold text-[#0F172A]">
              {data.partner.referral_code}
            </span>
            <button
              type="button"
              onClick={handleCopyReferral}
              aria-label="Copy referral code"
              className="rounded-md p-1 text-slate-500 transition-colors hover:bg-white hover:text-[#0F766E]"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            {copiedRef && <span className="text-[11px] font-semibold text-emerald-700">Copied</span>}
          </div>

          <button
            type="button"
            onClick={loadAccount}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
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

      {/* Projected Income Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#8A6A12]">Your Level &amp; Share</p>
            <Award className="h-4 w-4 text-[#8A6A12]" />
          </div>
          <p className="mt-1.5 text-xl font-extrabold text-[#0F172A]">
            {data.tier.current_name || 'Standard'}
            {data.tier.current_share_pct ? ` · ${data.tier.current_share_pct}%` : ''}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            {data.tier.bookings_count} booking{data.tier.bookings_count === 1 ? '' : 's'}
            {data.tier.next_name
              ? ` · ${data.tier.remaining_bookings} more for ${data.tier.next_name}`
              : ' · Top level unlocked'}
          </p>
          {data.tier.next_name && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-amber-200/70">
              <div
                className="h-full rounded-full bg-[#C89B1E]"
                style={{ width: `${tierProgressPct}%` }}
              />
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#C7E6DF] bg-[#F2FAF8] p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#0F766E]">Projected (Booked)</p>
            <TrendingUp className="h-4 w-4 text-[#0F766E]" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-[#0F172A] tabular-nums">
            {formatINR(data.income_summary.projected_pending_partner)}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            {data.income_summary.booked_count} pending payment · Net{' '}
            <span className="font-mono font-semibold text-slate-800">
              {formatINR(data.income_summary.projected_pending_net)}
            </span>
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-800">Earned (Sold)</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-emerald-900 tabular-nums">
            {formatINR(data.income_summary.sold_confirmed_partner)}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            {data.income_summary.sold_count} payment complete · Net{' '}
            <span className="font-mono font-semibold text-slate-800">
              {formatINR(data.income_summary.sold_confirmed_net)}
            </span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-600">Total Projected Income</p>
            <UserCheck className="h-4 w-4 text-[#EE2A24]" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-[#0F172A] tabular-nums">
            {formatINR(data.income_summary.total_partner_income)}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            Est. net after {Number(data.tds_info?.tds_pct ?? 20)}% TDS:{' '}
            <span className="font-mono font-semibold text-slate-900">
              {formatINR(data.income_summary.total_net_income)}
            </span>
          </p>
          {data.tds_info && !data.tds_info.pan_verified_for_5pct && (
            <p className="mt-1 text-[10px] font-medium text-amber-800">
              {data.tds_info.pan_attached
                ? '20% TDS until KYC is approved (5% after approval).'
                : 'Upload PAN & verify KYC to drop TDS from 20% to 5%.'}
            </p>
          )}
        </div>
      </div>

      {/* Awaiting Customer Consent Requests */}
      {openConsentRequests.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-base font-bold text-[#0F172A]">
                <Clock className="h-4 w-4 text-amber-700" />
                <span>Awaiting Customer Consent ({openConsentRequests.length})</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                These requests are not yet marked <span className="font-semibold">Booked</span>. Once the customer confirms via email, they move into your Booked inventory automatically.
              </p>
            </div>
          </div>

          {previewConsentLink && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-white px-3.5 py-2.5 text-xs text-amber-900">
              <span>
                Fresh consent link ready for <span className="font-semibold">{previewConsentLink.email}</span> (SMTP preview mode).
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={previewConsentLink.url}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-800 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-900"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Open Consent Form</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewConsentLink(null)}
                  className="text-slate-500 hover:text-slate-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="mt-4 space-y-2.5">
            {openConsentRequests.map((cr) => (
              <div
                key={cr.consent_request_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-white px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#0F172A]">
                    {cr.project_name} · {cr.unit_ref}
                    <span className="ml-2 font-semibold text-[#0F766E]">({cr.size_label})</span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3 w-3 text-slate-400" />
                      {cr.customer_name} ({cr.customer_email})
                    </span>
                    <span>· Sent {formatDate(cr.last_sent_at)}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      cr.status === 'PENDING'
                        ? 'bg-amber-100 text-amber-800'
                        : cr.status === 'DECLINED'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {humanize(cr.status)}
                  </span>
                  {cr.status === 'PENDING' && (
                    <button
                      type="button"
                      disabled={resendingId === cr.consent_request_id}
                      onClick={() => handleResendConsent(cr.consent_request_id, cr.customer_email)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] disabled:opacity-50"
                    >
                      {resendingId === cr.consent_request_id ? 'Sending...' : 'Resend'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* My Booked & Sold Inventory */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">
              My Booked &amp; Sold Inventory ({allBookings.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Units you book directly appear as <span className="font-semibold">Booked</span> and automatically change to <span className="font-semibold">Sold</span> when complete payment is confirmed.
            </p>
          </div>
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
                className={`rounded-full px-3 py-1 transition-colors ${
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

        {filteredBookings.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              {allBookings.length === 0
                ? 'You have not booked any plot or unit yet.'
                : 'No bookings match this filter.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Open any live project and click <span className="font-semibold">Book Now</span> on an available plot or unit to see it here with projected earnings.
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
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pr-3">Project / Unit</th>
                  <th className="py-2.5 pr-3">Buyer &amp; Ref</th>
                  <th className="py-2.5 pr-3 text-right">Sale Value</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3">Commission &amp; Level</th>
                  <th className="py-2.5 pr-3 text-right">Projected Income</th>
                  <th className="py-2.5 text-right">Net after TDS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBookings.map((b) => {
                  const isSold = b.payment_status === 'PAID' || b.inventory_status === 'SOLD';
                  return (
                    <tr key={b.booking_id} className="align-top">
                      <td className="py-3 pr-3">
                        <p className="font-bold text-[#0F172A]">{b.project_name}</p>
                        <p className="mt-0.5 font-medium text-slate-700">{b.unit_ref}</p>
                        <p className="text-[11px] text-slate-500">{b.project_city}</p>
                        {b.assigned_managers && b.assigned_managers.length > 0 && (
                          <div className="mt-1.5 space-y-0.5 rounded-lg bg-amber-50 px-2 py-1 text-[10px] text-amber-900 ring-1 ring-amber-200/70">
                            <p className="font-bold">Manager Support:</p>
                            {b.assigned_managers.map((m) => (
                              <p key={m.manager_id} className="truncate font-medium">
                                {m.full_name} · <span className="font-mono">{m.mobile}</span>
                              </p>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-slate-800">{b.customer_name}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {b.booking_ref}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatDate(b.booked_at)}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatINR(b.sale_value)}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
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
                            <span className="inline-flex rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-[#0F766E]">
                              Release Ready!
                            </span>
                          )}
                        </div>
                        <div className="mt-2 w-36 space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-slate-600">
                            <span className="font-mono font-semibold text-slate-800 tabular-nums">
                              {b.client_paid_pct ?? 0}% paid
                            </span>
                            <span className="text-slate-500">
                              Rel: {b.commission_release_pct ?? 25}%
                            </span>
                          </div>
                          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${
                                b.commission_release_eligible ? 'bg-[#0F766E]' : 'bg-amber-500'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, b.client_paid_pct ?? 0))}%` }}
                            />
                            <span
                              className="absolute top-0 h-full w-0.5 bg-[#EE2A24]"
                              style={{ left: `${Math.min(100, Math.max(1, b.commission_release_pct ?? 25))}%` }}
                              title={`Commission release at ${b.commission_release_pct ?? 25}%`}
                            />
                          </div>
                          <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {isSold
                              ? `Paid${b.paid_at ? ` · ${formatDate(b.paid_at)}` : ''}`
                              : `Paid: ${formatINR(b.client_paid_amount || '0.00')}`}
                          </p>
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <p className="font-medium text-slate-800">
                          {formatRate(b.rate_type, b.rate_value)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#8A6A12]">
                          {b.applied_tier_name ? `${b.applied_tier_name} · ` : ''}
                          {b.applied_partner_share_pct}% share
                        </p>
                        <p className="text-[11px] font-medium text-[#0F766E]">
                          Release at {b.commission_release_pct ?? 25}% paid
                        </p>
                        <p className="text-[11px] text-slate-500">
                          TDS: {Number(b.tds_pct)}%
                          {Number(b.tds_pct) <= 5 ? ' (PAN verified)' : ' (PAN required for 5%)'}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-right">
                        <p className="font-mono text-sm font-bold text-[#0F766E] tabular-nums">
                          {formatINR(b.partner_amount)}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {b.commission_finalized ? 'Locked' : 'Projected'}
                        </p>
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatINR(b.net_partner_payable)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Profile Update & KYC Documents */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Editable Profile */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-6">
          <h2 className="text-base font-bold text-[#0F172A]">My Profile</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Keep your contact, PAN, GST, and RERA details up to date for payouts and KYC verification.
          </p>

          <form onSubmit={handleSaveProfile} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Display Name
                </label>
                <input
                  required
                  minLength={2}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Mobile Number
                </label>
                <input
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Partner Type
                </label>
                <select
                  value={partnerType}
                  onChange={(e) =>
                    setPartnerType(e.target.value as 'FREELANCER' | 'CONSULTANT' | 'DEALER')
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#0F766E]"
                >
                  <option value="FREELANCER">Freelancer</option>
                  <option value="CONSULTANT">Consultant</option>
                  <option value="DEALER">Channel Dealer</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  PAN Number
                </label>
                <input
                  value={panRef}
                  onChange={(e) => setPanRef(e.target.value.toUpperCase())}
                  placeholder="ABCDE1234F"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  GST Number
                </label>
                <input
                  value={gstRef}
                  onChange={(e) => setGstRef(e.target.value.toUpperCase())}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  RERA Ref
                </label>
                <input
                  value={reraRef}
                  onChange={(e) => setReraRef(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingProfile}
                className="rounded-lg bg-[#0F766E] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0D625B] disabled:opacity-50"
              >
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </section>

        {/* KYC Documents */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-base font-bold text-[#0F172A]">
                <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
                <span>KYC Documents</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Upload PAN, Aadhaar, RERA, or bank proof for verification by our team.
              </p>
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${kycBadgeClass}`}>
              {humanize(data.partner.kyc_status)}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as KycDocType)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 sm:col-span-4"
            >
              {DOC_TYPES.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
            <input
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="Document title (optional)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 sm:col-span-5"
            />
            <label
              className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 sm:col-span-3 ${
                uploadingDoc ? 'pointer-events-none opacity-60' : ''
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{uploadingDoc ? 'Uploading' : 'Upload'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleKycFileSelected}
                className="hidden"
              />
            </label>
          </div>

          <div className="mt-4 space-y-2">
            {data.partner.kyc_documents.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
                No KYC documents uploaded yet.
              </p>
            ) : (
              data.partner.kyc_documents.map((doc) => (
                <div
                  key={doc.doc_id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FileText className="h-4 w-4 shrink-0 text-[#0F766E]" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{doc.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {humanize(doc.doc_type)} · {formatDate(doc.uploaded_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handlePreviewDoc(doc)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]"
                    >
                      <Eye className="h-3 w-3" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadDoc(doc)}
                      aria-label={`Download ${doc.title}`}
                      className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E]"
                    >
                      <Download className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Submit KYC to Admin Verification Queue */}
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
            {data.partner.kyc_status === 'VERIFIED' ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>Your KYC is approved and verified.</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  {data.partner.kyc_submitted_at && data.partner.kyc_status === 'PENDING' ? (
                    <p className="font-semibold text-[#0F766E]">
                      Submitted for Admin verification on {formatDate(data.partner.kyc_submitted_at)}
                    </p>
                  ) : data.partner.kyc_status === 'REJECTED' ? (
                    <p className="font-semibold text-red-700">
                      KYC was rejected — upload updated documents and resubmit.
                    </p>
                  ) : (
                    <p className="font-medium text-slate-700">
                      {data.partner.kyc_documents.length > 0
                        ? 'Ready? Send your uploaded documents to Admin for approval.'
                        : 'Upload at least one document (e.g., PAN Card) to enable Submit.'}
                    </p>
                  )}
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Once Admin approves your KYC with PAN attached, TDS automatically drops from 20% to 5%.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submittingKyc || uploadingDoc || data.partner.kyc_documents.length === 0}
                  onClick={handleSubmitKyc}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0D625B] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {submittingKyc
                      ? 'Submitting...'
                      : data.partner.kyc_submitted_at && data.partner.kyc_status === 'PENDING'
                      ? 'Resubmit KYC'
                      : 'Submit KYC for Verification'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Inline KYC Document Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h3 className="text-sm font-bold text-[#0F172A]">{previewDoc.title}</h3>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewDoc.objectUrl);
                  setPreviewDoc(null);
                }}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close document preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center overflow-auto bg-slate-100 p-4">
              {previewDoc.mime_type.includes('pdf') ? (
                <iframe
                  src={previewDoc.objectUrl}
                  title={previewDoc.title}
                  className="h-[68vh] w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewDoc.objectUrl}
                  alt={previewDoc.title}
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
