import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Building2, FileSpreadsheet, Lock, Plus, Trash2 } from 'lucide-react';
import { apiFetch, formatINR, hasUserPerm, humanize } from '../lib/api';
import type {
  AuthUser,
  PlotStatus,
  TowerProjectSummary,
  TowerUnit,
  TowerUnitsResponse,
} from '../types';

interface TowerInventoryViewProps {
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

const TOWER_SUGGESTIONS = ['Tower 1', 'Tower 2', 'Tower 3', 'Tower 4', 'Block A', 'Cluster A'];

function formatBuildType(buildType?: string | null): string {
  if (buildType === 'LOW_RISE') return 'Low-Rise';
  if (buildType === 'HIGH_RISE') return 'High-Rise';
  return buildType ? humanize(buildType) : 'High-Rise';
}

function parseCsvRows(
  raw: string
): Array<{
  phase: string;
  tower: string;
  unit_no: string;
  selling_price: string;
  area_sqft: string;
  status: PlotStatus;
}> {
  const clean = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = clean
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: Array<{
    phase: string;
    tower: string;
    unit_no: string;
    selling_price: string;
    area_sqft: string;
    status: PlotStatus;
  }> = [];

  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^["']|["']$/g, ''));
    if (cols.length < 4) continue;
    // Skip header row if detected
    if (i === 0 && /phase/i.test(cols[0]) && /tower/i.test(cols[1])) {
      continue;
    }
    const phase = cols[0];
    const tower = cols[1];
    const unitNo = cols[2];
    const priceNum = Number(cols[3].replace(/[^0-9.]/g, ''));
    if (!phase || !tower || !unitNo || !Number.isFinite(priceNum) || priceNum <= 0) continue;

    // Accept either: phase,tower,unit_no,selling_price,status  OR  phase,tower,unit_no,selling_price,area_sqft,status
    let areaSqft = '';
    let rawStatus = 'AVAILABLE';
    if (cols.length >= 6) {
      areaSqft = cols[4] || '';
      rawStatus = (cols[5] || 'AVAILABLE').toUpperCase();
    } else if (cols.length === 5) {
      const candidate = (cols[4] || '').toUpperCase();
      if (['AVAILABLE', 'REQUESTED', 'BOOKED', 'SOLD'].includes(candidate)) {
        rawStatus = candidate;
      } else {
        areaSqft = cols[4] || '';
      }
    }

    const status: PlotStatus =
      rawStatus === 'REQUESTED' || rawStatus === 'BOOKED' || rawStatus === 'SOLD'
        ? rawStatus
        : 'AVAILABLE';

    parsed.push({
      phase: phase.slice(0, 60),
      tower: tower.slice(0, 60),
      unit_no: unitNo.slice(0, 40),
      selling_price: priceNum.toFixed(2),
      area_sqft: areaSqft.slice(0, 40),
      status,
    });
  }
  return parsed;
}

export function TowerInventoryView({
  user,
  fixedProjectId,
  onOpenAuth,
  onDataChanged,
  onRequestAddProject,
}: TowerInventoryViewProps) {
  const [projects, setProjects] = useState<TowerProjectSummary[]>([]);
  const [units, setUnits] = useState<TowerUnit[]>([]);
  const [ratesHidden, setRatesHidden] = useState(!user);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [selectedProjectId, setSelectedProjectId] = useState(fixedProjectId || '');
  const [filterProjectId, setFilterProjectId] = useState(fixedProjectId || 'ALL');
  const [filterTower, setFilterTower] = useState('ALL');

  const [phase, setPhase] = useState('Phase 1');
  const [tower, setTower] = useState('Tower 1');
  const [unitNo, setUnitNo] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [areaSqft, setAreaSqft] = useState('');
  const [busy, setBusy] = useState(false);
  const [updatingUnitId, setUpdatingUnitId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const userCanUpload = hasUserPerm(user, 'manage_projects', 'OPS', 'BUILDER');

  async function loadUnits() {
    setLoading(true);
    setError('');
    try {
      const qs = fixedProjectId ? `?project_id=${encodeURIComponent(fixedProjectId)}` : '';
      const res = await apiFetch<TowerUnitsResponse>(`/api/tower-units${qs}`);
      setProjects(res.projects);
      setUnits(res.units);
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
      setError(err instanceof Error ? err.message : 'Unable to load unit inventory.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUnits();
  }, [user?.user_id, fixedProjectId]);

  const manageableProjects = projects.filter((p) => p.can_manage);
  const showUploadBar = userCanUpload && manageableProjects.length > 0;

  async function handleAddUnit(e: FormEvent) {
    e.preventDefault();
    if (!selectedProjectId) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const cleanPrice = sellingPrice.replace(/,/g, '').trim();
      await apiFetch('/api/tower-units', {
        method: 'POST',
        body: JSON.stringify({
          project_id: selectedProjectId,
          phase: phase.trim(),
          tower: tower.trim(),
          unit_no: unitNo.trim(),
          selling_price: cleanPrice,
          area_sqft: areaSqft.trim(),
          status: 'AVAILABLE',
        }),
      });
      setUnitNo('');
      setSellingPrice('');
      setAreaSqft('');
      setNotice(`Unit "${unitNo.trim()}" added under ${phase.trim()} · ${tower.trim()}.`);
      await loadUnits();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add unit.');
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
        setError(
          'No valid rows found. Use CSV columns: phase,tower,unit_no,selling_price,area_sqft,status'
        );
        return;
      }
      const res = await apiFetch<{ added_count: number; skipped_duplicates: number }>(
        '/api/tower-units/bulk',
        {
          method: 'POST',
          body: JSON.stringify({ project_id: selectedProjectId, units: rows }),
        }
      );
      setNotice(
        `Uploaded ${res.added_count} unit(s)${
          res.skipped_duplicates > 0 ? ` · skipped ${res.skipped_duplicates} duplicate(s)` : ''
        }.`
      );
      await loadUnits();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV upload failed.');
    } finally {
      setBusy(false);
    }
  }

  function handleDownloadTemplate() {
    const sample =
      'phase,tower,unit_no,selling_price,area_sqft,status\nPhase 1,Tower 1,A-101,8500000,1820 sq ft,AVAILABLE\nPhase 1,Tower 2,B-204,9200000,1960 sq ft,AVAILABLE\nPhase 2,Tower 3,C-301,10500000,2200 sq ft,BOOKED\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dealkarta-units-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleStatusChange(unit: TowerUnit, nextStatus: PlotStatus) {
    setError('');
    setNotice('');
    setUpdatingUnitId(unit.unit_id);
    try {
      await apiFetch(`/api/tower-units/${unit.unit_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setUnits((prev) =>
        prev.map((u) => (u.unit_id === unit.unit_id ? { ...u, status: nextStatus } : u))
      );
      setNotice(
        nextStatus === 'AVAILABLE'
          ? `Unit ${unit.unit_no} moved back to Available units.`
          : `Unit ${unit.unit_no} marked ${humanize(nextStatus)} and moved to Booked & sold units.`
      );
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update unit status.');
    } finally {
      setUpdatingUnitId(null);
    }
  }

  async function handleDeleteUnit(unit: TowerUnit) {
    setError('');
    setNotice('');
    setUpdatingUnitId(unit.unit_id);
    try {
      await apiFetch(`/api/tower-units/${unit.unit_id}`, { method: 'DELETE' });
      setUnits((prev) => prev.filter((u) => u.unit_id !== unit.unit_id));
      setNotice(`Unit ${unit.unit_no} removed.`);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete unit.');
    } finally {
      setUpdatingUnitId(null);
    }
  }

  const visibleProjects =
    filterProjectId === 'ALL'
      ? projects
      : projects.filter((p) => p.project_id === filterProjectId);
  const visibleProjectIds = new Set(visibleProjects.map((p) => p.project_id));
  const scopedByProject = units.filter((u) => visibleProjectIds.has(u.project_id));
  const towerOptions = Array.from(new Set(scopedByProject.map((u) => u.tower))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
  const filteredUnits =
    filterTower === 'ALL'
      ? scopedByProject
      : scopedByProject.filter((u) => u.tower === filterTower);

  const availableCount = filteredUnits.filter((u) => u.status === 'AVAILABLE').length;
  const bookedOrSoldCount = filteredUnits.filter((u) => u.status !== 'AVAILABLE').length;

  function renderProjectSection(
    project: TowerProjectSummary,
    groupUnits: TowerUnit[],
    isBookedSection: boolean
  ) {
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
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="h-4 w-4 text-[#0F766E]" />
            <h3 className="text-base font-bold text-[#0F172A]">{project.project_name}</h3>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
              {formatBuildType(project.build_type)}
            </span>
            <span className="text-xs text-slate-500">· {project.city}</span>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badgeClass}`}>
            {statusLabel}
          </span>
        </div>

        {groupUnits.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
            {isBookedSection
              ? 'No requested, booked, or sold units yet.'
              : 'No available units listed yet. Use "+ Add unit" or "Upload CSV" above.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {groupUnits.map((unit) => {
              const cardTint =
                unit.status === 'AVAILABLE'
                  ? 'border-[#C7E6DF] bg-[#F2FAF8]'
                  : unit.status === 'REQUESTED'
                  ? 'border-amber-200 bg-amber-50/70'
                  : unit.status === 'BOOKED'
                  ? 'border-slate-200 bg-slate-50'
                  : 'border-red-200/80 bg-red-50/50';
              const titleColor =
                unit.status === 'AVAILABLE'
                  ? 'text-[#0F766E]'
                  : unit.status === 'REQUESTED'
                  ? 'text-amber-800'
                  : unit.status === 'BOOKED'
                  ? 'text-slate-800'
                  : 'text-red-700';

              return (
                <div
                  key={unit.unit_id}
                  className={`rounded-xl border p-3.5 transition-colors ${cardTint}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className={`truncate text-sm font-bold ${titleColor}`}>
                        {unit.unit_no}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-slate-700">
                        {unit.phase} · {unit.tower}
                      </p>
                    </div>
                    {project.can_manage && (
                      <button
                        type="button"
                        disabled={updatingUnitId === unit.unit_id}
                        onClick={() => handleDeleteUnit(unit)}
                        aria-label={`Delete unit ${unit.unit_no}`}
                        className="rounded-md p-1 text-slate-500 transition-colors hover:bg-white hover:text-red-600 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                    {ratesHidden || unit.selling_price === null ? (
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8A6A12] hover:underline"
                      >
                        <Lock className="h-3 w-3" />
                        <span>Login for price</span>
                      </button>
                    ) : (
                      <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                        {formatINR(unit.selling_price).replace(/\.00$/, '')}
                      </span>
                    )}
                    {unit.area_sqft && (
                      <span className="truncate text-[11px] text-slate-500">{unit.area_sqft}</span>
                    )}
                  </div>

                  <div className="mt-3">
                    {project.can_manage ? (
                      <select
                        value={unit.status}
                        disabled={updatingUnitId === unit.unit_id}
                        onChange={(e) => handleStatusChange(unit, e.target.value as PlotStatus)}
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
                        {humanize(unit.status)}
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
            High-Rise &amp; Low-Rise Unit Inventory
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Add units by project, phase, tower (Tower 1 / 2 / 3), unit number, and selling price. Units move to Booked &amp; sold as soon as requested.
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

      {/* Top Upload Bar for High-Rise & Low-Rise Projects */}
      {showUploadBar && (
        <form
          onSubmit={handleAddUnit}
          className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          {!fixedProjectId && (
            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Project name
              </label>
              <select
                required
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-slate-900"
              >
                {manageableProjects.map((p) => (
                  <option key={p.project_id} value={p.project_id}>
                    {p.project_name} ({formatBuildType(p.build_type)})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="w-28">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Phase</label>
            <input
              required
              value={phase}
              onChange={(e) => setPhase(e.target.value)}
              placeholder="Phase 1"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
            />
          </div>

          <div className="w-32">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Tower</label>
            <input
              required
              list="dealkarta-tower-suggestions"
              value={tower}
              onChange={(e) => setTower(e.target.value)}
              placeholder="Tower 1"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
            />
            <datalist id="dealkarta-tower-suggestions">
              {TOWER_SUGGESTIONS.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>

          <div className="w-32">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Unit available
            </label>
            <input
              required
              value={unitNo}
              onChange={(e) => setUnitNo(e.target.value)}
              placeholder="e.g. A-101"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
            />
          </div>

          <div className="w-36">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Selling price (₹)
            </label>
            <input
              required
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              placeholder="e.g. 8500000"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-slate-900"
            />
          </div>

          <div className="w-28">
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              Area (optional)
            </label>
            <input
              value={areaSqft}
              onChange={(e) => setAreaSqft(e.target.value)}
              placeholder="1,850 sq ft"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#F5A623] px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-[#E09210] disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add unit</span>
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

      {/* Filters */}
      {projects.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {!fixedProjectId && (
              <select
                value={filterProjectId}
                onChange={(e) => {
                  setFilterProjectId(e.target.value);
                  setFilterTower('ALL');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
              >
                <option value="ALL">All projects</option>
                {projects.map((p) => (
                  <option key={p.project_id} value={p.project_id}>
                    {p.project_name}
                  </option>
                ))}
              </select>
            )}
            {towerOptions.length > 0 && (
              <select
                value={filterTower}
                onChange={(e) => setFilterTower(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-slate-900"
              >
                <option value="ALL">All towers</option>
                {towerOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {availableCount} available · {bookedOrSoldCount} booked &amp; sold
          </p>
        </div>
      )}

      {loading ? (
        <div className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
      ) : projects.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-slate-300 bg-white p-6">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              No high-rise or low-rise projects yet
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              Register a Residential, Commercial, or Villas project to add tower-by-tower units and selling prices.
            </p>
          </div>
          {onRequestAddProject && userCanUpload && (
            <button
              type="button"
              onClick={onRequestAddProject}
              className="rounded-lg bg-[#F5A623] px-4 py-2 text-xs font-bold text-slate-950 hover:bg-[#E09210]"
            >
              + Register Project
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {visibleProjects.map((project) => {
            const avail = filteredUnits.filter(
              (u) => u.project_id === project.project_id && u.status === 'AVAILABLE'
            );
            return renderProjectSection(project, avail, false);
          })}

          {bookedOrSoldCount > 0 && (
            <div className="space-y-3 pt-2">
              <h3 className="font-display text-sm font-bold text-slate-700">
                Booked &amp; sold units ({bookedOrSoldCount})
              </h3>
              {visibleProjects.map((project) => {
                const nonAvail = filteredUnits.filter(
                  (u) => u.project_id === project.project_id && u.status !== 'AVAILABLE'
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
