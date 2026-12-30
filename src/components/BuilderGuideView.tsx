import { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Headset,
  Home,
  IndianRupee,
  Layers,
  LayoutGrid,
  Printer,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Workflow,
} from 'lucide-react';
import type { AuthUser } from '../types';

interface BuilderGuideViewProps {
  user: AuthUser | null;
  onNavigate: (tab: string) => void;
}

type BuilderStepId =
  | 'home'
  | 'add-project'
  | 'plot-pricing'
  | 'inventory'
  | 'managers'
  | 'edit-project'
  | 'approval'
  | 'deals'
  | 'pwa';

interface BuilderStep {
  id: BuilderStepId;
  num: string;
  phase: 1 | 2 | 3;
  title: string;
  shortTitle: string;
  where: string;
  summary: string;
  bullets: string[];
  branchNote?: {
    yes: string;
    no: string;
  };
  tip: string;
  actionLabel: string;
  actionTarget: string;
  icon: typeof Home;
}

const BUILDER_STEPS: BuilderStep[] = [
  {
    id: 'home',
    num: '01',
    phase: 1,
    title: 'Builder Home Dashboard',
    shortTitle: 'Builder Home',
    where: 'Sidebar → Builder Home',
    summary:
      'Whenever you log in as a builder company, you land directly on Builder Home showing strictly your own projects and live inventory summary.',
    bullets: [
      'Other builders’ projects, units, and bookings are completely hidden from your account.',
      'See instant totals for your Available, Booked, and Sold inventory through DealKarta™.',
      'Quickly edit project details, plot pricing, or release % directly from each project row.',
    ],
    tip: 'Use Builder Home as your daily snapshot for available stock and active portal bookings.',
    actionLabel: 'Go to Builder Home',
    actionTarget: 'builder',
    icon: Home,
  },
  {
    id: 'add-project',
    num: '02',
    phase: 1,
    title: 'Add a New Project',
    shortTitle: 'Add Project',
    where: 'Projects Page → Middle Section',
    summary:
      'On your Projects page, your existing projects appear at the top, the Add New Project form sits in the middle, and Assign a Manager is at the bottom.',
    bullets: [
      'Enter project name, category (Plots, Residential, Commercial, Villas), city, address, and RERA reference.',
      'Upload project images and brochure PDFs directly with your submission.',
      'New projects start as Pending Approval and appear publicly only after Admin verifies and approves them.',
    ],
    tip: 'Attach clear brochures and RERA details upfront to speed up Admin approval.',
    actionLabel: 'Open Projects Page',
    actionTarget: 'projects',
    icon: Building2,
  },
  {
    id: 'plot-pricing',
    num: '03',
    phase: 1,
    title: 'Set Plotted Project Pricing',
    shortTitle: 'MRP & Rate',
    where: 'Builder Home / Edit Project Modal',
    summary:
      'For plotted projects, enter two simple values: MRP per sq yd and Freelancer Rate to offer per sq yd.',
    bullets: [
      'MRP per sq yd must always be higher than the Freelancer Rate per sq yd.',
      'The platform automatically calculates Rate Value as the difference (MRP − Freelancer Rate).',
      'Update pricing anytime from Builder Home or inside "Edit Details & Rate".',
    ],
    tip: 'Double-check both rates before saving; live approved projects route rate changes through Admin review.',
    actionLabel: 'Manage Pricing',
    actionTarget: 'builder',
    icon: IndianRupee,
  },
  {
    id: 'inventory',
    num: '04',
    phase: 2,
    title: 'Add, Filter & Remove Inventory',
    shortTitle: 'Inventory',
    where: 'Builder Home → Plots / Tower Units',
    summary:
      'Upload plots or tower units individually or in bulk, filter across statuses, and remove units anytime.',
    bullets: [
      'Switch cleanly between Tower Units (Residential / Commercial / Villas) and Plots.',
      'Use filter tabs to view All, Available, Booked, or Sold units belonging strictly to your projects.',
      'Add new inventory or click Remove on any plot/unit whenever stock changes.',
    ],
    tip: 'Booked and Sold units remain visible to you here while automatically hiding from public partner listings.',
    actionLabel: 'Open Inventory',
    actionTarget: 'builder',
    icon: Layers,
  },
  {
    id: 'managers',
    num: '05',
    phase: 2,
    title: 'Assign One or More Managers',
    shortTitle: 'Assign Managers',
    where: 'Projects Page → Bottom Section',
    summary:
      'Assign dedicated company managers who assist partners and clients with site presentations, queries, and booking procedures.',
    bullets: [
      'Add manager name, designation, mobile number, email, and optionally scope them to specific projects.',
      'Click "Add More Managers" / "Add Another Manager" anytime to assign multiple managers.',
      'When a partner books your unit, your assigned manager contact(s) appear automatically on their booking.',
    ],
    tip: 'Assigning at least one active manager per project ensures partners close deals smoothly.',
    actionLabel: 'Assign Managers',
    actionTarget: 'projects',
    icon: UserCheck,
  },
  {
    id: 'edit-project',
    num: '06',
    phase: 2,
    title: 'Edit Project Details & Release %',
    shortTitle: 'Edit Details',
    where: 'Builder Home / Project → Edit Details & Rate',
    summary:
      'Modify project name, city, address, RERA ref, summary, plotted rates, or payment release % anytime.',
    bullets: [
      'Click "Edit Details & Rate" to update any field in one unified modal.',
      'Adjust the "Release at % paid" threshold per project right on Builder Home.',
      'All edits validate immediately before submission.',
    ],
    tip: 'Already-approved live projects protect buyers and partners by requiring Admin sign-off on changes.',
    actionLabel: 'Edit My Projects',
    actionTarget: 'builder',
    icon: Edit3,
  },
  {
    id: 'approval',
    num: '07',
    phase: 3,
    title: 'Admin Approval for Live Project Edits',
    shortTitle: 'Admin Approval',
    where: 'Automatic Routing → Admin Queue',
    summary:
      'Any change made to an already-approved live project is sent to DealKarta™ Admin for review. Partners keep seeing the approved version until it is approved.',
    bullets: [
      'A "Pending admin approval" badge appears next to your project while edits wait for review.',
      'Admin compares Current (Live) vs. Requested (New) values and approves or rejects with a note.',
      'Once approved, your changes publish live automatically and you receive a notification.',
    ],
    branchNote: {
      yes: 'Live approved project edited → Sent to Admin queue; live details unchanged until approved.',
      no: 'Pending / Draft project edited → Updates apply immediately.',
    },
    tip: 'You can keep updating other fields while a request is pending; they merge cleanly into one review request.',
    actionLabel: 'Check Project Status',
    actionTarget: 'builder',
    icon: ClipboardCheck,
  },
  {
    id: 'deals',
    num: '08',
    phase: 3,
    title: 'Monitor Booked & Sold Units',
    shortTitle: 'Booked & Sold',
    where: 'Builder Home → Inventory Filters',
    summary:
      'Track every plot or tower unit booked or sold through DealKarta™ partners inside your isolated company dashboard.',
    bullets: [
      'Available count reflects live stock open to verified partners.',
      'Booked units are locked immediately so two partners can never double-book.',
      'Units move automatically to Sold once complete payment is confirmed.',
    ],
    tip: 'Check the Booked and Sold filter tabs to reconcile sales with your assigned managers.',
    actionLabel: 'View Sold & Booked',
    actionTarget: 'builder',
    icon: ShieldCheck,
  },
  {
    id: 'pwa',
    num: '09',
    phase: 3,
    title: 'Install Mobile App (PWA) & Support',
    shortTitle: 'App & Support',
    where: 'Sidebar → Install App',
    summary:
      'Install DealKarta™ directly to your Android or iPhone home screen and reach the team whenever you need onboarding help.',
    bullets: [
      'Use "Install App" (Android/Chrome) or "Install on iOS" (Safari) right in the sidebar.',
      'Opens in standalone app mode connected to your live Builder Home and inventory.',
      'Contact info@dealkarta.com for verification, project approval, or account assistance.',
    ],
    tip: 'The mobile app keeps your project status and manager contacts one tap away during site visits.',
    actionLabel: 'Back to Builder Home',
    actionTarget: 'builder',
    icon: Smartphone,
  },
];

