import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { FileSpreadsheet, Lock, Plus, Trash2 } from 'lucide-react';
import { apiFetch, formatINR, hasUserPerm, humanize } from '../lib/api';
import type { AuthUser, PlotProjectSummary, PlotStatus, PlotUnit, PlotsResponse } from '../types';

interface PlotInventoryViewProps {
  user: AuthUser | null;
  fixedProjectId?: string;
  onOpenAuth: () => void;
  onDataChanged: () => void;
  onRequestAddProject?: () => void;
}

const STATUS_OPTIONS: Array<{ value: PlotStatus; label: string }> = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'REQUESTED', label: 'Requested' },
  { value: 'BOOKED', label: 'Booked' },
  { value: 'SOLD', label: 'Sold' },
];

function parseCsvRows(raw: string): Array<{ plot_no: string; size_sqyd: number; status: PlotStatus }> {
  const clean = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
  const parsed: Array<{ plot_no: string; size_sqyd: number; status: PlotStatus }> = [];

  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^["']|["']$/g, ''));
    if (cols.length < 2) continue;
    const first = cols[0];
    const second = cols[1];
    // Skip header row if detected
    if (
      i === 0 &&
      /plot/i.test(first) &&
      (/size|area|sq/i.test(second) || Number.isNaN(Number(second)))
    ) {
      continue;
    }
    const size = Number(second.replace(/[^0-9.]/g, ''));
    if (!first || !Number.isFinite(size) || size <= 0) continue;
    const rawStatus = (cols[2] || 'AVAILABLE').toUpperCase();
    const status: PlotStatus =
      rawStatus === 'REQUESTED' || rawStatus === 'BOOKED' || rawStatus === 'SOLD'
        ? rawStatus
        : 'AVAILABLE';
    parsed.push({ plot_no: first.slice(0, 32), size_sqyd: size, status });
  }
  return parsed;
}

