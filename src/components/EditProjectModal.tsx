import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { apiFetch, formatINR } from '../lib/api';

export interface EditableProjectData {
  project_id: string;
  project_name: string;
  category: 'RESIDENTIAL' | 'COMMERCIAL' | 'PLOTS' | 'VILLAS' | string;
  build_type?: string | null;
  city: string;
  address?: string;
  rera_ref?: string;
  summary?: string;
  commission_release_pct?: number;
  price_per_sqyd?: string | null;
  mrp_per_sqyd?: string | null;
  freelancer_rate_per_sqyd?: string | null;
  route?: 'DIRECT_BUILDER' | 'PLATFORM_MEDIATED' | string;
  rate_type?: 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT' | string;
  rate_value?: string | null;
  partner_share_pct?: string | null;
  protection_days?: number;
  trigger_code?: 'BOOKING' | 'COLLECTION_THRESHOLD' | 'REGISTRATION' | string;
  status?: string;
}

interface EditProjectModalProps {
  project: EditableProjectData;
  onClose: () => void;
  onSaved: (result?: { pending_approval?: boolean; message?: string }) => void;
}

export function EditProjectModal({ project, onClose, onSaved }: EditProjectModalProps) {
  const [projectName, setProjectName] = useState(project.project_name || '');
  const [category, setCategory] = useState<'RESIDENTIAL' | 'COMMERCIAL' | 'PLOTS' | 'VILLAS'>(
    (project.category as 'RESIDENTIAL' | 'COMMERCIAL' | 'PLOTS' | 'VILLAS') || 'RESIDENTIAL'
  );
  const [buildType, setBuildType] = useState<'HIGH_RISE' | 'LOW_RISE'>(
    project.build_type === 'LOW_RISE' ? 'LOW_RISE' : 'HIGH_RISE'
  );
  const [city, setCity] = useState(project.city || '');
  const [address, setAddress] = useState(project.address || '');
  const [reraRef, setReraRef] = useState(project.rera_ref || '');
  const [summary, setSummary] = useState(project.summary || '');
  const [commissionReleasePct, setCommissionReleasePct] = useState(
    String(project.commission_release_pct ?? 25)
  );
  const [mrpSqyd, setMrpSqyd] = useState(project.mrp_per_sqyd || project.price_per_sqyd || '');
  const [freelancerSqyd, setFreelancerSqyd] = useState(project.freelancer_rate_per_sqyd || '');
  const [route, setRoute] = useState<'PLATFORM_MEDIATED' | 'DIRECT_BUILDER'>(
    project.route === 'DIRECT_BUILDER' ? 'DIRECT_BUILDER' : 'PLATFORM_MEDIATED'
  );
  const [rateType, setRateType] = useState<'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT'>(
    (project.rate_type as 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT') || 'PERCENTAGE'
  );
  const [rateValue, setRateValue] = useState(project.rate_value ? String(project.rate_value) : '');
  const [partnerSharePct, setPartnerSharePct] = useState(
    project.partner_share_pct ? String(project.partner_share_pct) : '90.00'
  );
  const [protectionDays, setProtectionDays] = useState(String(project.protection_days ?? 90));
  const [triggerCode, setTriggerCode] = useState<'BOOKING' | 'COLLECTION_THRESHOLD' | 'REGISTRATION'>(
    (project.trigger_code as 'BOOKING' | 'COLLECTION_THRESHOLD' | 'REGISTRATION') || 'BOOKING'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const mrpNum = Number(mrpSqyd);
  const freeNum = Number(freelancerSqyd);
  const hasPlotSpreadInputs =
    category === 'PLOTS' &&
    mrpSqyd.trim() !== '' &&
    freelancerSqyd.trim() !== '' &&
    Number.isFinite(mrpNum) &&
    Number.isFinite(freeNum) &&
    mrpNum > 0 &&
    freeNum > 0;
  const computedSpread = hasPlotSpreadInputs ? mrpNum - freeNum : null;
  const spreadInvalid = hasPlotSpreadInputs && mrpNum <= freeNum;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (spreadInvalid) {
      setError('MRP per sq yd must be greater than the freelancer rate per sq yd.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, any> = {
        project_name: projectName.trim(),
        category,
        build_type: category === 'PLOTS' ? 'PLOTS' : buildType,
        city: city.trim(),
        address: address.trim(),
        rera_ref: reraRef.trim(),
        summary: summary.trim(),
        commission_release_pct: Math.max(1, Math.min(100, Math.round(Number(commissionReleasePct || 25)))),
        route,
        partner_share_pct: partnerSharePct.trim() || undefined,
        protection_days: Math.max(7, Math.min(365, Math.round(Number(protectionDays || 90)))),
        trigger_code: triggerCode,
      };

      if (category === 'PLOTS') {
        payload.mrp_per_sqyd = mrpSqyd.trim();
        payload.freelancer_rate_per_sqyd = freelancerSqyd.trim();
        if (computedSpread !== null && computedSpread > 0) {
          payload.rate_type = 'PER_SQYD';
          payload.rate_value = computedSpread.toFixed(2);
        } else {
          payload.rate_type = rateType;
          payload.rate_value = rateValue.trim();
        }
      } else {
        payload.rate_type = rateType;
        payload.rate_value = rateValue.trim();
      }

      const res = await apiFetch<{ pending_approval?: boolean; message?: string }>(
        `/api/projects/${project.project_id}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );
      onSaved(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update project details.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F172A]">Edit Project Details &amp; Rate</h2>
            <p className="text-xs text-slate-500">
              Update project information, pricing, commission release threshold, and mandate terms.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6 text-xs">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 font-medium text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">Project Name</label>
              <input
                required
                minLength={3}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as any)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              >
                <option value="RESIDENTIAL">Residential</option>
                <option value="COMMERCIAL">Commercial</option>
                <option value="VILLAS">Villas</option>
                <option value="PLOTS">Plots</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">City</label>
              <input
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-700">Full Address</label>
              <input
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">RERA Reference</label>
              <input
                required
                value={reraRef}
                onChange={(e) => setReraRef(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">Mandate Route</label>
              <select
                value={route}
                onChange={(e) => setRoute(e.target.value as any)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              >
                <option value="PLATFORM_MEDIATED">Platform Mediated</option>
                <option value="DIRECT_BUILDER">Direct Builder</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Commission Release (% Client Paid)
              </label>
              <input
                type="number"
                required
                min={1}
                max={100}
                step={1}
                value={commissionReleasePct}
                onChange={(e) => setCommissionReleasePct(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          {category === 'PLOTS' ? (
            <div className="space-y-3 rounded-2xl border border-[#C7E6DF] bg-[#F2FAF8] p-4">
              <p className="font-bold text-[#0F172A]">
                Plotted Project Pricing &amp; Auto Rate Value
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">MRP per sq yd (₹)</label>
                  <input
                    value={mrpSqyd}
                    onChange={(e) => setMrpSqyd(e.target.value)}
                    placeholder="e.g. 16000"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    Freelancer Rate per sq yd (₹)
                  </label>
                  <input
                    value={freelancerSqyd}
                    onChange={(e) => setFreelancerSqyd(e.target.value)}
                    placeholder="e.g. 14000"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[#0F766E]">
                    Rate Value (MRP − Freelancer)
                  </label>
                  <div
                    className={`flex h-[34px] items-center rounded-lg border px-3 font-mono font-bold tabular-nums ${
                      spreadInvalid
                        ? 'border-red-300 bg-red-50 text-red-700'
                        : 'border-[#0F766E]/30 bg-white text-[#0F766E]'
                    }`}
                  >
                    {spreadInvalid
                      ? 'MRP must exceed rate'
                      : computedSpread !== null
                      ? `${formatINR(computedSpread).replace(/\.00$/, '')} / sq yd`
                      : 'Enter both rates'}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-600">
                For plotted projects, the rate value is automatically set to the difference between MRP and the freelancer rate offered (per sq yd).
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Build Type</label>
                <select
                  value={buildType}
                  onChange={(e) => setBuildType(e.target.value as 'HIGH_RISE' | 'LOW_RISE')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                >
                  <option value="HIGH_RISE">High-Rise (Towers)</option>
                  <option value="LOW_RISE">Low-Rise (Floors / Villas)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Rate Type</label>
                <select
                  value={rateType}
                  onChange={(e) => setRateType(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                >
                  <option value="PERCENTAGE">Percentage</option>
                  <option value="FIXED">Fixed</option>
                  <option value="PER_SQYD">Per Sq Yd</option>
                  <option value="PER_UNIT">Per Unit</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Rate Value</label>
                <input
                  value={rateValue}
                  onChange={(e) => setRateValue(e.target.value)}
                  placeholder="e.g. 3.25"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-slate-700">Partner Share %</label>
              <input
                value={partnerSharePct}
                onChange={(e) => setPartnerSharePct(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Protection Days</label>
              <input
                type="number"
                min={7}
                max={365}
                value={protectionDays}
                onChange={(e) => setProtectionDays(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Payout Trigger</label>
              <select
                value={triggerCode}
                onChange={(e) => setTriggerCode(e.target.value as any)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              >
                <option value="BOOKING">Booking</option>
                <option value="COLLECTION_THRESHOLD">Collection Threshold</option>
                <option value="REGISTRATION">Registration</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">Project Summary</label>
            <textarea
              rows={2}
              maxLength={400}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || spreadInvalid}
              className="rounded-lg bg-[#EE2A24] px-5 py-2 text-xs font-bold text-white hover:bg-[#C81E19] disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