const PHASES: Array<{
  num: 1 | 2 | 3;
  title: string;
  subtitle: string;
  stepIds: BuilderStepId[];
}> = [
  {
    num: 1,
    title: '01. Workspace & Project Setup',
    subtitle: 'Your private Builder Home, adding projects, and plotted MRP / freelancer rate setup',
    stepIds: ['home', 'add-project', 'plot-pricing'],
  },
  {
    num: 2,
    title: '02. Inventory, Managers & Edits',
    subtitle: 'Manage Available/Booked/Sold units, assign multiple managers, and edit details anytime',
    stepIds: ['inventory', 'managers', 'edit-project'],
  },
  {
    num: 3,
    title: '03. Approvals, Tracking & Mobile App',
    subtitle: 'Live edit approval protection, booked/sold reconciliation, PWA install, and support',
    stepIds: ['approval', 'deals', 'pwa'],
  },
];

const BUILDER_OPERATIONS = [
  {
    area: 'Builder Home',
    action: 'View only your company’s projects with Available, Booked, and Sold inventory counts.',
    note: 'Strictly isolated from all other developer companies.',
  },
  {
    area: 'Projects Page Layout',
    action: 'Projects list on top, Add New Project in the middle, Assign a Manager at the bottom.',
    note: 'Everything in one streamlined flow.',
  },
  {
    area: 'Plotted Pricing',
    action: 'Enter MRP per sq yd and Freelancer Rate per sq yd.',
    note: 'Rate Value is auto-calculated as MRP − Freelancer Rate.',
  },
  {
    area: 'Inventory Controls',
    action: 'Add single/bulk plots or tower units, filter by status, and remove units anytime.',
    note: 'Booked & Sold units stay hidden from public Projects.',
  },
  {
    area: 'Multiple Managers',
    action: 'Add one or more managers and use Add More Managers anytime.',
    note: 'Automatically shared with partners when they book your unit.',
  },
  {
    area: 'Live Edit Protection',
    action: 'Edits to already-approved projects go to Admin for approval before updating publicly.',
    note: 'Shows a Pending admin approval badge while under review.',
  },
  {
    area: 'Mobile App (PWA)',
    action: 'Install DealKarta™ on Android or iOS directly from the sidebar.',
    note: 'Same live account and real-time inventory.',
  },
];