export function PlotInventoryView({
  user,
  fixedProjectId,
  onOpenAuth,
  onDataChanged,
  onRequestAddProject,
}: PlotInventoryViewProps) {
  const [projects, setProjects] = useState<PlotProjectSummary[]>([]);
  const [plots, setPlots] = useState<PlotUnit[]>([]);
  const [ratesHidden, setRatesHidden] = useState(!user);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [selectedProjectId, setSelectedProjectId] = useState(fixedProjectId || '');
  const [filterProjectId, setFilterProjectId] = useState(fixedProjectId || 'ALL');
  const [plotNo, setPlotNo] = useState('');
  const [sizeSqyd, setSizeSqyd] = useState('100');
  const [busy, setBusy] = useState(false);
  const [updatingPlotId, setUpdatingPlotId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const userCanUpload = hasUserPerm(user, 'manage_projects', 'OPS', 'BUILDER');

  async function loadPlots() {
    setLoading(true);
    setError('');
    try {
      const qs = fixedProjectId ? `?project_id=${encodeURIComponent(fixedProjectId)}` : '';
      const res = await apiFetch<PlotsResponse>(`/api/plots${qs}`);
      setProjects(res.projects);
      setPlots(res.plots);
      setRatesHidden(res.rates_hidden);
      if (fixedProjectId) {
        setSelectedProjectId(fixedProjectId);
        setFilterProjectId(fixedProjectId);
      } else if (!selectedProjectId && res.projects.length > 0) {
        const firstManageable = res.projects.find((p) => p.can_manage) || res.projects[0];
        setSelectedProjectId(firstManageable.project_id);
      } else if (
        selectedProjectId &&
        res.projects.length > 0 &&
        !res.projects.some((p) => p.project_id === selectedProjectId)
      ) {
        setSelectedProjectId(res.projects[0].project_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load plot inventory.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPlots();
  }, [user?.user_id, fixedProjectId]);

  const manageableProjects = projects.filter((p) => p.can_manage);
  const showUploadBar = userCanUpload && manageableProjects.length > 0;

  async function handleAddPlot(e: FormEvent) {
    e.preventDefault();
    if (!selectedProjectId) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await apiFetch('/api/plots', {
        method: 'POST',
        body: JSON.stringify({
          project_id: selectedProjectId,
          plot_no: plotNo.trim(),
          size_sqyd: Number(sizeSqyd),
          status: 'AVAILABLE',
        }),
      });
      setPlotNo('');
      setNotice(`Plot "${plotNo.trim()}" added to available inventory.`);
      await loadPlots();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add plot.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCsvFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedProjectId) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const text = await file.text();
      const rows = parseCsvRows(text);
      if (rows.length === 0) {
        setError('No valid rows found. Use CSV columns: plot_no,size_sqyd (optional status).');
        return;
      }
      const res = await apiFetch<{ added_count: number; skipped_duplicates: number }>(
        '/api/plots/bulk',
        {
          method: 'POST',
          body: JSON.stringify({ project_id: selectedProjectId, plots: rows }),
        }
      );
      setNotice(
        `Uploaded ${res.added_count} plot(s)${
          res.skipped_duplicates > 0 ? ` · skipped ${res.skipped_duplicates} duplicate(s)` : ''
        }.`
      );
      await loadPlots();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV upload failed.');
    } finally {
      setBusy(false);
    }
  }

  function handleDownloadTemplate() {
    const sample = 'plot_no,size_sqyd,status\nD-10,100,AVAILABLE\nD-11,150,AVAILABLE\nD-12,200,BOOKED\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dealkarta-plots-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleStatusChange(plot: PlotUnit, nextStatus: PlotStatus) {
    setError('');
    setNotice('');
    setUpdatingPlotId(plot.plot_id);
    try {
      await apiFetch(`/api/plots/${plot.plot_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setPlots((prev) =>
        prev.map((p) => (p.plot_id === plot.plot_id ? { ...p, status: nextStatus } : p))
      );
      setNotice(
        nextStatus === 'AVAILABLE'
          ? `Plot ${plot.plot_no} moved back to Available plots.`
          : `Plot ${plot.plot_no} marked ${humanize(nextStatus)} and moved to Booked & sold plots.`
      );
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update plot status.');
    } finally {
      setUpdatingPlotId(null);
    }
  }

  async function handleDeletePlot(plot: PlotUnit) {
    setError('');
    setNotice('');
    setUpdatingPlotId(plot.plot_id);
    try {
      await apiFetch(`/api/plots/${plot.plot_id}`, { method: 'DELETE' });
      setPlots((prev) => prev.filter((p) => p.plot_id !== plot.plot_id));
      setNotice(`Plot ${plot.plot_no} removed.`);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete plot.');
    } finally {
      setUpdatingPlotId(null);
    }
  }

  const visibleProjects =
    filterProjectId === 'ALL'
      ? projects
      : projects.filter((p) => p.project_id === filterProjectId);

  const visibleProjectIds = new Set(visibleProjects.map((p) => p.project_id));
  const filteredPlots = plots.filter((p) => visibleProjectIds.has(p.project_id));
  const availablePlotsCount = filteredPlots.filter((p) => p.status === 'AVAILABLE').length;
  const bookedOrSoldPlotsCount = filteredPlots.filter((p) => p.status !== 'AVAILABLE').length;

  function renderProjectSection(project: PlotProjectSummary, groupPlots: PlotUnit[], isBookedSection: boolean) {
    const statusLabel =
      project.status === 'ACTIVE'
        ? 'Selling'
        : project.status === 'PENDING_APPROVAL'
        ? 'Pending approval'
        : humanize(project.status);
    const badgeClass =
      project.status === 'ACTIVE'
        ? 'bg-[#E6F4F1] text-[#0F766E]'
        : project.status === 'PENDING_APPROVAL'
        ? 'bg-amber-100 text-amber-800'
        : 'bg-red-100 text-red-700';

    return (
      <div
        key={`${isBookedSection ? 'booked' : 'avail'}-${project.project_id}`}
        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h3 className="text-base font-bold text-[#0F172A]">
              {project.project_name}
              {!ratesHidden && project.price_per_sqyd ? (
                <span className="font-bold text-[#0F172A]">
                  {' '}
                  · {formatINR(project.price_per_sqyd).replace(/\.00$/, '')} / sq yd
                </span>
              ) : null}
            </h3>
            {ratesHidden && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#8A6A12] hover:underline"
              >
                <Lock className="h-3 w-3" />
                <span>Login for special price</span>
              </button>
            )}
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badgeClass}`}>
            {statusLabel}
          </span>
        </div>

        {groupPlots.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
            {isBookedSection
              ? 'No requested, booked, or sold plots yet.'
              : 'No available plots listed yet. Use "+ Add plot" or "Upload CSV" above.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {groupPlots.map((plot) => {
              const cardTint =
                plot.status === 'AVAILABLE'
                  ? 'border-[#C7E6DF] bg-[#F2FAF8]'
                  : plot.status === 'REQUESTED'
                  ? 'border-amber-200 bg-amber-50/70'
                  : plot.status === 'BOOKED'
                  ? 'border-slate-200 bg-slate-50'
                  : 'border-red-200/80 bg-red-50/50';
              const titleColor =
                plot.status === 'AVAILABLE'
                  ? 'text-[#0F766E]'
                  : plot.status === 'REQUESTED'
                  ? 'text-amber-800'
                  : plot.status === 'BOOKED'
                  ? 'text-slate-800'
                  : 'text-red-700';

              return (
                <div
                  key={plot.plot_id}
                  className={`rounded-xl border p-3.5 transition-colors ${cardTint}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className={`truncate text-sm font-bold ${titleColor}`}>
                        {plot.plot_no}
                      </p>
                      <p className="mt-0.5 text-xs text-[#0F766E]/80 tabular-nums">
                        {plot.size_sqyd} sq yd
                      </p>
                    </div>
                    {project.can_manage && (
                      <button
                        type="button"
                        disabled={updatingPlotId === plot.plot_id}
                        onClick={() => handleDeletePlot(plot)}
                        aria-label={`Delete plot ${plot.plot_no}`}
                        className="rounded-md p-1 text-slate-500 transition-colors hover:bg-white hover:text-red-600 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="mt-3">
                    {project.can_manage ? (
                      <select
                        value={plot.status}
                        disabled={updatingPlotId === plot.plot_id}
                        onChange={(e) => handleStatusChange(plot, e.target.value as PlotStatus)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-[#0F766E] disabled:opacity-60"
                      >
                        {STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800">
                        {humanize(plot.status)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F172A]">
            Plot Inventory
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Available plots only. A plot moves to Booked &amp; sold plots as soon as it is requested.
          </p>
        </div>
        {showUploadBar && (
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="text-xs font-medium text-[#0F766E] underline-offset-2 hover:underline"
          >
            Download CSV template
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Top Upload Bar matching requested layout */}
      {showUploadBar && (
        <form
          onSubmit={handleAddPlot}
          className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          {!fixedProjectId && (
            <div className="min-w-[190px]">
              <label className="mb-1 block text-[11px] font-medium text-slate-600">Project</label>
              <select
                required
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-slate-900"
              >
                {manageableProjects.map((p) => (
                  <option key={p.project_id} value={p.project_id}>
                    {p.project_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="w-36">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Plot no.</label>
            <input
              required
              value={plotNo}
              onChange={(e) => setPlotNo(e.target.value)}
              placeholder="e.g. D-10"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
            />
          </div>

          <div className="w-28">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Size (sq yd)</label>
            <input
              required
              type="number"
              min={1}
              step="any"
              value={sizeSqyd}
              onChange={(e) => setSizeSqyd(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#F5A623] px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-[#E09210] disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add plot</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Upload CSV</span>
          </button>
        </form>
      )}

      {/* Filter dropdown */}
      {!fixedProjectId && projects.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <select
            value={filterProjectId}
            onChange={(e) => setFilterProjectId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
          >
            <option value="ALL">All projects</option>
            {projects.map((p) => (
              <option key={p.project_id} value={p.project_id}>
                {p.project_name}
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-500 tabular-nums">
            {availablePlotsCount} available · {bookedOrSoldPlotsCount} booked &amp; sold
          </p>
        </div>
      )}

      {loading ? (
        <div className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
      ) : projects.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-slate-300 bg-white p-6">
          <div>
            <p className="text-sm font-semibold text-slate-900">No plotting projects yet</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Register a project with category <strong>Plots</strong> to unlock the plot-by-plot grid and CSV bulk upload.
            </p>
          </div>
          {onRequestAddProject && userCanUpload && (
            <button
              type="button"
              onClick={onRequestAddProject}
              className="rounded-lg bg-[#F5A623] px-4 py-2 text-xs font-bold text-slate-950 hover:bg-[#E09210]"
            >
              + Register Plotting Project
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Available plots section */}
          {visibleProjects.map((project) => {
            const avail = filteredPlots.filter(
              (pl) => pl.project_id === project.project_id && pl.status === 'AVAILABLE'
            );
            return renderProjectSection(project, avail, false);
          })}

          {/* Booked & sold plots section */}
          {bookedOrSoldPlotsCount > 0 && (
            <div className="space-y-3 pt-2">
              <h3 className="font-display text-sm font-bold text-slate-700">
                Booked &amp; sold plots ({bookedOrSoldPlotsCount})
              </h3>
              {visibleProjects.map((project) => {
                const nonAvail = filteredPlots.filter(
                  (pl) => pl.project_id === project.project_id && pl.status !== 'AVAILABLE'
                );
                if (nonAvail.length === 0) return null;
                return renderProjectSection(project, nonAvail, true);
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
