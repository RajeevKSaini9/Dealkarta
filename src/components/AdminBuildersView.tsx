import { useEffect, useState } from 'react';
import { ArrowLeft, Building2, ChevronRight, Mail, MapPin, Phone, Search, User, UserCheck } from 'lucide-react';
import { apiFetch, formatDate, formatINR, hasUserPerm, humanize } from '../lib/api';
import type {
  AdminBuilderDetailResponse,
  AdminBuilderInventoryRow,
  AdminBuilderListItem,
  AuthUser,
  PlotStatus,
} from '../types';

interface AdminBuildersViewProps {
  user: AuthUser;
  initialBuilderId?: string | null;
  onClearInitialBuilder?: () => void;
  onDataChanged: () => void;
}

type StatusFilter = 'ALL' | 'AVAILABLE' | 'REQUESTED' | 'BOOKED' | 'SOLD';

function formatBuildType(buildType: string): string {
  if (buildType === 'HIGH_RISE') return 'High-Rise';
  if (buildType === 'LOW_RISE') return 'Low-Rise';
  if (buildType === 'PLOTS') return 'Plots';
  return humanize(buildType);
}

const STATUS_BADGE_CLASSES: Record<string, string> = {
  AVAILABLE: 'bg-[#E6F4F1] text-[#0F766E]',
  REQUESTED: 'bg-amber-100 text-amber-800',
  BOOKED: 'bg-slate-200 text-slate-800',
  SOLD: 'bg-red-100 text-red-700',
};

