import { useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch, formatDate, formatRate, hasUserPerm, humanize } from '../lib/api';
import type { AuthUser, DuplicateCase, LeadRecord, ProjectCard } from '../types';

interface LeadsViewProps {
  user: AuthUser;
  onDataChanged: () => void;
}

export function LeadsView({ user, onDataChanged }: LeadsViewProps) {
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateCase[]>([]);
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [showRegister, setShowRegister] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  // Register lead form
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [projectId, setProjectId] = useState('');
  const [unitInterest, setUnitInterest] = useState('');
  const [budgetEstimate, setBudgetEstimate] = useState('');
  const [consentGranted, setConsentGranted] = useState(true);

  // Event & visit forms
  const [eventNote, setEventNote] = useState('');
  const [eventStatus, setEventStatus] = useState('');
  const [visitDate, setVisitDate] = useState('');

  const canRegister = hasUserPerm(user, 'manage_leads', 'OPS', 'PARTNER', 'AGENCY_OWNER');
  const canResolveDup = hasUserPerm(user, 'manage_leads', 'OPS', 'BUILDER');

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [leadRes, projRes] = await Promise.all([
        apiFetch<{ leads: LeadRecord[]; duplicate_cases: DuplicateCase[] }>(
          `/api/leads?status=${encodeURIComponent(statusFilter)}`
        ),
        apiFetch<{ projects: ProjectCard[] }>('/api/projects'),
      ]);
      setLeads(leadRes.leads);
      setDuplicates(leadRes.duplicate_cases);
      setProjects(projRes.projects);
      if (!projectId && projRes.projects[0]) setProjectId(projRes.projects[0].project_id);
      if (selectedLead) {
        const refreshed = leadRes.leads.find((l) => l.lead_id === selectedLead.lead_id);
        setSelectedLead(refreshed || null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load leads.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [statusFilter]);

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ lead: LeadRecord; duplicate_detected: boolean }>('/api/leads', {
        method: 'POST',
        body: JSON.stringify({
          customer_name: customerName,
          customer_mobile: customerMobile,
          customer_email: customerEmail,
          project_id: projectId,
          unit_interest: unitInterest,
          budget_estimate: budgetEstimate,
          consent_granted: consentGranted,
          consent_notice_version: 'DPDP-2026.2',
        }),
      });
      setShowRegister(false);
      setCustomerName('');
      setCustomerMobile('');
      setCustomerEmail('');
      setUnitInterest('');
      setBudgetEstimate('');
      setNotice(
        res.duplicate_detected
          ? `Lead ${res.lead.lead_ref} flagged for Duplicate Review (same customer & project within active protection window). Evidence preserved.`
          : `Lead ${res.lead.lead_ref} registered with consent evidence & locked mandate v${res.lead.mandate_version_no}.`
      );
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lead registration failed.');
    }
  }

  async function handleAppendEvent(e: FormEvent) {
    e.preventDefault();
    if (!selectedLead) return;
    setError('');
    try {
      await apiFetch(`/api/leads/${selectedLead.lead_id}/events`, {
        method: 'POST',
        body: JSON.stringify({
          to_status: eventStatus || undefined,
          note: eventNote,
        }),
      });
      setEventNote('');
      setEventStatus('');
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to append event.');
    }
  }

  async function handleScheduleVisit(e: FormEvent) {
    e.preventDefault();
    if (!selectedLead || !visitDate) return;
    setError('');
    try {
      await apiFetch(`/api/leads/${selectedLead.lead_id}/visits`, {
        method: 'POST',
        body: JSON.stringify({ scheduled_at: visitDate }),
      });
      setVisitDate('');
      setNotice('Site visit scheduled and logged in lead timeline.');
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to schedule visit.');
    }
  }

  async function handleResolveDuplicate(dupId: string, resolution: 'ACCEPTED_ORIGINAL' | 'OVERRIDDEN_NEW') {
    setError('');
    try {
      await apiFetch(`/api/duplicates/${dupId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          resolution,
          resolution_note:
            resolution === 'ACCEPTED_ORIGINAL'
              ? 'Original protected lead upheld under active protection window.'
              : 'Override approved after builder channel review.',
        }),
      });
      setNotice(`Duplicate case resolved: ${humanize(resolution)}.`);
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve duplicate case.');
    }
  }

  const openDuplicates = duplicates.filter((d) => d.resolution === 'OPEN');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Leads, Consent &amp; Duplicate Governance
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Customer mobile is never globally unique — duplicate checks run per project &amp; protection window while locking the active mandate snapshot.
          </p>
        </div>

        {canRegister && (
          <button
            type="button"
            onClick={() => setShowRegister((v) => !v)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C81E19]"
          >
            <Plus className="h-4 w-4" />
            <span>Register Lead</span>
          </button>
        )}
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

      {showRegister && (
        <form onSubmit={handleRegister} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Register Protected Lead</h2>
            <p className="text-xs text-slate-500">
              Submitting atomically creates customer lookup, versioned consent record (`DPDP-2026.2`), duplicate review check, and locked mandate snapshot.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Customer Full Name" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input required value={customerMobile} onChange={(e) => setCustomerMobile(e.target.value)} placeholder="Mobile (+91 98101 12233)" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
            <input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="Customer Email (optional)" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <select required value={projectId} onChange={(e) => setProjectId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {projects.map((p) => (
                <option key={p.project_id} value={p.project_id}>
                  {p.project_name} ({formatRate(p.active_mandate_version?.rate_type, p.active_mandate_version?.rate_value)} v{p.active_mandate_version?.version_no})
                </option>
              ))}
            </select>
            <input value={unitInterest} onChange={(e) => setUnitInterest(e.target.value)} placeholder="Unit Interest (e.g. 3 BHK Tower A)" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <input value={budgetEstimate} onChange={(e) => setBudgetEstimate(e.target.value)} placeholder="Budget Estimate (e.g. ₹4.5 Cr)" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={consentGranted} onChange={(e) => setConsentGranted(e.target.checked)} className="mt-0.5" />
            <span>
              Customer consent captured under privacy notice <span className="font-mono">DPDP-2026.2</span> for project enquiry outreach.
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowRegister(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700">Cancel</button>
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white">Submit Lead</button>
          </div>
        </form>
      )}

      {/* Duplicate review queue */}
      {openDuplicates.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Open Duplicate Review Queue ({openDuplicates.length})
          </h2>
          <div className="mt-3 divide-y divide-amber-200/70">
            {openDuplicates.map((dc) => (
              <div key={dc.duplicate_case_id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div>
                  <p className="font-medium text-slate-900">
                    <span className="font-mono">{dc.lead_ref}</span> matched <span className="font-mono">{dc.matched_lead_ref}</span> · {dc.project_name}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    {dc.customer_name} · {humanize(dc.reason_code)} · {formatDate(dc.created_at)}
                  </p>
                </div>
                {canResolveDup && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleResolveDuplicate(dc.duplicate_case_id, 'ACCEPTED_ORIGINAL')}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-50"
                    >
                      Keep Original
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveDuplicate(dc.duplicate_case_id, 'OVERRIDDEN_NEW')}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
                    >
                      Override New
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Status filter */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        {['ALL', 'SUBMITTED', 'DUPLICATE_REVIEW', 'ACCEPTED', 'VISIT_SCHEDULED', 'BOOKED'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              statusFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {st === 'ALL' ? 'All Leads' : humanize(st)}
          </button>
        ))}
      </div>

      {/* Leads table + detail timeline */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white xl:col-span-8">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Lead Ref</th>
                  <th className="px-4 py-2.5 font-medium">Customer</th>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-4 py-2.5 font-medium">Locked Mandate</th>
                  <th className="px-4 py-2.5 font-medium">Protected Until</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading leads...</td></tr>
                ) : leads.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No leads found for this filter.</td></tr>
                ) : (
                  leads.map((lead) => (
                    <tr
                      key={lead.lead_id}
                      onClick={() => setSelectedLead(lead)}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                        selectedLead?.lead_id === lead.lead_id ? 'bg-slate-50' : ''
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono font-medium text-slate-900">
                        {lead.lead_ref}
                      </td>
                      <td className="px-4 py-2.5 text-slate-800">
                        {lead.customer_name}
                        <span className="block font-mono text-[11px] text-slate-500">
                          {lead.builder_restricted
                            ? lead.unit_interest || 'Unit TBD'
                            : lead.customer_mobile || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {lead.project_name}
                        <span className="block text-[11px] text-slate-500">
                          {lead.builder_restricted ? 'Protected DealKarta Lead' : lead.partner_name}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-900 tabular-nums">
                        {lead.builder_restricted || !lead.snapshot_rate_value
                          ? lead.unit_interest || 'Unit pending'
                          : `${formatRate(lead.snapshot_rate_type || undefined, lead.snapshot_rate_value)} · v${lead.mandate_version_no}`}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                        {formatDate(lead.protection_expires_at)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-2.5 font-medium ${
                          lead.status === 'BOOKED'
                            ? 'text-emerald-700'
                            : lead.status === 'DUPLICATE_REVIEW'
                            ? 'text-amber-700'
                            : lead.status === 'REJECTED'
                            ? 'text-red-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {humanize(lead.status)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Lead detail & append-only events timeline */}
        <aside className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-4">
          {!selectedLead ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Select a lead row to inspect its locked mandate snapshot, consent evidence, visits, and append-only event timeline.
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <p className="font-mono text-xs text-slate-500">{selectedLead.lead_ref}</p>
                <h2 className="mt-0.5 text-base font-semibold text-slate-900">
                  {selectedLead.customer_name}
                </h2>
                <p className="text-xs text-slate-600">
                  {selectedLead.project_name} · {humanize(selectedLead.status)}
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs">
                <div>
                  <dt className="text-slate-500">
                    {selectedLead.builder_restricted ? 'Unit Interest' : 'Locked Snapshot'}
                  </dt>
                  <dd className="font-mono font-medium text-slate-900 tabular-nums">
                    {selectedLead.builder_restricted || !selectedLead.snapshot_rate_value
                      ? selectedLead.unit_interest || 'Unit TBD'
                      : `v${selectedLead.mandate_version_no} · ${formatRate(selectedLead.snapshot_rate_type || undefined, selectedLead.snapshot_rate_value)}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">
                    {selectedLead.builder_restricted ? 'Privacy Protection' : 'Consent Notice'}
                  </dt>
                  <dd className="font-mono text-emerald-700">
                    {selectedLead.builder_restricted
                      ? 'Contact hidden (anti-bypass)'
                      : `${selectedLead.consent?.notice_version || 'DPDP-2026.2'} · ${humanize(selectedLead.consent?.status || 'GRANTED')}`}
                  </dd>
                </div>
              </dl>

              {/* Append-only event timeline */}
              <div className="border-t border-slate-100 pt-3">
                <p className="mb-2 text-xs font-medium text-slate-500">
                  Append-Only Activity Timeline ({selectedLead.events.length})
                </p>
                <ul className="max-h-52 space-y-2.5 overflow-y-auto pr-1 text-xs">
                  {selectedLead.events.map((ev) => (
                    <li key={ev.event_id} className="border-b border-slate-50 pb-2">
                      <p className="font-medium text-slate-800">
                        {humanize(ev.event_type)}
                        {ev.to_status ? ` → ${humanize(ev.to_status)}` : ''}
                      </p>
                      <p className="mt-0.5 text-slate-600">{ev.note}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {ev.actor_name} · {formatDate(ev.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>

              <form onSubmit={handleAppendEvent} className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-700">Append Lead Event</p>
                <select value={eventStatus} onChange={(e) => setEventStatus(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs">
                  <option value="">Note only (keep status)</option>
                  <option value="ACCEPTED">Accept Lead</option>
                  <option value="VISIT_SCHEDULED">Mark Visit Scheduled</option>
                  <option value="VISITED">Mark Visited</option>
                  <option value="REJECTED">Reject Lead</option>
                </select>
                <input required value={eventNote} onChange={(e) => setEventNote(e.target.value)} placeholder="Add immutable note..." className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
                <button type="submit" className="w-full rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800">
                  Append Event
                </button>
              </form>

              <form onSubmit={handleScheduleVisit} className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-700">Schedule Site Visit</p>
                <div className="flex gap-2">
                  <input required type="datetime-local" value={visitDate} onChange={(e) => setVisitDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <button type="submit" className="whitespace-nowrap rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50">
                    Book
                  </button>
                </div>
              </form>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
