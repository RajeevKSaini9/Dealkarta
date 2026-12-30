import { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Pencil,
  Percent,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiFetch, formatINR, humanize } from '../lib/api';
import type { AuthUser, ProjectChangeRequestSummary } from '../types';
import { EditProjectModal, type EditableProjectData } from './EditProjectModal';
import { PlotInventoryView } from './PlotInventoryView';
import { TowerInventoryView } from './TowerInventoryView';

interface BuilderViewProps {
  user: AuthUser | null;
  onOpenAuth: () => void;
  onDataChanged: () => void;
}

interface BuilderProjectSetting extends EditableProjectData {
  project_id: string;
  project_name: string;
  builder_name: string;
  city: string;
  category: string;
  status: string;
  commission_release_pct: number;
  price_per_sqyd?: string | null;
  mrp_per_sqyd?: string | null;
  freelancer_rate_per_sqyd?: string | null;
  booked_count: number;
  available_inventory_count?: number;
  booked_inventory_count?: number;
  sold_inventory_count?: number;
  pending_change_request?: ProjectChangeRequestSummary | null;
}

export function BuilderView({ user, onOpenAuth, onDataChanged }: BuilderViewProps) {
  const [builderProjects, setBuilderProjects] = useState<BuilderProjectSetting[]>([]);
  const [releaseDrafts, setReleaseDrafts] = useState<Record<string, string>>({});
  const [savingReleaseId, setSavingReleaseId] = useState<string | null>(null);
  const [mrpDrafts, setMrpDrafts] = useState<Record<string, string>>({});
  const [freelancerDrafts, setFreelancerDrafts] = useState<Record<string, string>>({});
  const [savingPricingId, setSavingPricingId] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<BuilderProjectSetting | null>(null);

  const [sectionNotice, setSectionNotice] = useState('');
  const [sectionError, setSectionError] = useState('');

  const [inventoryRefreshKey, setInventoryRefreshKey] = useState(0);
  const [inventoryTab, setInventoryTab] = useState<'towers' | 'plots'>('towers');

  async function loadBuilderWorkspace() {
    if (!user) {
      setBuilderProjects([]);
      return;
    }

    apiFetch<{ projects: BuilderProjectSetting[] }>('/api/builder/projects')
      .then((res) => {
        setBuilderProjects(res.projects);
        const drafts: Record<string, string> = {};
        const nextMrp: Record<string, string> = {};
        const nextFree: Record<string, string> = {};
        for (const proj of res.projects) {
          drafts[proj.project_id] = String(proj.commission_release_pct ?? 25);
          nextMrp[proj.project_id] = proj.mrp_per_sqyd || proj.price_per_sqyd || '';
          nextFree[proj.project_id] = proj.freelancer_rate_per_sqyd || '';
        }
        setReleaseDrafts(drafts);
        setMrpDrafts(nextMrp);
        setFreelancerDrafts(nextFree);
      })
      .catch(() => {
        setBuilderProjects([]);
      });
  }

  useEffect(() => {
    loadBuilderWorkspace();
  }, [user?.user_id]);

  async function handleSaveReleasePct(project: BuilderProjectSetting) {
    const raw = Number(releaseDrafts[project.project_id] ?? project.commission_release_pct);
    if (!Number.isFinite(raw) || raw < 1 || raw > 100) {
      setSectionError('Commission release percentage must be between 1 and 100.');
      return;
    }
    setSectionError('');
    setSectionNotice('');
    setSavingReleaseId(project.project_id);
    try {
      const nextPct = Math.round(raw);
      const res = await apiFetch<{ pending_approval?: boolean; message?: string }>(
        `/api/projects/${project.project_id}/commission-release`,
        {
          method: 'PATCH',
          body: JSON.stringify({ commission_release_pct: nextPct }),
        }
      );
      setSectionNotice(
        res.message ||
          `Commission release updated to ${nextPct}% client payment for ${project.project_name}.`
      );
      await loadBuilderWorkspace();
      onDataChanged();
    } catch (err) {
      setSectionError(err instanceof Error ? err.message : 'Unable to update release percentage.');
    } finally {
      setSavingReleaseId(null);
    }
  }

  async function handleSavePlotPricing(project: BuilderProjectSetting) {
    const mrpVal = (mrpDrafts[project.project_id] || '').trim();
    const freelancerVal = (freelancerDrafts[project.project_id] || '').trim();
    const mrpNum = Number(mrpVal);
    const freeNum = Number(freelancerVal);
    if (mrpVal && freelancerVal && Number.isFinite(mrpNum) && Number.isFinite(freeNum) && mrpNum <= freeNum) {
      setSectionError('MRP per sq yd must be greater than the freelancer rate per sq yd.');
      return;
    }
    setSectionError('');
    setSectionNotice('');
    setSavingPricingId(project.project_id);
    try {
      const res = await apiFetch<{
        rate_value?: string | null;
        pending_approval?: boolean;
        message?: string;
      }>(`/api/projects/${project.project_id}/plot-pricing`, {
        method: 'PATCH',
        body: JSON.stringify({
          mrp_per_sqyd: mrpVal,
          freelancer_rate_per_sqyd: freelancerVal,
        }),
      });
      setSectionNotice(
        res.message ||
          (res.rate_value
            ? `Plot pricing updated for ${project.project_name}. Rate value auto-set to ${formatINR(res.rate_value).replace(/\.00$/, '')} / sq yd (MRP − Freelancer).`
            : `Plot pricing updated for ${project.project_name}.`)
      );
      setInventoryRefreshKey((k) => k + 1);
      await loadBuilderWorkspace();
      onDataChanged();
    } catch (err) {
      setSectionError(err instanceof Error ? err.message : 'Unable to update plot pricing.');
    } finally {
      setSavingPricingId(null);
    }
  }

  const totalAvailable = builderProjects.reduce(
    (sum, p) => sum + Number(p.available_inventory_count || 0),
    0
  );
  const totalBooked = builderProjects.reduce(
    (sum, p) => sum + Number(p.booked_inventory_count || 0),
    0
  );
  const totalSold = builderProjects.reduce(
    (sum, p) => sum + Number(p.sold_inventory_count || 0),
    0
  );

  return (
    <div className="space-y-8">
      {/* Builder Home Intro (for logged-in builders: live counts of their projects & inventory) */}
      {user ? (
        <section className="overflow-hidden rounded-3xl bg-[#0F172A] px-6 py-8 text-white sm:px-10">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#F5D061]">Builder Home</p>
              <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
                Your Projects &amp; Inventory
              </h1>
              <p className="mt-1.5 text-sm text-slate-300">
                Track only your own projects along with Available, Booked, and Sold inventory through DealKarta.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Projects', value: builderProjects.length, accent: 'text-white' },
                { label: 'Available', value: totalAvailable, accent: 'text-emerald-300' },
                { label: 'Booked', value: totalBooked, accent: 'text-[#F5D061]' },
                { label: 'Sold', value: totalSold, accent: 'text-red-300' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-2xl bg-white/10 px-4 py-3 text-center ring-1 ring-white/15"
                >
                  <p className={`font-mono text-xl font-extrabold tabular-nums ${stat.accent}`}>
                    {stat.value}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-300">{stat.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section className="overflow-hidden rounded-3xl bg-[#0F172A] px-6 py-12 text-white sm:px-10 md:py-16">
          <div className="grid items-end gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <p className="text-sm font-bold uppercase tracking-wider text-[#F5D061]">Builder portal</p>
              <h1 className="mt-3 text-3xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
                Put your inventory in front of{' '}
                <span className="text-[#EE2A24]">thousands of freelancers.</span>
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
                List RERA-verified projects and units, manage available, booked, and sold inventory, and assign managers with DealKarta. Need onboarding help? Email{' '}
                <a href="mailto:info@dealkarta.com" className="font-semibold text-[#F5D061] underline-offset-2 hover:underline">
                  info@dealkarta.com
                </a>
                .
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3 lg:col-span-5">
              {[
                { icon: Users, title: 'Freelancer network' },
                { icon: ShieldCheck, title: 'Verified listings' },
                { icon: Building2, title: 'Dedicated managers' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15"
                  >
                    <Icon className="h-5 w-5 text-[#F5D061]" />
                    <p className="mt-2 font-semibold">{item.title}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0F172A]">Onboard as a Verified Developer</h2>
            <p className="mt-1 text-sm text-slate-600">
              Sign in to manage your projects, update pricing, and view your available, booked, and sold inventory.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="whitespace-nowrap rounded-full bg-[#EE2A24] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#C81E19]"
          >
            Sign In to Builder Portal
          </button>
        </div>
      )}

      {sectionNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{sectionNotice}</span>
        </div>
      )}
      {sectionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          {sectionError}
        </div>
      )}

      {/* Your Projects (strictly own projects) */}
      {user && (
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#0F172A]">
                <Percent className="h-4 w-4 text-[#0F766E]" />
                <span>Your Projects ({builderProjects.length})</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Manage details, pricing, and commission release threshold for your own projects.
              </p>
            </div>
          </div>

          {builderProjects.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500">
              No projects added yet. Open the <strong>Projects</strong> tab in the sidebar to add your first project.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {builderProjects.map((proj) => {
                const draftMrp = mrpDrafts[proj.project_id] ?? '';
                const draftFree = freelancerDrafts[proj.project_id] ?? '';
                const mrpNum = Number(draftMrp);
                const freeNum = Number(draftFree);
                const showSpread =
                  proj.category === 'PLOTS' &&
                  draftMrp.trim() !== '' &&
                  draftFree.trim() !== '' &&
                  Number.isFinite(mrpNum) &&
                  Number.isFinite(freeNum) &&
                  mrpNum > 0 &&
                  freeNum > 0;
                const spreadVal = showSpread ? mrpNum - freeNum : null;
                const spreadInvalid = showSpread && mrpNum <= freeNum;
                return (
                  <div key={proj.project_id} className="space-y-3 px-6 py-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-[#0F172A]">{proj.project_name}</p>
                          {proj.pending_change_request && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Pending admin approval
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingProject(proj)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit Details &amp; Rate</span>
                          </button>
                        </div>
                        {proj.pending_change_request && (
                          <p className="mt-1 text-[11px] font-medium text-amber-800">
                            Changes awaiting admin review ({proj.pending_change_request.changed_fields.map((f) => humanize(f)).join(', ')}). Live project details remain unchanged until approved.
                          </p>
                        )}
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {proj.city} · {humanize(proj.category)} · {humanize(proj.status)} ·{' '}
                          <span className="font-semibold text-[#0F766E]">
                            {proj.available_inventory_count || 0} available
                          </span>{' '}
                          ·{' '}
                          <span className="font-semibold text-amber-700">
                            {proj.booked_inventory_count || 0} booked
                          </span>{' '}
                          ·{' '}
                          <span className="font-semibold text-red-700">
                            {proj.sold_inventory_count || 0} sold
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <label
                          htmlFor={`rel-${proj.project_id}`}
                          className="whitespace-nowrap text-[11px] font-medium text-slate-600"
                        >
                          Release at
                        </label>
                        <input
                          id={`rel-${proj.project_id}`}
                          type="number"
                          min={1}
                          max={100}
                          step={1}
                          value={releaseDrafts[proj.project_id] ?? String(proj.commission_release_pct)}
                          onChange={(e) =>
                            setReleaseDrafts((prev) => ({
                              ...prev,
                              [proj.project_id]: e.target.value,
                            }))
                          }
                          className="w-16 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                        />
                        <span className="text-[11px] text-slate-500">% paid</span>
                        <button
                          type="button"
                          disabled={savingReleaseId === proj.project_id}
                          onClick={() => handleSaveReleasePct(proj)}
                          className="whitespace-nowrap rounded-lg bg-[#0F766E] px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#0D625B] disabled:opacity-50"
                        >
                          {savingReleaseId === proj.project_id ? 'Saving...' : 'Save %'}
                        </button>
                      </div>
                    </div>

                    {proj.category === 'PLOTS' && (
                      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <div>
                          <label
                            htmlFor={`mrp-${proj.project_id}`}
                            className="mb-1 block text-[11px] font-medium text-slate-600"
                          >
                            MRP per sq yd (₹)
                          </label>
                          <input
                            id={`mrp-${proj.project_id}`}
                            type="text"
                            value={draftMrp}
                            onChange={(e) =>
                              setMrpDrafts((prev) => ({
                                ...prev,
                                [proj.project_id]: e.target.value,
                              }))
                            }
                            placeholder="e.g. 16000"
                            className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`free-${proj.project_id}`}
                            className="mb-1 block text-[11px] font-medium text-slate-600"
                          >
                            Freelancer rate to offer per sq yd (₹)
                          </label>
                          <input
                            id={`free-${proj.project_id}`}
                            type="text"
                            value={draftFree}
                            onChange={(e) =>
                              setFreelancerDrafts((prev) => ({
                                ...prev,
                                [proj.project_id]: e.target.value,
                              }))
                            }
                            placeholder="e.g. 14000"
                            className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                          />
                        </div>
                        <div>
                          <span className="mb-1 block text-[11px] font-medium text-[#0F766E]">
                            Rate Value (MRP − Freelancer)
                          </span>
                          <div
                            className={`flex h-[30px] items-center rounded-lg border px-2.5 font-mono text-xs font-bold tabular-nums ${
                              spreadInvalid
                                ? 'border-red-300 bg-red-50 text-red-700'
                                : 'border-[#0F766E]/30 bg-white text-[#0F766E]'
                            }`}
                          >
                            {spreadInvalid
                              ? 'MRP must exceed rate'
                              : spreadVal !== null
                              ? `${formatINR(spreadVal).replace(/\.00$/, '')} / sq yd`
                              : '—'}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={savingPricingId === proj.project_id || spreadInvalid}
                          onClick={() => handleSavePlotPricing(proj)}
                          className="whitespace-nowrap rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                        >
                          {savingPricingId === proj.project_id ? 'Saving...' : 'Save Plot Rates'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Available, Booked & Sold Inventory Switcher */}
      {user && (
        <div className="space-y-4">
          <div className="flex w-fit flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setInventoryTab('towers')}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                inventoryTab === 'towers'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              High-Rise &amp; Low-Rise Units
            </button>
            <button
              type="button"
              onClick={() => setInventoryTab('plots')}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                inventoryTab === 'plots'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Plotting Inventory
            </button>
          </div>

          {inventoryTab === 'towers' ? (
            <TowerInventoryView
              key={`towers-${inventoryRefreshKey}`}
              user={user}
              builderScope
              onOpenAuth={onOpenAuth}
              onDataChanged={() => {
                loadBuilderWorkspace();
                onDataChanged();
              }}
            />
          ) : (
            <PlotInventoryView
              key={`plots-${inventoryRefreshKey}`}
              user={user}
              builderScope
              onOpenAuth={onOpenAuth}
              onDataChanged={() => {
                loadBuilderWorkspace();
                onDataChanged();
              }}
            />
          )}
        </div>
      )}

      {editingProject && (
        <EditProjectModal
          project={editingProject}
          onClose={() => setEditingProject(null)}
          onSaved={(result) => {
            setSectionNotice(
              result?.message ||
                `Project "${editingProject.project_name}" details and rates updated.`
            );
            setInventoryRefreshKey((k) => k + 1);
            loadBuilderWorkspace();
            onDataChanged();
          }}
        />
      )}
    </div>
  );
}
