import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Mail,
  Phone,
  Plus,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser, BuilderManagerRecord } from '../types';

interface BuilderOption {
  builder_id: string;
  brand_name: string;
  city: string;
}

interface ProjectOption {
  project_id: string;
  builder_id: string;
  project_name: string;
  city: string;
}

interface BuilderManagersResponse {
  managers: BuilderManagerRecord[];
  builders: BuilderOption[];
  projects: ProjectOption[];
}

interface BuilderManagersSectionProps {
  user: AuthUser;
}

export function BuilderManagersSection({ user }: BuilderManagersSectionProps) {
  const [managers, setManagers] = useState<BuilderManagerRecord[]>([]);
  const [builders, setBuilders] = useState<BuilderOption[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [available, setAvailable] = useState(false);

  const [selectedBuilderId, setSelectedBuilderId] = useState('');
  const [fullName, setFullName] = useState('');
  const [designation, setDesignation] = useState('Sales & Closing Manager');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [allProjectsScope, setAllProjectsScope] = useState(true);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(true);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  function openAddAnotherManager() {
    setError('');
    setNotice('');
    setShowForm(true);
    setTimeout(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  }

  async function loadManagers() {
    try {
      const res = await apiFetch<BuilderManagersResponse>('/api/builder/managers');
      setManagers(res.managers);
      setBuilders(res.builders);
      setProjects(res.projects);
      setAvailable(true);
      setSelectedBuilderId((prev) =>
        prev && res.builders.some((b) => b.builder_id === prev)
          ? prev
          : res.builders[0]?.builder_id || ''
      );
    } catch {
      setAvailable(false);
      setManagers([]);
      setBuilders([]);
      setProjects([]);
    }
  }

  useEffect(() => {
    loadManagers();
  }, [user.user_id]);

  if (!available) return null;

  const scopedProjects = projects.filter((p) => p.builder_id === selectedBuilderId);

  function toggleProjectId(projectId: string) {
    setSelectedProjectIds((prev) =>
      prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId]
    );
  }

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!selectedBuilderId) {
      setError('Please select a builder first.');
      return;
    }
    if (!allProjectsScope && selectedProjectIds.length === 0) {
      setError('Select at least one project or keep "All Projects" enabled.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/builder/managers', {
        method: 'POST',
        body: JSON.stringify({
          builder_id: selectedBuilderId,
          project_ids: allProjectsScope ? [] : selectedProjectIds,
          full_name: fullName.trim(),
          designation: designation.trim() || 'Sales & Closing Manager',
          mobile: mobile.trim(),
          email: email.trim(),
        }),
      });
      setFullName('');
      setDesignation('Sales & Closing Manager');
      setMobile('');
      setEmail('');
      setAllProjectsScope(true);
      setSelectedProjectIds([]);
      setNotice('Manager assigned successfully. Partners will see their contact details on booked inventory.');
      setShowForm(false);
      await loadManagers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign manager.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(m: BuilderManagerRecord) {
    setError('');
    setNotice('');
    setBusyId(m.manager_id);
    try {
      await apiFetch(`/api/builder/managers/${m.manager_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !m.is_active }),
      });
      setNotice(
        !m.is_active
          ? `${m.full_name} reactivated for partner assistance.`
          : `${m.full_name} marked inactive.`
      );
      await loadManagers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update manager status.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(m: BuilderManagerRecord) {
    setError('');
    setNotice('');
    setBusyId(m.manager_id);
    try {
      await apiFetch(`/api/builder/managers/${m.manager_id}`, { method: 'DELETE' });
      setNotice(`${m.full_name} removed from assigned managers.`);
      await loadManagers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove manager.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#0F172A]">
            <UserCheck className="h-4 w-4 text-[#0F766E]" />
            <span>Assign a Manager ({managers.length})</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Assign one or more managers to DealKarta so when a partner books your inventory, they can assist the partner and client with presentations and all booking procedures.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddAnotherManager}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EE2A24] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C81E19]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{managers.length > 0 ? 'Add Another Manager' : 'Add Manager'}</span>
        </button>
      </div>

      <div className="space-y-6 p-6">
        {notice && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </span>
            <button
              type="button"
              onClick={openAddAnotherManager}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
            >
              <Plus className="h-3 w-3" />
              <span>Add Another Manager</span>
            </button>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        {(showForm || managers.length === 0) && (
        <form
          onSubmit={handleAssign}
          className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <UserPlus className="h-3.5 w-3.5 text-[#EE2A24]" />
              <span>{managers.length > 0 ? 'Add Another Manager' : 'Add & Assign Manager'}</span>
            </p>
            {managers.length > 0 && (
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
              >
                Hide form
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {builders.length > 1 && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Builder
                </label>
                <select
                  required
                  value={selectedBuilderId}
                  onChange={(e) => {
                    setSelectedBuilderId(e.target.value);
                    setSelectedProjectIds([]);
                    setAllProjectsScope(true);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                >
                  {builders.map((b) => (
                    <option key={b.builder_id} value={b.builder_id}>
                      {b.brand_name} ({b.city})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Manager Full Name
              </label>
              <input
                ref={nameInputRef}
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Rohit Mehta"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Role / Designation
              </label>
              <input
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="Sales & Closing Manager"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Mobile Number
              </label>
              <input
                type="tel"
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="+91 98100 00000"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Email ID
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="manager@builder.com"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          {scopedProjects.length > 0 && (
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={allProjectsScope}
                    onChange={(e) => {
                      setAllProjectsScope(e.target.checked);
                      if (e.target.checked) setSelectedProjectIds([]);
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                  />
                  <span>Assign to all projects</span>
                </label>
                {!allProjectsScope && (
                  <span className="text-[11px] text-slate-500">
                    Choose specific project(s) this manager handles:
                  </span>
                )}
              </div>

              {!allProjectsScope && (
                <div className="flex flex-wrap gap-2">
                  {scopedProjects.map((proj) => {
                    const checked = selectedProjectIds.includes(proj.project_id);
                    return (
                      <button
                        key={proj.project_id}
                        type="button"
                        onClick={() => toggleProjectId(proj.project_id)}
                        className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                          checked
                            ? 'border-[#0F766E] bg-[#0F766E] text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {proj.project_name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-60"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{saving ? 'Assigning...' : 'Assign Manager'}</span>
            </button>
          </div>
        </form>
        )}

        {/* Assigned Managers List */}
        {managers.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-500">
            No managers assigned yet. Add one or more managers above to assist partners and clients with presentations and booking procedures.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {managers.map((m) => (
              <div
                key={m.manager_id}
                className={`rounded-2xl border p-4 text-xs transition-colors ${
                  m.is_active
                    ? 'border-[#C7E6DF] bg-[#F2FAF8]'
                    : 'border-slate-200 bg-slate-50 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[#0F172A]">{m.full_name}</p>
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
                    <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                      {m.designation}
                      {builders.length > 1 && m.builder_name ? ` · ${m.builder_name}` : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === m.manager_id}
                      onClick={() => handleToggleActive(m)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {m.is_active ? 'Pause' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === m.manager_id}
                      onClick={() => handleRemove(m)}
                      aria-label={`Remove ${m.full_name}`}
                      className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-red-600 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-700">
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Phone className="h-3 w-3 text-[#0F766E]" />
                    {m.mobile}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Mail className="h-3 w-3 text-[#0F766E]" />
                    {m.email}
                  </span>
                </div>

                <p className="mt-2.5 text-[11px] text-slate-600">
                  <span className="font-semibold text-slate-800">Projects:</span>{' '}
                  {m.project_ids.length === 0
                    ? 'All Projects'
                    : m.project_names.length > 0
                    ? m.project_names.join(', ')
                    : `${m.project_ids.length} project(s)`}
                </p>
              </div>
            ))}
          </div>
        )}

        {managers.length > 0 && !showForm && (
          <div className="flex justify-center border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={openAddAnotherManager}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-[#0F766E] bg-[#F2FAF8] px-4 py-2 text-xs font-bold text-[#0F766E] transition-colors hover:bg-[#E6F4F1]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add More Managers</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
