import { useEffect, useState, type ChangeEvent } from 'react';
import { CheckCircle2, Download, Eye, FileText, Upload, X, XCircle } from 'lucide-react';
import { apiFetch, fetchProtectedBlob, formatDate, humanize } from '../lib/api';
import type { AdminPartnerDetail, KycDocType, PartnerKycDocument } from '../types';

interface PartnerKycModalProps {
  partnerId: string;
  canVerify: boolean;
  onClose: () => void;
  onVerified: (status: 'VERIFIED' | 'REJECTED') => void;
}

const DOC_TYPE_LABELS: Record<KycDocType, string> = {
  PAN_CARD: 'PAN Card',
  AADHAAR_ID: 'Aadhaar / ID Proof',
  RERA_CERT: 'RERA Certificate',
  BANK_CHEQUE: 'Cancelled Cheque / Bank Proof',
  GST_CERT: 'GST Certificate',
  OTHER: 'Other Document',
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export function PartnerKycModal({
  partnerId,
  canVerify,
  onClose,
  onVerified,
}: PartnerKycModalProps) {
  const [partner, setPartner] = useState<AdminPartnerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Authenticated preview state (blob URLs revoked on change/unmount)
  const [activeDoc, setActiveDoc] = useState<PartnerKycDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Upload document form state
  const [docType, setDocType] = useState<KycDocType>('PAN_CARD');
  const [uploading, setUploading] = useState(false);

  async function loadPartner() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ partner: AdminPartnerDetail }>(`/api/admin/partners/${partnerId}`);
      setPartner(res.partner);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load partner profile.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPartner();
  }, [partnerId]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function handlePreview(doc: PartnerKycDocument) {
    setError('');
    setPreviewLoading(true);
    setActiveDoc(doc);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    try {
      const blob = await fetchProtectedBlob(doc.url);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open document preview.');
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleDownload(doc: PartnerKycDocument) {
    setError('');
    try {
      const blob = await fetchProtectedBlob(doc.url);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.title || doc.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download document.');
    }
  }

  async function handleUploadDoc(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !partner) return;
    setError('');
    setNotice('');
    setUploading(true);
    try {
      const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
      if (!allowed.includes(file.type)) {
        throw new Error('Only JPG, PNG, WebP images and PDF files are allowed.');
      }
      const maxBytes = file.type === 'application/pdf' ? 10 * 1024 * 1024 : 8 * 1024 * 1024;
      if (file.size > maxBytes) {
        throw new Error(`"${file.name}" exceeds the file size limit.`);
      }
      const dataUrl = await readFileAsBase64(file);
      const up = await apiFetch<{ filename: string; mime_type: string; original_name: string }>(
        '/api/uploads/kyc-doc',
        {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            mime_type: file.type,
            content_base64: dataUrl,
          }),
        }
      );
      await apiFetch('/api/partners/kyc-documents', {
        method: 'POST',
        body: JSON.stringify({
          partner_id: partner.partner_id,
          documents: [
            {
              doc_type: docType,
              title: `${DOC_TYPE_LABELS[docType]} — ${up.original_name}`,
              filename: up.filename,
              mime_type: up.mime_type,
            },
          ],
        }),
      });
      setNotice(`Uploaded ${DOC_TYPE_LABELS[docType]} to ${partner.display_name}'s profile.`);
      await loadPartner();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload KYC document.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDecision(status: 'VERIFIED' | 'REJECTED') {
    if (!partner) return;
    setError('');
    setBusyAction(true);
    try {
      await apiFetch('/api/admin/verify', {
        method: 'POST',
        body: JSON.stringify({
          entity_type: 'PARTNER',
          entity_id: partner.partner_id,
          status,
        }),
      });
      await loadPartner();
      onVerified(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification update failed.');
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Partner KYC Profile and Documents"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#EE2A24]">
              Partner KYC Verification
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-slate-900">
              {partner ? partner.display_name : 'Loading Partner Profile...'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
            aria-label="Close partner profile"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-xs">
          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-emerald-800">
              {notice}
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-red-700">
              {error}
            </div>
          )}

          {loading ? (
            <div className="h-48 animate-pulse rounded-xl bg-slate-100" />
          ) : partner ? (
            <>
              {/* Profile Metadata */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Full Name</p>
                  <p className="mt-0.5 font-semibold text-slate-900">{partner.full_name}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Partner Type</p>
                  <p className="mt-0.5 font-semibold text-slate-900">{humanize(partner.partner_type)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">KYC Status</p>
                  <p
                    className={`mt-0.5 font-bold ${
                      partner.kyc_status === 'VERIFIED'
                        ? 'text-emerald-700'
                        : partner.kyc_status === 'REJECTED'
                        ? 'text-red-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {humanize(partner.kyc_status)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Email</p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-slate-800">{partner.email || '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Mobile</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-800">{partner.mobile || '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Joined</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-800">{formatDate(partner.created_at)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">PAN Number</p>
                  <p className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">{partner.pan_ref || 'Not submitted'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">GST Number</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-800">{partner.gst_ref || 'Not submitted'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">RERA Ref</p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-slate-800">{partner.rera_ref || 'Not submitted'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Referral Code</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-800">{partner.referral_code || '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Leads / Bookings</p>
                  <p className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">
                    {partner.leads_count} leads · {partner.bookings_count} bookings
                  </p>
                </div>
              </div>

              {/* Uploaded KYC Documents */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Uploaded KYC Documents ({partner.kyc_documents.length})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Review PAN, Aadhaar/ID, RERA certificate, and bank proof before approving.
                    </p>
                  </div>
                  {canVerify && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={docType}
                        onChange={(e) => setDocType(e.target.value as KycDocType)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] text-slate-800"
                      >
                        {(Object.keys(DOC_TYPE_LABELS) as KycDocType[]).map((k) => (
                          <option key={k} value={k}>
                            {DOC_TYPE_LABELS[k]}
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50">
                        <Upload className="h-3.5 w-3.5" />
                        <span>{uploading ? 'Uploading...' : 'Attach Doc'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          disabled={uploading}
                          onChange={handleUploadDoc}
                          className="hidden"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {partner.kyc_documents.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center text-[11px] text-slate-500">
                    No KYC documents have been uploaded by this partner yet.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {partner.kyc_documents.map((doc) => (
                      <li
                        key={doc.doc_id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <FileText className="h-4 w-4 shrink-0 text-[#0F766E]" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{doc.title}</p>
                            <p className="text-[10px] text-slate-500">
                              {DOC_TYPE_LABELS[doc.doc_type] || humanize(doc.doc_type)} · Uploaded{' '}
                              {formatDate(doc.uploaded_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePreview(doc)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-50"
                          >
                            <Eye className="h-3 w-3" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownload(doc)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-50"
                          >
                            <Download className="h-3 w-3" />
                            <span>Download</span>
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {/* Inline Secure Document Preview */}
                {activeDoc && (
                  <div className="overflow-hidden rounded-lg border border-slate-300 bg-slate-50">
                    <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-2">
                      <p className="truncate text-[11px] font-semibold text-slate-900">
                        Preview: {activeDoc.title}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveDoc(null);
                          if (previewUrl) {
                            URL.revokeObjectURL(previewUrl);
                            setPreviewUrl(null);
                          }
                        }}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
                      >
                        Close Preview
                      </button>
                    </div>
                    {previewLoading ? (
                      <div className="flex h-48 items-center justify-center text-slate-500">
                        Loading document preview...
                      </div>
                    ) : previewUrl ? (
                      activeDoc.mime_type === 'application/pdf' ? (
                        <iframe
                          src={previewUrl}
                          title={activeDoc.title}
                          className="h-80 w-full bg-white"
                        />
                      ) : (
                        <div className="flex justify-center bg-slate-900/5 p-3">
                          <img
                            src={previewUrl}
                            alt={activeDoc.title}
                            className="max-h-80 rounded border border-slate-200 object-contain"
                          />
                        </div>
                      )
                    ) : null}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
          {partner && canVerify && partner.kyc_status === 'PENDING' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleDecision('REJECTED')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Reject KYC</span>
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleDecision('VERIFIED')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#047857] px-4 py-2 text-xs font-semibold text-white hover:bg-[#065F46] disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{busyAction ? 'Updating...' : 'Approve Partner KYC'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
