import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeft, Building2, FileText, ImagePlus, Lock, Pencil, Plus, Search, Upload, X } from 'lucide-react';
import { apiFetch, formatDate, formatINR, formatINRCompact, formatRate, hasUserPerm, humanize } from '../lib/api';
import type { AuthUser, ProjectCard, ProjectDetailResponse } from '../types';
import { BuilderManagersSection } from './BuilderManagersSection';
import { EditProjectModal } from './EditProjectModal';
import { NewProjectBannerBadge } from './NewProjectBannerBadge';
import { PlotInventoryView } from './PlotInventoryView';
import { TowerInventoryView } from './TowerInventoryView';

interface ProjectsViewProps {
  user: AuthUser | null;
  builderScope?: boolean;
  builderLayout?: boolean;
  initialProjectId?: string | null;
  onClearInitialProject?: () => void;
  onOpenAuth: () => void;
  onDataChanged: () => void;
}

export function ProjectsView({
  user,
  builderScope = false,
  builderLayout = false,
  initialProjectId,
  onClearInitialProject,
  onOpenAuth,
  onDataChanged,
}: ProjectsViewProps) {
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [ratesHidden, setRatesHidden] = useState<boolean>(!user);
  const [builders, setBuilders] = useState<Array<{ builder_id: string; brand_name: string }>>([]);
  const [city, setCity] = useState('all');
  const [category, setCategory] = useState('ALL');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const [showNewSnapshot, setShowNewSnapshot] = useState(false);
  const [showNewVersion, setShowNewVersion] = useState(false);
  const [showEditProject, setShowEditProject] = useState(false);

  const canManageProjects = hasUserPerm(user, 'manage_projects', 'OPS', 'BUILDER');
  const canManageMandates = hasUserPerm(user, 'manage_mandates', 'OPS', 'FINANCE');

  // New project form
  const [pName, setPName] = useState('');
  const [pBuilder, setPBuilder] = useState('');
  const [pCategory, setPCategory] = useState<'RESIDENTIAL' | 'COMMERCIAL' | 'PLOTS' | 'VILLAS'>('RESIDENTIAL');
  const [pBuildType, setPBuildType] = useState<'HIGH_RISE' | 'LOW_RISE'>('HIGH_RISE');
  const [pCity, setPCity] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [pRera, setPRera] = useState('');
  const [pRoute, setPRoute] = useState<'PLATFORM_MEDIATED' | 'DIRECT_BUILDER'>('PLATFORM_MEDIATED');
  const [pRateType, setPRateType] = useState<'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT'>('PERCENTAGE');
  const [pRateVal, setPRateVal] = useState('3.25');
  const [pMrpSqyd, setPMrpSqyd] = useState('');
  const [pFreelancerRateSqyd, setPFreelancerRateSqyd] = useState('');
  const [pCommissionReleasePct, setPCommissionReleasePct] = useState('25');
  const [pSummary, setPSummary] = useState('');
  const [pPhotos, setPPhotos] = useState<Array<{ url: string; title: string }>>([]);
  const [pBrochure, setPBrochure] = useState<{ url: string; title: string } | null>(null);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [uploadingBrochure, setUploadingBrochure] = useState(false);

  // Snapshot form
  const [sUnitType, setSUnitType] = useState('3 BHK Residence');
  const [sUnits, setSUnits] = useState('12');
  const [sArea, setSArea] = useState('2,100 sq ft');
  const [sPriceFrom, setSPriceFrom] = useState('25000000.00');
  const [sPriceTo, setSPriceTo] = useState('32000000.00');

  // Mandate version form
  const [mRateType, setMRateType] = useState<'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT'>('PERCENTAGE');
  const [mRateVal, setMRateVal] = useState('3.75');
  const [mBasis, setMBasis] = useState<'BOOKING_VALUE' | 'AMOUNT_COLLECTED' | 'REGISTERED_VALUE' | 'AREA' | 'UNIT'>('BOOKING_VALUE');
  const [mPartnerPct, setMPartnerPct] = useState('90.00');
  const [mTrigger, setMTrigger] = useState<'BOOKING' | 'COLLECTION_THRESHOLD' | 'REGISTRATION'>('COLLECTION_THRESHOLD');
  const [mProtDays, setMProtDays] = useState('90');
  const [mNote, setMNote] = useState('');
  const [notice, setNotice] = useState('');

  async function loadProjects() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (city !== 'all') qs.set('city', city);
      if (category !== 'ALL') qs.set('category', category);
      if (query.trim()) qs.set('q', query.trim());
      const res = await apiFetch<{
        rates_hidden?: boolean;
        projects: ProjectCard[];
        builders: Array<{ builder_id: string; brand_name: string }>;
      }>(`/api/projects?${qs.toString()}`);
      setProjects(res.projects);
      setRatesHidden(Boolean(res.rates_hidden));
      setBuilders(res.builders);
      if (!pBuilder && res.builders[0]) setPBuilder(res.builders[0].builder_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(projectId: string) {
    setError('');
    try {
      const res = await apiFetch<ProjectDetailResponse>(`/api/projects/${projectId}`);
      setDetail(res);
      if (typeof res.rates_hidden === 'boolean') {
        setRatesHidden(res.rates_hidden);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project details.');
    }
  }

  useEffect(() => {
    loadProjects();
    if (detail) {
      loadDetail(detail.project.project_id);
    }
  }, [city, category, user?.user_id]);

  useEffect(() => {
    if (initialProjectId) {
      loadDetail(initialProjectId);
      onClearInitialProject?.();
    }
  }, [initialProjectId]);

  function readFileAsBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
      reader.readAsDataURL(file);
    });
  }

  async function handleUploadPictures(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setError('');
    setUploadingPhotos(true);
    try {
      const added: Array<{ url: string; title: string }> = [];
      for (const file of files.slice(0, Math.max(0, 12 - pPhotos.length))) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          throw new Error(`"${file.name}" is not a supported image (use JPG, PNG, or WebP).`);
        }
        if (file.size > 8 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 8 MB limit.`);
        }
        const dataUrl = await readFileAsBase64(file);
        const res = await apiFetch<{ url: string; original_name: string }>('/api/uploads/project-asset', {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            mime_type: file.type,
            content_base64: dataUrl,
          }),
        });
        added.push({ url: res.url, title: res.original_name });
      }
      if (added.length > 0) {
        setPPhotos((prev) => [...prev, ...added]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload project pictures.');
    } finally {
      setUploadingPhotos(false);
    }
  }

  async function handleUploadBrochure(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setUploadingBrochure(true);
    try {
      const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
      if (!allowed.includes(file.type)) {
        throw new Error('Brochure must be a PDF or JPG/PNG/WebP image.');
      }
      const maxBytes = file.type === 'application/pdf' ? 10 * 1024 * 1024 : 8 * 1024 * 1024;
      if (file.size > maxBytes) {
        throw new Error(`"${file.name}" exceeds the size limit.`);
      }
      const dataUrl = await readFileAsBase64(file);
      const res = await apiFetch<{ url: string; original_name: string }>('/api/uploads/project-asset', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mime_type: file.type,
          content_base64: dataUrl,
        }),
      });
      setPBrochure({ url: res.url, title: res.original_name });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload brochure.');
    } finally {
      setUploadingBrochure(false);
    }
  }

  async function handleCreateProject(e: FormEvent) {
    e.preventDefault();
    setError('');
    const mrpNum = Number(pMrpSqyd);
    const freeNum = Number(pFreelancerRateSqyd);
    const hasPlotSpread =
      pCategory === 'PLOTS' &&
      pMrpSqyd.trim() !== '' &&
      pFreelancerRateSqyd.trim() !== '' &&
      Number.isFinite(mrpNum) &&
      Number.isFinite(freeNum) &&
      mrpNum > 0 &&
      freeNum > 0;
    if (hasPlotSpread && mrpNum <= freeNum) {
      setError('MRP per sq yd must be greater than the freelancer rate per sq yd.');
      return;
    }
    const effectiveRateType = hasPlotSpread ? 'PER_SQYD' : pRateType;
    const effectiveRateVal = hasPlotSpread ? (mrpNum - freeNum).toFixed(2) : pRateVal;

    try {
      const res = await apiFetch<{ project: ProjectCard; pending_approval?: boolean }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          builder_id: pBuilder,
          project_name: pName,
          category: pCategory,
          build_type: pCategory === 'PLOTS' ? 'PLOTS' : pBuildType,
          city: pCity,
          address: pAddress,
          rera_ref: pRera,
          summary: pSummary.trim() || undefined,
          photo_urls: pPhotos.length > 0 ? pPhotos : undefined,
          brochure: pBrochure || undefined,
          route: pRoute,
          rate_type: effectiveRateType,
          rate_value: effectiveRateVal,
          price_per_sqyd: pCategory === 'PLOTS' && pMrpSqyd.trim() ? pMrpSqyd.trim() : undefined,
          mrp_per_sqyd: pCategory === 'PLOTS' && pMrpSqyd.trim() ? pMrpSqyd.trim() : undefined,
          freelancer_rate_per_sqyd:
            pCategory === 'PLOTS' && pFreelancerRateSqyd.trim()
              ? pFreelancerRateSqyd.trim()
              : undefined,
          commission_release_pct: Math.max(1, Math.min(100, Math.round(Number(pCommissionReleasePct || 25)))),
        }),
      });
      setShowNewProject(false);
      setPName('');
      setPCity('');
      setPAddress('');
      setPRera('');
      setPMrpSqyd('');
      setPFreelancerRateSqyd('');
      setPCommissionReleasePct('25');
      setPSummary('');
      setPPhotos([]);
      setPBrochure(null);
      setNotice(
        res.pending_approval
          ? 'Project submitted for review with uploaded pictures and brochure. It will go live after Master/Admin verification.'
          : 'Project onboarded and published live with initial immutable mandate v1.'
      );
      await loadProjects();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    }
  }

  async function handleAddSnapshot(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    try {
      await apiFetch(`/api/projects/${detail.project.project_id}/inventory`, {
        method: 'POST',
        body: JSON.stringify({
          unit_type: sUnitType,
          available_units: Number(sUnits),
          area_sqft: sArea,
          price_from: sPriceFrom,
          price_to: sPriceTo,
        }),
      });
      setShowNewSnapshot(false);
      setNotice('New timestamped inventory snapshot appended; historical rows preserved.');
      await loadDetail(detail.project.project_id);
      await loadProjects();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to append snapshot.');
    }
  }

  async function handleAddMandateVersion(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    try {
      await apiFetch(`/api/projects/${detail.project.project_id}/mandate-versions`, {
        method: 'POST',
        body: JSON.stringify({
          rate_type: mRateType,
          rate_value: mRateVal,
          calculation_basis: mBasis,
          partner_share_pct: mPartnerPct,
          trigger_code: mTrigger,
          protection_days: Number(mProtDays),
          note: mNote,
        }),
      });
      setShowNewVersion(false);
      setMNote('');
      setNotice('New mandate version activated. Existing leads remain locked to their original version.');
      await loadDetail(detail.project.project_id);
      await loadProjects();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate mandate version.');
    }
  }

  if (detail) {
    const p = detail.project;
    const mandate = detail.mandates[0];
    const activeVer = mandate?.versions.find((v) => v.status === 'ACTIVE') || mandate?.versions[0] || p.active_mandate_version;
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setDetail(null)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Projects</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {canManageProjects && (
              <button
                type="button"
                onClick={() => setShowNewSnapshot((v) => !v)}
                className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Append Inventory Snapshot
              </button>
            )}
            {canManageProjects && (
              <button
                type="button"
                onClick={() => setShowEditProject(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit Project</span>
              </button>
            )}
            {canManageMandates && (
              <button
                type="button"
                onClick={() => setShowNewVersion((v) => !v)}
                className="whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                New Mandate Version
              </button>
            )}
          </div>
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

        <div className={`grid grid-cols-1 items-stretch gap-6 overflow-hidden rounded-xl border bg-white lg:grid-cols-12 ${
          p.is_new_project ? 'border-[#EE2A24]/45 ring-1 ring-[#EE2A24]/15' : 'border-slate-200'
        }`}>
          <div className="relative min-h-[220px] bg-slate-100 lg:col-span-5">
            {p.cover_image_url && (
              <img
                src={p.cover_image_url}
                alt={p.project_name}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            )}
            <NewProjectBannerBadge isNew={p.is_new_project} until={p.new_project_until} variant="detail" />
          </div>
          <div className="flex flex-col justify-between p-6 lg:col-span-7">
            <div>
              <p className="text-xs text-slate-500">
                {detail.builder.brand_name} · {p.city} · {humanize(p.category)} · {humanize(detail.builder.verification_status)}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                  {p.project_name}
                </h1>
                {p.status === 'PENDING_APPROVAL' && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    Pending approval
                  </span>
                )}
                {p.status === 'REJECTED' && (
                  <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                    Rejected
                  </span>
                )}
                {p.pending_change_request && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    Changes pending admin approval
                  </span>
                )}
              </div>
              <p className="mt-1 font-mono text-xs text-slate-500">RERA: {p.rera_ref}</p>
              {p.status === 'PENDING_APPROVAL' && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  This project is awaiting DealKarta Master/Admin approval before appearing publicly.
                </p>
              )}
              {p.pending_change_request && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Your recent edits ({p.pending_change_request.changed_fields.map((f) => humanize(f)).join(', ')}) are waiting for admin approval. Partners continue to see the approved live details until approved.
                </p>
              )}
              {p.status === 'REJECTED' && p.approval_note && (
                <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  Review note: {p.approval_note}
                </p>
              )}
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{p.summary || p.address}</p>
            </div>

            <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 text-xs sm:grid-cols-5">
              <div>
                <dt className="text-slate-500">Mandate Route</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {humanize(mandate?.route || 'PLATFORM_MEDIATED')}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Agreement Ref</dt>
                <dd className="mt-0.5 font-mono text-slate-900">{mandate?.agreement_ref || '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Commission Release</dt>
                <dd className="mt-0.5 font-mono font-semibold text-[#0F766E] tabular-nums">
                  At {p.commission_release_pct ?? 25}% paid
                </dd>
              </div>
              {p.category === 'PLOTS' && !ratesHidden && (p.mrp_per_sqyd || p.price_per_sqyd || p.freelancer_rate_per_sqyd) && (
                <>
                  <div>
                    <dt className="text-slate-500">MRP / sq yd</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                      {(p.mrp_per_sqyd || p.price_per_sqyd)
                        ? formatINR(p.mrp_per_sqyd || p.price_per_sqyd || '0').replace(/\.00$/, '')
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Freelancer Rate / sq yd</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-[#EE2A24] tabular-nums">
                      {p.freelancer_rate_per_sqyd
                        ? formatINR(p.freelancer_rate_per_sqyd).replace(/\.00$/, '')
                        : '—'}
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt className="text-slate-500">Verified Docs</dt>
                <dd className="mt-0.5 font-mono text-slate-900 tabular-nums">
                  {p.verified_doc_count} / {p.total_doc_count}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Registered Leads</dt>
                <dd className="mt-0.5 font-mono text-slate-900 tabular-nums">{p.lead_count}</dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Uploaded Project Pictures & Brochure */}
        {(() => {
          const photos = (detail.media || []).filter((m) => m.media_type === 'PHOTO' && (m.url || m.asset_url || m.storage_key));
          const brochures = (detail.media || []).filter((m) => m.media_type === 'BROCHURE' && (m.url || m.asset_url || m.storage_key));
          if (photos.length === 0 && brochures.length === 0) return null;
          return (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Project Pictures &amp; Brochure
                </h2>
                <div className="flex flex-wrap gap-2">
                  {brochures.map((b) => {
                    const href = b.url || b.asset_url || b.storage_key || '';
                    return (
                      <a
                        key={b.media_id}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{b.title || 'View Brochure'}</span>
                      </a>
                    );
                  })}
                </div>
              </div>
              {photos.length > 0 && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {photos.map((ph) => {
                    const src = ph.url || ph.asset_url || ph.storage_key || '';
                    return (
                      <a
                        key={ph.media_id}
                        href={src}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                      >
                        <img
                          src={src}
                          alt={ph.title || p.project_name}
                          referrerPolicy="no-referrer"
                          className="h-28 w-full object-cover transition-transform group-hover:scale-105"
                        />
                        <p className="truncate px-2 py-1.5 text-[11px] text-slate-600">
                          {ph.title || 'Project picture'}
                        </p>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* Inline append inventory snapshot form */}
        {showNewSnapshot && (
          <form onSubmit={handleAddSnapshot} className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-5">
            <input required value={sUnitType} onChange={(e) => setSUnitType(e.target.value)} placeholder="Unit Type" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required type="number" min={0} value={sUnits} onChange={(e) => setSUnits(e.target.value)} placeholder="Units" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
            <input required value={sArea} onChange={(e) => setSArea(e.target.value)} placeholder="Area" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required value={sPriceFrom} onChange={(e) => setSPriceFrom(e.target.value)} placeholder="Price From" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
            <div className="flex gap-2">
              <input required value={sPriceTo} onChange={(e) => setSPriceTo(e.target.value)} placeholder="Price To" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              <button type="submit" className="whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white">Save</button>
            </div>
          </form>
        )}

        {/* Inline new mandate version form */}
        {showNewVersion && (
          <form onSubmit={handleAddMandateVersion} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Create Immutable Mandate Version</h3>
              <p className="text-xs text-slate-500">
                Activated versions are never edited. Leads submitted before this timestamp remain permanently locked to their earlier version.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <select value={mRateType} onChange={(e) => setMRateType(e.target.value as any)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                <option value="PERCENTAGE">Percentage</option>
                <option value="FIXED">Fixed</option>
                <option value="PER_SQYD">Per Sq Yd</option>
                <option value="PER_UNIT">Per Unit</option>
              </select>
              <input required value={mRateVal} onChange={(e) => setMRateVal(e.target.value)} placeholder="Rate Value" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              <select value={mBasis} onChange={(e) => setMBasis(e.target.value as any)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                <option value="BOOKING_VALUE">Booking Value</option>
                <option value="AMOUNT_COLLECTED">Amount Collected</option>
                <option value="REGISTERED_VALUE">Registered Value</option>
                <option value="AREA">Area</option>
                <option value="UNIT">Unit</option>
              </select>
              <input required value={mPartnerPct} onChange={(e) => setMPartnerPct(e.target.value)} placeholder="Partner Share %" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              <select value={mTrigger} onChange={(e) => setMTrigger(e.target.value as any)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                <option value="BOOKING">Booking</option>
                <option value="COLLECTION_THRESHOLD">Collection Threshold</option>
                <option value="REGISTRATION">Registration</option>
              </select>
              <input required type="number" min={7} max={365} value={mProtDays} onChange={(e) => setMProtDays(e.target.value)} placeholder="Protection Days" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
            </div>
            <div className="flex flex-wrap gap-3">
              <input required value={mNote} onChange={(e) => setMNote(e.target.value)} placeholder="Change approval rationale (e.g. Q1 revised slab)" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <button type="submit" className="whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white">Activate Version</button>
            </div>
          </form>
        )}

        {/* Mandate Versions Table */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Commission Mandate Versions (Immutable History)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Version</th>
                  <th className="px-4 py-2.5 font-medium">Rate</th>
                  <th className="px-4 py-2.5 font-medium">Basis</th>
                  <th className="px-4 py-2.5 font-medium">Split (Partner / Platform)</th>
                  <th className="px-4 py-2.5 font-medium">Trigger</th>
                  <th className="px-4 py-2.5 font-medium">Protection</th>
                  <th className="px-4 py-2.5 font-medium">Locked Leads</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(mandate?.versions || []).map((v) => {
                  const hidden = Boolean(detail.rates_hidden || ratesHidden || v.rate_value === null);
                  return (
                    <tr key={v.mandate_version_id}>
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                        v{v.version_no}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-900 tabular-nums">
                        {hidden ? (
                          <span className="font-sans text-[11px] font-bold text-[#EE2A24]">
                            Best commission in the market
                          </span>
                        ) : (
                          formatRate(v.rate_type, v.rate_value!)
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{humanize(v.calculation_basis)}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 tabular-nums">
                        {hidden || v.partner_share_pct === null || v.platform_fee_pct === null ? (
                          <button
                            type="button"
                            onClick={onOpenAuth}
                            className="inline-flex items-center gap-1 font-sans text-[11px] font-bold text-[#8A6A12] hover:underline"
                          >
                            <Lock className="h-3 w-3" />
                            <span>Login to get best deals</span>
                          </button>
                        ) : (
                          `${v.partner_share_pct}% / ${v.platform_fee_pct}%`
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{humanize(v.trigger_code)}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 tabular-nums">
                        {v.protection_days}d
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-900 tabular-nums">
                        {v.locked_lead_count ?? 0}
                      </td>
                      <td className={`px-4 py-2.5 font-medium ${v.status === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-500'}`}>
                        {humanize(v.status)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Inventory Snapshots & Documents */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Inventory Snapshots ({detail.inventory_snapshots.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Unit Type</th>
                    <th className="px-4 py-2.5 text-right font-medium">Units</th>
                    <th className="px-4 py-2.5 font-medium">Price Range</th>
                    <th className="px-4 py-2.5 font-medium">As Of</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.inventory_snapshots.map((s) => (
                    <tr key={s.inventory_id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {s.unit_type}
                        <span className="block text-[11px] font-normal text-slate-500">{s.area_sqft}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                        {s.available_units}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 tabular-nums">
                        {detail.rates_hidden || ratesHidden || s.price_from === null || s.price_to === null ? (
                          <button
                            type="button"
                            onClick={onOpenAuth}
                            className="inline-flex items-center gap-1 font-sans text-[11px] font-bold text-[#8A6A12] hover:underline"
                          >
                            <Lock className="h-3 w-3" />
                            <span>Login for special price</span>
                          </button>
                        ) : (
                          `${formatINRCompact(s.price_from)} – ${formatINRCompact(s.price_to)}`
                        )}
                      </td>
                      <td className={`px-4 py-2.5 font-mono tabular-nums ${s.is_stale ? 'text-amber-700' : 'text-slate-600'}`}>
                        {formatDate(s.as_of_at)}
                        {s.is_stale ? ' · stale' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
            <h2 className="text-sm font-semibold text-slate-900">Compliance Documents</h2>
            <ul className="mt-4 divide-y divide-slate-100 text-xs">
              {detail.documents.map((doc) => (
                <li key={doc.document_id} className="flex items-start justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium text-slate-900">{doc.title}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {humanize(doc.document_type)} · Valid until {doc.valid_until}
                    </p>
                  </div>
                  <span className={`shrink-0 font-medium ${doc.status === 'VERIFIED' ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {humanize(doc.status)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Plot-by-plot or High-Rise/Low-Rise unit inventory grid */}
        {p.category === 'PLOTS' ? (
          <PlotInventoryView
            user={user}
            builderScope={builderScope}
            fixedProjectId={p.project_id}
            onOpenAuth={onOpenAuth}
            onDataChanged={() => {
              loadDetail(p.project_id);
              onDataChanged();
            }}
          />
        ) : (
          <TowerInventoryView
            user={user}
            builderScope={builderScope}
            fixedProjectId={p.project_id}
            onOpenAuth={onOpenAuth}
            onDataChanged={() => {
              loadDetail(p.project_id);
              onDataChanged();
            }}
          />
        )}
        {showEditProject && (
          <EditProjectModal
            project={{
              project_id: p.project_id,
              project_name: p.project_name,
              category: p.category,
              build_type: p.build_type,
              city: p.city,
              address: p.address,
              rera_ref: p.rera_ref,
              summary: p.summary,
              commission_release_pct: p.commission_release_pct,
              price_per_sqyd: p.price_per_sqyd,
              mrp_per_sqyd: p.mrp_per_sqyd,
              freelancer_rate_per_sqyd: p.freelancer_rate_per_sqyd,
              route: mandate?.route || 'PLATFORM_MEDIATED',
              rate_type: activeVer?.rate_type || 'PERCENTAGE',
              rate_value: activeVer?.rate_value || '',
              partner_share_pct: activeVer?.partner_share_pct || '90.00',
              protection_days: activeVer?.protection_days || 90,
              trigger_code: activeVer?.trigger_code || 'BOOKING',
              status: p.status,
            }}
            onClose={() => setShowEditProject(false)}
            onSaved={(result) => {
              setNotice(result?.message || 'Project details and rate updated.');
              loadDetail(p.project_id);
              loadProjects();
              onDataChanged();
            }}
          />
        )}
      </div>
    );
  }

  const cities = Array.from(new Set(projects.map((p) => p.city)));

  const addProjectFormEl = (
    <form
      id="dealkarta-add-project-section"
      onSubmit={handleCreateProject}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
    >
      <div>
        <h2 className="text-sm font-semibold text-slate-900">
          {builderLayout ? 'Add New Project' : 'Onboard RERA-Verified Project'}
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Builder submissions are saved for review and go live after approval by DealKarta Master/Admin.
        </p>
      </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input required value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Project Name" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <select required value={pBuilder} onChange={(e) => setPBuilder(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {builders.map((b) => (
                <option key={b.builder_id} value={b.builder_id}>{b.brand_name}</option>
              ))}
            </select>
            <select value={pCategory} onChange={(e) => setPCategory(e.target.value as any)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              <option value="RESIDENTIAL">Residential</option>
              <option value="COMMERCIAL">Commercial</option>
              <option value="VILLAS">Villas</option>
              <option value="PLOTS">Plots</option>
            </select>
            <input required value={pCity} onChange={(e) => setPCity(e.target.value)} placeholder="City" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required value={pAddress} onChange={(e) => setPAddress(e.target.value)} placeholder="Full Address" className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2" />
            <input required value={pRera} onChange={(e) => setPRera(e.target.value)} placeholder="RERA Reference" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
            <select value={pRoute} onChange={(e) => setPRoute(e.target.value as any)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              <option value="PLATFORM_MEDIATED">Platform Mediated</option>
              <option value="DIRECT_BUILDER">Direct Builder</option>
            </select>
            {(() => {
              const mrpNum = Number(pMrpSqyd);
              const freeNum = Number(pFreelancerRateSqyd);
              const plotSpreadActive =
                pCategory === 'PLOTS' &&
                pMrpSqyd.trim() !== '' &&
                pFreelancerRateSqyd.trim() !== '' &&
                Number.isFinite(mrpNum) &&
                Number.isFinite(freeNum) &&
                mrpNum > 0 &&
                freeNum > 0;
              const spreadVal = plotSpreadActive ? mrpNum - freeNum : null;
              const spreadBad = plotSpreadActive && mrpNum <= freeNum;
              return (
                <>
                  <select
                    value={plotSpreadActive ? 'PER_SQYD' : pRateType}
                    disabled={plotSpreadActive}
                    onChange={(e) => setPRateType(e.target.value as any)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-100 disabled:text-slate-600"
                  >
                    <option value="PERCENTAGE">Percentage</option>
                    <option value="FIXED">Fixed</option>
                    <option value="PER_SQYD">Per Sq Yd</option>
                    <option value="PER_UNIT">Per Unit</option>
                  </select>
                  {plotSpreadActive ? (
                    <div
                      className={`flex items-center rounded-lg border px-3 py-2 font-mono text-xs font-bold tabular-nums ${
                        spreadBad
                          ? 'border-red-300 bg-red-50 text-red-700'
                          : 'border-[#0F766E]/40 bg-[#F2FAF8] text-[#0F766E]'
                      }`}
                    >
                      {spreadBad
                        ? 'MRP must exceed rate'
                        : `Rate: ${formatINR(spreadVal || 0).replace(/\.00$/, '')} / sq yd`}
                    </div>
                  ) : (
                    <input
                      required
                      value={pRateVal}
                      onChange={(e) => setPRateVal(e.target.value)}
                      placeholder="Rate Value"
                      className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                    />
                  )}
                </>
              );
            })()}
            {pCategory === 'PLOTS' ? (
              <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2 lg:col-span-2">
                <div>
                  <label htmlFor="p-mrp-sqyd" className="mb-1 block text-[11px] font-medium text-slate-600">
                    MRP per sq yd (₹)
                  </label>
                  <input
                    id="p-mrp-sqyd"
                    value={pMrpSqyd}
                    onChange={(e) => setPMrpSqyd(e.target.value)}
                    placeholder="e.g. 16000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="p-freelancer-sqyd" className="mb-1 block text-[11px] font-medium text-slate-600">
                    Freelancer Rate to Offer per sq yd (₹)
                  </label>
                  <input
                    id="p-freelancer-sqyd"
                    value={pFreelancerRateSqyd}
                    onChange={(e) => setPFreelancerRateSqyd(e.target.value)}
                    placeholder="e.g. 14000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>
            ) : (
              <select
                value={pBuildType}
                onChange={(e) => setPBuildType(e.target.value as 'HIGH_RISE' | 'LOW_RISE')}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="HIGH_RISE">High-Rise (Towers)</option>
                <option value="LOW_RISE">Low-Rise (Floors / Villas)</option>
              </select>
            )}
            <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 sm:col-span-2 lg:col-span-2">
              <label htmlFor="p-commission-release" className="shrink-0 text-[11px] font-medium text-slate-600">
                Commission Release at Client Payment (%):
              </label>
              <input
                id="p-commission-release"
                type="number"
                required
                min={1}
                max={100}
                step={1}
                value={pCommissionReleasePct}
                onChange={(e) => setPCommissionReleasePct(e.target.value)}
                className="w-20 rounded border border-slate-200 px-2 py-0.5 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
              <span className="text-[11px] text-slate-500">%</span>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Project Summary</label>
            <textarea
              rows={2}
              maxLength={400}
              value={pSummary}
              onChange={(e) => setPSummary(e.target.value)}
              placeholder="Short highlight of towers, plots, amenities, location connectivity, and handover timeline..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          {/* Pictures & Brochure Uploads */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 md:grid-cols-2">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900">Project Pictures</p>
                  <p className="text-[11px] text-slate-500">JPG, PNG, or WebP (max 8 MB each, up to 12 photos)</p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>{uploadingPhotos ? 'Uploading...' : 'Upload Pictures'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={uploadingPhotos || pPhotos.length >= 12}
                    onChange={handleUploadPictures}
                    className="hidden"
                  />
                </label>
              </div>
              {pPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {pPhotos.map((ph, idx) => (
                    <div key={ph.url} className="relative overflow-hidden rounded-lg border border-slate-200 bg-white">
                      <img src={ph.url} alt={ph.title} className="h-16 w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setPPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute right-1 top-1 rounded-full bg-slate-900/75 p-0.5 text-white hover:bg-slate-900"
                        aria-label="Remove picture"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900">Project Brochure</p>
                  <p className="text-[11px] text-slate-500">PDF (max 10 MB) or image (max 8 MB)</p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingBrochure ? 'Uploading...' : pBrochure ? 'Replace Brochure' : 'Upload Brochure'}</span>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    disabled={uploadingBrochure}
                    onChange={handleUploadBrochure}
                    className="hidden"
                  />
                </label>
              </div>
              {pBrochure && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs">
                  <a
                    href={pBrochure.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[#0F766E] hover:underline"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{pBrochure.title}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setPBrochure(null)}
                    className="shrink-0 text-slate-400 hover:text-red-600"
                    aria-label="Remove brochure"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            {!builderLayout && (
              <button
                type="button"
                onClick={() => setShowNewProject(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={uploadingPhotos || uploadingBrochure}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white disabled:opacity-60"
            >
              Submit Project for Approval
            </button>
          </div>
        </form>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {builderLayout ? 'Your Projects' : 'Projects & Commission Mandates'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {builderLayout
              ? 'View your projects at the top, add a new project in the middle, and assign managers at the bottom.'
              : 'RERA-verified developer inventory with timestamped snapshots and immutable versioned commercial terms.'}
          </p>
        </div>

        {canManageProjects ? (
          <button
            type="button"
            onClick={() => {
              if (builderLayout) {
                document
                  .getElementById('dealkarta-add-project-section')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              } else {
                setShowNewProject((v) => !v);
              }
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C81E19]"
          >
            <Plus className="h-4 w-4" />
            <span>Add Project</span>
          </button>
        ) : !user ? (
          <button
            type="button"
            onClick={onOpenAuth}
            className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            Sign in to Manage Projects
          </button>
        ) : null}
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

      {!builderLayout && showNewProject && addProjectFormEl}

      {/* Search and filter bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadProjects()}
            placeholder="Search by project name, city, or RERA ID..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-slate-900"
          />
        </div>
        <select value={city} onChange={(e) => setCity(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800">
          <option value="all">All Cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {['ALL', 'RESIDENTIAL', 'COMMERCIAL', 'VILLAS', 'PLOTS'].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                category === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat === 'ALL' ? 'All' : humanize(cat)}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-56 animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-900">No projects match the current filters.</p>
          <button
            type="button"
            onClick={() => {
              setCity('all');
              setCategory('ALL');
              setQuery('');
            }}
            className="mt-3 text-xs font-medium text-slate-700 underline"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {projects.map((p) => {
            const mv = p.active_mandate_version;
            const stale = p.latest_inventory?.is_stale;
            return (
              <button
                key={p.project_id}
                type="button"
                onClick={() => loadDetail(p.project_id)}
                className={`group grid grid-cols-1 overflow-hidden rounded-xl border bg-white text-left transition-colors hover:border-slate-400 sm:grid-cols-12 ${
                  p.is_new_project ? 'border-[#EE2A24]/45 ring-1 ring-[#EE2A24]/15' : 'border-slate-200'
                }`}
              >
                <div className="relative min-h-[180px] bg-slate-100 sm:col-span-5">
                  <div className="absolute inset-0 flex items-center justify-center text-slate-300">
                    <Building2 className="h-8 w-8" />
                  </div>
                  {p.cover_image_url && (
                    <img
                      src={p.cover_image_url}
                      alt={p.project_name}
                      referrerPolicy="no-referrer"
                      className="relative h-full w-full object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  )}
                  <NewProjectBannerBadge isNew={p.is_new_project} until={p.new_project_until} variant="card" />
                </div>
                <div className="flex flex-col justify-between p-5 sm:col-span-7">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs text-slate-500">
                        {p.builder_name} · {p.city} · {humanize(p.category)}
                      </p>
                      {p.status === 'PENDING_APPROVAL' && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          Pending
                        </span>
                      )}
                      {p.status === 'REJECTED' && (
                        <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                          Rejected
                        </span>
                      )}
                      {p.pending_change_request && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          Edits pending
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1 text-base font-semibold text-slate-900 group-hover:underline">
                      {p.project_name}
                    </h2>
                    <p className="mt-1 font-mono text-[11px] text-slate-500 truncate">{p.rera_ref}</p>
                    <p className="mt-2 line-clamp-2 text-xs text-slate-600">{p.summary}</p>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs">
                    {!ratesHidden && !p.rates_hidden && mv?.rate_value !== null && mv?.rate_value !== undefined ? (
                      <div>
                        <dt className="text-slate-500">Mandate v{mv.version_no || 1}</dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatRate(mv.rate_type, mv.rate_value)} · {mv.partner_share_pct || '90'}% split
                        </dd>
                      </div>
                    ) : (
                      <div>
                        <dt className="text-[10px] font-bold uppercase tracking-wide text-[#EE2A24]">
                          Best commission in the market
                        </dt>
                        <dd className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-[#8A6A12]">
                          <Lock className="h-3 w-3 shrink-0" />
                          <span>Login to get best deals</span>
                        </dd>
                      </div>
                    )}
                    <div className="text-right">
                      <dt className="text-slate-500">Available Inventory</dt>
                      <dd className={`font-mono font-medium tabular-nums ${stale ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {p.category === 'PLOTS' && (p.plot_count || 0) > 0
                          ? `${p.available_plot_count || 0} plots available`
                          : p.category !== 'PLOTS' && (p.tower_unit_count || 0) > 0
                          ? `${p.available_tower_unit_count || 0} units available`
                          : p.latest_inventory
                          ? `${p.latest_inventory.available_units} units${stale ? ' · stale' : ''}`
                          : 'Pending'}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px]">
                    <span className="text-slate-500">Commission Release</span>
                    <span className="font-semibold text-[#0F766E]">
                      At {p.commission_release_pct ?? 25}% client paid
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {builderLayout && (
        <div className="space-y-8 border-t border-slate-200 pt-6">
          {/* Middle: Add Project */}
          {canManageProjects && addProjectFormEl}

          {/* Bottom: Assign a Manager */}
          {user && <BuilderManagersSection user={user} />}
        </div>
      )}
    </div>
  );
}