export function AdminBuildersView({
  user,
  initialBuilderId,
  onClearInitialBuilder,
  onDataChanged,
}: AdminBuildersViewProps) {
  const [builders, setBuilders] = useState<AdminBuilderListItem[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [detail, setDetail] = useState<AdminBuilderDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [updatingItemId, setUpdatingItemId] = useState<string | null>(null);

  const canManageInventory = hasUserPerm(user, 'manage_projects', 'OPS');

  async function loadBuilders() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ builders: AdminBuilderListItem[] }>('/api/admin/builders');
      setBuilders(res.builders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load builders list.');
    } finally {
      setLoading(false);
    }
  }

  async function openBuilder(
    builderId: string,
    opts?: { project?: string; status?: StatusFilter }
  ) {
    setDetailLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<AdminBuilderDetailResponse>(`/api/admin/builders/${builderId}`);
      setDetail(res);
      setProjectFilter(opts?.project || 'ALL');
      setStatusFilter(opts?.status || 'ALL');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load builder details.');
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    loadBuilders();
  }, [user.user_id]);

  useEffect(() => {
    if (initialBuilderId) {
      openBuilder(initialBuilderId);
      onClearInitialBuilder?.();
    }
  }, [initialBuilderId]);

  async function handleStatusChange(item: AdminBuilderInventoryRow, nextStatus: PlotStatus) {
    if (!detail) return;
    setError('');
    setNotice('');
    setUpdatingItemId(item.item_id);
    try {
      const endpoint =
        item.inventory_kind === 'PLOT'
          ? `/api/plots/${item.item_id}`
          : `/api/tower-units/${item.item_id}`;
      await apiFetch(endpoint, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`${item.label} (${item.project_name}) updated to ${humanize(nextStatus)}.`);
      await Promise.all([
        openBuilder(detail.builder.builder_id, {
          project: projectFilter,
          status: statusFilter,
        }),
        loadBuilders(),
      ]);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setUpdatingItemId(null);
    }
  }

  if (detailLoading && !detail) {
    return <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />;
  }

  if (detail) {
    const { builder, projects, items } = detail;
    const scopedItems =
      projectFilter === 'ALL' ? items : items.filter((i) => i.project_id === projectFilter);

    const activeCounts = {
      total: scopedItems.length,
      available: scopedItems.filter((i) => i.status === 'AVAILABLE').length,
      requested: scopedItems.filter((i) => i.status === 'REQUESTED').length,
      booked: scopedItems.filter((i) => i.status === 'BOOKED').length,
      sold: scopedItems.filter((i) => i.status === 'SOLD').length,
    };

    const visibleItems =
      statusFilter === 'ALL'
        ? scopedItems
        : scopedItems.filter((i) => i.status === statusFilter);

    const selectedProjectObj = projects.find((p) => p.project_id === projectFilter);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setDetail(null);
              setProjectFilter('ALL');
              setStatusFilter('ALL');
              setNotice('');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Builders List</span>
          </button>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              builder.verification_status === 'VERIFIED'
                ? 'bg-emerald-100 text-emerald-800'
                : builder.verification_status === 'REJECTED'
                ? 'bg-red-100 text-red-700'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {humanize(builder.verification_status)}
          </span>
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

        {/* Builder Profile Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#EE2A24]">
                Builder Overview
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#0F172A]">
                {builder.brand_name}
              </h2>
              <p className="text-xs text-slate-500">{builder.legal_name}</p>
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                {builder.city}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-slate-400" />
                {builder.authorised_contact}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
                {builder.contact_email}
              </span>
            </div>
          </div>
          <p className="mt-3 font-mono text-[11px] text-slate-500">
            Reg Ref: {builder.registration_ref} · {builder.project_count} project(s) ({builder.active_project_count} live
            {builder.pending_project_count > 0 ? `, ${builder.pending_project_count} pending` : ''})
          </p>
        </div>

        {/* Assigned Managers Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <UserCheck className="h-4 w-4 text-[#0F766E]" />
            <span>Assigned Managers ({(detail.managers || []).length})</span>
          </h3>
          {(detail.managers || []).length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">
              This builder has not assigned any managers yet. Once assigned in the Builder Portal, they will assist partners and clients with presentations and bookings.
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {(detail.managers || []).map((m) => (
                <div
                  key={m.manager_id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-[#0F172A]">{m.full_name}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        m.is_active
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {m.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">{m.designation}</p>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-700">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Phone className="h-3 w-3 text-[#0F766E]" />
                      {m.mobile}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Mail className="h-3 w-3 text-[#0F766E]" />
                      {m.email}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Projects:{' '}
                    {m.project_ids.length === 0
                      ? 'All Projects'
                      : m.project_names.join(', ') || `${m.project_ids.length} project(s)`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Clickable Overall / Scoped Stats */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(
            [
              ['ALL', 'All Inventory', activeCounts.total, 'text-slate-900', 'border-slate-900 bg-slate-900 text-white'],
              ['AVAILABLE', 'Available', activeCounts.available, 'text-[#0F766E]', 'border-[#0F766E] bg-[#0F766E] text-white'],
              ['REQUESTED', 'Requested', activeCounts.requested, 'text-amber-700', 'border-amber-600 bg-amber-600 text-white'],
              ['BOOKED', 'Booked', activeCounts.booked, 'text-slate-800', 'border-slate-700 bg-slate-700 text-white'],
              ['SOLD', 'Sold', activeCounts.sold, 'text-red-700', 'border-red-600 bg-red-600 text-white'],
            ] as const
          ).map(([key, label, count, textColor, activeCls]) => {
            const active = statusFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-2xl border p-4 text-left transition-all ${
                  active
                    ? activeCls
                    : 'border-slate-200 bg-white hover:border-slate-400'
                }`}
              >
                <p
                  className={`text-xs font-semibold ${
                    active ? 'text-white/85' : 'text-slate-500'
                  }`}
                >
                  {label}
                </p>
                <p
                  className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                    active ? 'text-white' : textColor
                  }`}
                >
                  {count}
                </p>
              </button>
            );
          })}
        </div>

        {/* Projects Breakdown with Clickable Available / Booked / Sold Numbers */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Projects by {builder.brand_name} ({projects.length})
            </h3>
            {projectFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setProjectFilter('ALL')}
                className="text-xs font-semibold text-[#0F766E] hover:underline"
              >
                Show all projects
              </button>
            )}
          </div>

          {projects.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No projects registered under this builder yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {projects.map((p) => {
                const isSelected = projectFilter === p.project_id;
                return (
                  <div
                    key={p.project_id}
                    className={`rounded-xl border p-4 transition-colors ${
                      isSelected
                        ? 'border-[#0F172A] bg-slate-50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setProjectFilter(isSelected ? 'ALL' : p.project_id);
                          setStatusFilter('ALL');
                        }}
                        className="text-left"
                      >
                        <p className="text-sm font-bold text-[#0F172A] hover:underline">
                          {p.project_name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatBuildType(p.build_type)} · {p.city} · RERA {p.rera_ref}
                        </p>
                      </button>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          p.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : p.status === 'PENDING_APPROVAL'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {p.status === 'ACTIVE' ? 'Live' : humanize(p.status)}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      {(
                        [
                          ['AVAILABLE', 'Available', p.stats.available, 'bg-[#E6F4F1] text-[#0F766E]'],
                          ['BOOKED', 'Booked', p.stats.booked, 'bg-slate-200 text-slate-800'],
                          ['SOLD', 'Sold', p.stats.sold, 'bg-red-100 text-red-700'],
                        ] as const
                      ).map(([st, lbl, num, cls]) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            setProjectFilter(p.project_id);
                            setStatusFilter(st);
                          }}
                          className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums transition-opacity hover:opacity-80 ${cls} ${
                            isSelected && statusFilter === st ? 'ring-2 ring-slate-900/40' : ''
                          }`}
                        >
                          {lbl}: {num}
                        </button>
                      ))}
                      {p.stats.requested > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setProjectFilter(p.project_id);
                            setStatusFilter('REQUESTED');
                          }}
                          className="rounded-lg bg-amber-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-800 tabular-nums hover:opacity-80"
                        >
                          Requested: {p.stats.requested}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Filtered Inventory Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {statusFilter === 'ALL' ? 'All Inventory' : `${humanize(statusFilter)} Inventory`}
                {selectedProjectObj ? ` — ${selectedProjectObj.project_name}` : ''} ({visibleItems.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Click any stat card above or project badge to filter Available, Booked, or Sold units/plots.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Phase / Tower</th>
                  <th className="px-4 py-2.5 font-medium">Unit / Plot</th>
                  <th className="px-4 py-2.5 font-medium">Size</th>
                  <th className="px-4 py-2.5 font-medium">Price</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      No inventory items match the selected filter.
                    </td>
                  </tr>
                ) : (
                  visibleItems.map((item) => (
                    <tr key={`${item.inventory_kind}-${item.item_id}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">{item.project_name}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {formatBuildType(item.build_type)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {item.phase || item.tower
                          ? [item.phase, item.tower].filter(Boolean).join(' · ')
                          : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-slate-900">
                        {item.label}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600 tabular-nums">
                        {item.size_text}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-slate-900 tabular-nums">
                        {item.price
                          ? `${formatINR(item.price).replace(/\.00$/, '')}${item.price_suffix ? ` ${item.price_suffix}` : ''}`
                          : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {canManageInventory ? (
                          <select
                            value={item.status}
                            disabled={updatingItemId === item.item_id}
                            onChange={(e) => handleStatusChange(item, e.target.value as PlotStatus)}
                            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-900 outline-none focus:border-slate-900 disabled:opacity-60"
                          >
                            <option value="AVAILABLE">Available</option>
                            <option value="REQUESTED">Requested</option>
                            <option value="BOOKED">Booked</option>
                            <option value="SOLD">Sold</option>
                          </select>
                        ) : (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              STATUS_BADGE_CLASSES[item.status] || 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {humanize(item.status)}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatDate(item.updated_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  const filteredBuilders = builders.filter((b) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      b.brand_name.toLowerCase().includes(q) ||
      b.legal_name.toLowerCase().includes(q) ||
      b.city.toLowerCase().includes(q) ||
      b.registration_ref.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Builders Directory ({builders.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Click any builder name to open their projects and drill into Available, Booked, and Sold inventories.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search builder, city, or reg ref..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-slate-900"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-52 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-medium">Builder Name</th>
                  <th className="px-4 py-3 font-medium">City</th>
                  <th className="px-4 py-3 text-center font-medium">Projects</th>
                  <th className="px-4 py-3 text-center font-medium text-[#0F766E]">Available</th>
                  <th className="px-4 py-3 text-center font-medium text-slate-700">Booked</th>
                  <th className="px-4 py-3 text-center font-medium text-red-700">Sold</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBuilders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                      No builders found.
                    </td>
                  </tr>
                ) : (
                  filteredBuilders.map((b) => (
                    <tr
                      key={b.builder_id}
                      onClick={() => openBuilder(b.builder_id)}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                            <Building2 className="h-4 w-4" />
                          </div>
                          <div>
                            <p className="font-semibold text-[#0F172A] hover:underline">
                              {b.brand_name}
                            </p>
                            <p className="font-mono text-[10px] text-slate-500">
                              {b.registration_ref}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-600">{b.city}</td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-center font-mono font-semibold text-slate-900 tabular-nums">
                        {b.project_count}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-center font-mono font-bold text-[#0F766E] tabular-nums">
                        {b.stats.available}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-center font-mono font-bold text-slate-800 tabular-nums">
                        {b.stats.booked}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-center font-mono font-bold text-red-700 tabular-nums">
                        {b.stats.sold}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span
                          className={`font-semibold ${
                            b.verification_status === 'VERIFIED'
                              ? 'text-emerald-700'
                              : b.verification_status === 'REJECTED'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {humanize(b.verification_status)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                          Open <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
