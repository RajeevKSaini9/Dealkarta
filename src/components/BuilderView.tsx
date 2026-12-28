import { useEffect, useState } from 'react';
import { Building2, ShieldCheck, Users } from 'lucide-react';
import { apiFetch, formatDate, humanize } from '../lib/api';
import type { AuthUser, LeadRecord } from '../types';
import { PlotInventoryView } from './PlotInventoryView';
import { ProjectsView } from './ProjectsView';
import { TowerInventoryView } from './TowerInventoryView';

interface BuilderViewProps {
  user: AuthUser | null;
  onOpenAuth: () => void;
  onDataChanged: () => void;
}

export function BuilderView({ user, onOpenAuth, onDataChanged }: BuilderViewProps) {
  const [builderLeads, setBuilderLeads] = useState<LeadRecord[]>([]);
  const [leadsAvailable, setLeadsAvailable] = useState(false);
  const [inventoryRefreshKey, setInventoryRefreshKey] = useState(0);
  const [inventoryTab, setInventoryTab] = useState<'towers' | 'plots'>('towers');

  useEffect(() => {
    if (!user) {
      setBuilderLeads([]);
      setLeadsAvailable(false);
      return;
    }
    apiFetch<{ leads: LeadRecord[] }>('/api/builder/leads')
      .then((res) => {
        setBuilderLeads(res.leads);
        setLeadsAvailable(true);
      })
      .catch(() => {
        setBuilderLeads([]);
        setLeadsAvailable(false);
      });
  }, [user?.user_id]);

  return (
    <div className="space-y-10">
      {/* Dark navy Builder Portal Intro matching DealKarta preview */}
      <section className="overflow-hidden rounded-3xl bg-[#0F172A] px-6 py-12 text-white sm:px-10 md:py-16">
        <div className="grid items-end gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="text-sm font-bold uppercase tracking-wider text-[#F5D061]">Builder portal</p>
            <h1 className="mt-3 text-3xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
              Put your inventory in front of{' '}
              <span className="text-[#EE2A24]">thousands of freelancers.</span>
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
              List RERA-verified projects and units, publish timestamped inventory snapshots, and lock client registrations with DealKarta. Need onboarding help? Email{' '}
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

      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0F172A]">Onboard as a Verified Developer</h2>
            <p className="mt-1 text-sm text-slate-600">
              Sign in to submit projects for DealKarta approval, update inventory snapshots, and view protected client registrations (client name, unit, and stage only).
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

      {/* Anti-bypass Registered Clients view for Builders */}
      {user && leadsAvailable && (
        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Registered Project Clients ({builderLeads.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Shows client name, unit, and stage only so you can register each client with DealKarta while protecting partner contact data from bypass.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-[#047857]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Anti-bypass protection active
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Lead Ref</th>
                  <th className="px-5 py-2.5 font-medium">Client Name</th>
                  <th className="px-5 py-2.5 font-medium">Project</th>
                  <th className="px-5 py-2.5 font-medium">Unit</th>
                  <th className="px-5 py-2.5 font-medium">Stage</th>
                  <th className="px-5 py-2.5 font-medium">Protected Until</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {builderLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                      No clients registered on your projects yet.
                    </td>
                  </tr>
                ) : (
                  builderLeads.map((l) => (
                    <tr key={l.lead_id}>
                      <td className="whitespace-nowrap px-5 py-3 font-mono font-medium text-slate-900">
                        {l.lead_ref}
                      </td>
                      <td className="px-5 py-3 font-semibold text-slate-900">
                        {l.customer_name}
                      </td>
                      <td className="px-5 py-3 text-slate-700">{l.project_name}</td>
                      <td className="px-5 py-3 font-mono text-slate-700">
                        {l.unit_interest || 'Unit TBD'}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 font-semibold text-[#047857]">
                        {humanize(l.status)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 font-mono text-slate-500 tabular-nums">
                        {formatDate(l.protection_expires_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Inventory Uploader Switcher: High-Rise / Low-Rise Units vs Plotting Inventory */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 w-fit">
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
            onOpenAuth={onOpenAuth}
            onDataChanged={onDataChanged}
          />
        ) : (
          <PlotInventoryView
            key={`plots-${inventoryRefreshKey}`}
            user={user}
            onOpenAuth={onOpenAuth}
            onDataChanged={onDataChanged}
          />
        )}
      </div>

      {/* Embedded live Projects & Mandates Manager */}
      <ProjectsView
        user={user}
        onOpenAuth={onOpenAuth}
        onDataChanged={() => {
          setInventoryRefreshKey((k) => k + 1);
          onDataChanged();
        }}
      />
    </div>
  );
}