export function BuilderGuideView({ onNavigate }: BuilderGuideViewProps) {
  const [viewMode, setViewMode] = useState<'flowchart' | 'checklist'>('flowchart');
  const [selectedStepId, setSelectedStepId] = useState<BuilderStepId>('home');

  const selectedStep = BUILDER_STEPS.find((s) => s.id === selectedStepId) || BUILDER_STEPS[0];
  const SelectedIcon = selectedStep.icon;

  return (
    <div className="space-y-8 print:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-[#0F766E]">Builder Portal Guide</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl [text-wrap:balance]">
            How to Manage Your Projects &amp; Inventory
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Complete step-by-step workflow for developer companies logged into DealKarta™—from adding projects, plotted pricing, and inventory management to assigning managers and admin approval on live edits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('flowchart')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                viewMode === 'flowchart'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              <Workflow className="h-3.5 w-3.5" />
              <span>Flow Chart</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('checklist')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                viewMode === 'checklist'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>All Operations</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {viewMode === 'flowchart' ? (
        <div className="space-y-8">
          <div className="space-y-6">
            {PHASES.map((phase, phaseIdx) => {
              const steps = phase.stepIds
                .map((id) => BUILDER_STEPS.find((s) => s.id === id))
                .filter((s): s is BuilderStep => Boolean(s));

              return (
                <section key={phase.num} className="space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-[#0F172A]">
                      {phase.title}
                    </h2>
                    <p className="text-xs text-slate-500">{phase.subtitle}</p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-stretch">
                    {steps.map((step, idx) => {
                      const StepIcon = step.icon;
                      const isSelected = selectedStepId === step.id;
                      return (
                        <div key={step.id} className="contents">
                          <button
                            type="button"
                            onClick={() => setSelectedStepId(step.id)}
                            className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                              isSelected
                                ? 'border-[#0F766E] bg-[#F2FAF8]'
                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`font-mono text-xs font-bold tabular-nums ${
                                    isSelected ? 'text-[#0F766E]' : 'text-slate-400'
                                  }`}
                                >
                                  {step.num}
                                </span>
                                <StepIcon
                                  className={`h-4 w-4 shrink-0 ${
                                    isSelected
                                      ? 'text-[#0F766E]'
                                      : 'text-slate-400 group-hover:text-slate-600'
                                  }`}
                                />
                              </div>
                              <p className="mt-2 font-display text-sm font-bold text-[#0F172A]">
                                {step.shortTitle}
                              </p>
                              <p className="mt-1 text-[11px] leading-snug text-slate-600">
                                {step.where}
                              </p>
                            </div>

                            {step.branchNote && (
                              <div className="mt-3 space-y-1 border-t border-slate-200/80 pt-2.5 text-[11px]">
                                <p className="font-medium text-amber-800">⧗ Live Edit → Admin Review</p>
                                <p className="text-[#047857]">✓ Draft Edit → Instant</p>
                              </div>
                            )}
                          </button>

                          {idx < steps.length - 1 && (
                            <div
                              className="flex items-center justify-center py-0.5 text-slate-300 lg:px-1 lg:py-0"
                              aria-hidden="true"
                            >
                              <ArrowRight className="hidden h-4 w-4 lg:block" />
                              <ArrowDown className="h-4 w-4 lg:hidden" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {phaseIdx < PHASES.length - 1 && (
                    <div className="flex flex-col items-center justify-center py-1 text-slate-300" aria-hidden="true">
                      <div className="h-4 w-px bg-slate-200" />
                      <ArrowDown className="h-4 w-4 text-[#0F766E]" />
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {/* Selected Step Details */}
          <section
            aria-label="Selected builder step details"
            className="rounded-xl border border-slate-200 bg-white p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F2FAF8] text-[#0F766E]">
                  <SelectedIcon className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-mono text-xs text-slate-500 tabular-nums">
                    Step {selectedStep.num} · Phase {selectedStep.phase} · {selectedStep.where}
                  </p>
                  <h3 className="mt-0.5 font-display text-lg font-bold text-[#0F172A]">
                    {selectedStep.title}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate(selectedStep.actionTarget)}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#0D625B] print:hidden"
              >
                <span>{selectedStep.actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-7">
                <p className="text-sm leading-relaxed text-slate-700">{selectedStep.summary}</p>
                <ul className="space-y-2 text-xs text-slate-600">
                  {selectedStep.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3 lg:col-span-5">
                {selectedStep.branchNote && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs">
                    <p className="font-semibold text-[#0F172A]">Approval Rule</p>
                    <p className="mt-2 font-medium text-amber-800">⧗ {selectedStep.branchNote.yes}</p>
                    <p className="mt-1.5 text-[#047857]">✓ {selectedStep.branchNote.no}</p>
                  </div>
                )}

                <div className="rounded-lg border border-slate-200 bg-[#F2FAF8]/60 p-4 text-xs">
                  <p className="font-semibold text-[#0F172A]">Helpful Tip</p>
                  <p className="mt-1 leading-relaxed text-slate-700">{selectedStep.tip}</p>
                </div>
              </div>
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Complete Builder Portal Checklist
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Click any row to open it in the interactive flow chart view.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Step</th>
                    <th className="px-4 py-2.5 font-semibold">Action</th>
                    <th className="px-4 py-2.5 font-semibold">Where to Go</th>
                    <th className="px-4 py-2.5 font-semibold">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {BUILDER_STEPS.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => {
                        setSelectedStepId(s.id);
                        setViewMode('flowchart');
                      }}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-bold text-[#0F766E] tabular-nums">
                        {s.num}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#0F172A]">
                        {s.title}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{s.where}</td>
                      <td className="px-4 py-3 text-slate-600">{s.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Key Builder Portal Rules &amp; Operations
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Area</th>
                    <th className="px-4 py-2.5 font-semibold">What Builders Can Do</th>
                    <th className="px-4 py-2.5 font-semibold">Key Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {BUILDER_OPERATIONS.map((row) => (
                    <tr key={row.area}>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#0F172A]">
                        {row.area}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{row.action}</td>
                      <td className="px-4 py-3 text-slate-500">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                <Headset className="h-4 w-4" />
              </div>
              <div>
                <p className="font-display text-sm font-bold text-[#0F172A]">Need Builder Support?</p>
                <p className="text-xs text-slate-600">
                  Reach out to info@dealkarta.com for project approval questions or technical help.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('builder')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white hover:bg-[#0D625B] print:hidden"
            >
              <span>Go to Builder Home</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
