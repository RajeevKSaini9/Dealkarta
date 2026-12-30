import { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  Headset,
  Home,
  LayoutGrid,
  Printer,
  ReceiptIndianRupee,
  ShieldCheck,
  Smartphone,
  Users,
  Wallet,
  Workflow,
} from 'lucide-react';
import type { AuthUser } from '../types';

interface PartnerGuideViewProps {
  user: AuthUser | null;
  onNavigate: (tab: string) => void;
  onOpenAuth: () => void;
}

type GuideStepId =
  | 'home'
  | 'inventory'
  | 'book'
  | 'manager'
  | 'payment'
  | 'kyc'
  | 'tds'
  | 'commission'
  | 'other';

interface GuideStep {
  id: GuideStepId;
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

const GUIDE_STEPS: GuideStep[] = [
  {
    id: 'home',
    num: '01',
    phase: 1,
    title: 'Partner Home & Milestone Alerts',
    shortTitle: 'Home Page',
    where: 'Sidebar → Home',
    summary:
      'Review live RERA-verified projects, browse cities, and receive pop-up alerts whenever a booking reaches its commission release %.',
    bullets: [
      'Quick search projects by city, category, or project name.',
      'Automatic pop-up alert appears when client payment hits the project’s commission release threshold.',
      'Click "View Bookings" on an alert to jump straight into MY Sale.',
    ],
    tip: 'Check Home regularly so you never miss a commission release eligibility notification.',
    actionLabel: 'Go to Home',
    actionTarget: 'overview',
    icon: Home,
  },
  {
    id: 'inventory',
    num: '02',
    phase: 1,
    title: 'Browse Live Inventory',
    shortTitle: 'Check Inventory',
    where: 'Sidebar → Projects',
    summary:
      'Open any approved project to view details, photos, brochures, commission terms, and real-time available plots or tower units.',
    bullets: [
      'Filter live projects by city, category (Plots, Residential, Commercial, Villas), or search term.',
      'Only Available inventory appears publicly — Booked and Sold units are hidden automatically.',
      'For plotted projects, view plot size (sq yd), MRP per sq yd, and freelancer rate terms.',
    ],
    tip: 'If a plot or flat is no longer shown under Projects, it has already been booked or sold.',
    actionLabel: 'Browse Projects',
    actionTarget: 'projects',
    icon: Building2,
  },
  {
    id: 'book',
    num: '03',
    phase: 1,
    title: 'Book Plot or Unit',
    shortTitle: 'Book Unit',
    where: 'Project Detail → Available Unit',
    summary:
      'Reserve an available plot or apartment for your buyer. The unit is instantly locked under your account and removed from public listings.',
    bullets: [
      'Select an Available plot or tower unit and submit your client’s booking details.',
      'The inventory status immediately changes from Available to Booked.',
      'Only you (in MY Sale), the project’s builder, and DealKarta™ admin can see your booked unit.',
    ],
    tip: 'Booked units stay protected under your partner profile while you collect client payments.',
    actionLabel: 'View Available Units',
    actionTarget: 'projects',
    icon: ShieldCheck,
  },
  {
    id: 'manager',
    num: '04',
    phase: 2,
    title: 'Builder Manager Assistance',
    shortTitle: 'Manager Support',
    where: 'MY Sale → Booking Card',
    summary:
      'As soon as a unit is booked, the builder’s assigned Sales & Closing Manager(s) appear on your booking to assist you and your client.',
    bullets: [
      'Shows each assigned manager’s full name, designation, phone number, and email.',
      'Coordinate site presentations, client meetings, documentation, and closing procedures.',
      'If a builder assigned multiple managers, all assigned contacts appear automatically.',
    ],
    tip: 'Reach out to the listed manager right after booking to schedule client presentations smoothly.',
    actionLabel: 'Open MY Sale',
    actionTarget: 'mysale',
    icon: Users,
  },
  {
    id: 'payment',
    num: '05',
    phase: 2,
    title: 'Update Payments & Receipts',
    shortTitle: 'Update Payment',
    where: 'Sidebar → MY Sale → Update Payment',
    summary:
      'Track all your Booked and Sold units inside MY Sale and upload every client payment with amount, Transaction ID / UTR, and receipt image.',
    bullets: [
      'Click "Update Payment" on any booked unit inside MY Sale.',
      'Enter the payment Amount, Transaction ID / UTR reference, and attach a picture/screenshot of the receipt.',
      'Updates save directly to the database and display in your payment history immediately.',
      'When full payment is completed, the unit automatically changes from Booked to Sold.',
    ],
    tip: 'Clear receipt pictures and exact UTR numbers speed up verification and commission release.',
    actionLabel: 'Go to MY Sale',
    actionTarget: 'mysale',
    icon: ReceiptIndianRupee,
  },
  {
    id: 'kyc',
    num: '06',
    phase: 2,
    title: 'Upload & Submit KYC Documents',
    shortTitle: 'KYC Upload',
    where: 'Sidebar → My Account',
    summary:
      'Upload your PAN Card, Aadhaar/ID, RERA Certificate, Cancelled Cheque, or GST proof, then click Submit KYC for Verification.',
    bullets: [
      'Choose document type and upload JPG, PNG, WebP, or PDF (under 6 MB each).',
      'Click "Submit KYC for Verification" after uploading to send your file to the Admin Verification Queue.',
      'Track live status (Pending, Approved, or Rejected) directly in My Account.',
    ],
    tip: 'Uploading alone saves a draft — always click "Submit KYC for Verification" so Admin reviews it.',
    actionLabel: 'Open My Account',
    actionTarget: 'account',
    icon: FileCheck2,
  },
  {
    id: 'tds',
    num: '07',
    phase: 3,
    title: 'Automatic TDS Rate Check',
    shortTitle: 'Auto TDS (5% / 20%)',
    where: 'My Account → Commission & Level',
    summary:
      'Your TDS percentage adjusts automatically based on whether your PAN Card is submitted and approved by Admin.',
    bullets: [
      'Automatic calculation applies to estimated net commission payouts.',
      'Gross amount is kept hidden on the Commission & Level summary — only net entitlement and active TDS % are shown.',
    ],
    branchNote: {
      yes: 'PAN uploaded & KYC approved → Automatic 5% TDS.',
      no: 'PAN missing or KYC pending/rejected → Automatic 20% TDS.',
    },
    tip: 'Completing and getting PAN KYC approved drops your TDS automatically from 20% to 5%.',
    actionLabel: 'Check My TDS Status',
    actionTarget: 'account',
    icon: CreditCard,
  },
  {
    id: 'commission',
    num: '08',
    phase: 3,
    title: 'Track Commission, Levels & Payouts',
    shortTitle: 'Commissions',
    where: 'Commission Model / My Account',
    summary:
      'Monitor your earned net commission, tier/level progression, release milestones, and payout readiness inside your portal.',
    bullets: [
      'View transparent payout rules and tier perks in the "Commission Model" tab.',
      'See how many bookings are needed to advance to higher partner levels.',
      'Unlock payout eligibility automatically once client payment crosses the project release %.',
    ],
    tip: 'Higher partner tiers increase your partner share percentage across future bookings.',
    actionLabel: 'View Commission Model',
    actionTarget: 'commission',
    icon: Wallet,
  },
  {
    id: 'other',
    num: '09',
    phase: 3,
    title: 'Referrals, Leaderboard, App & Support',
    shortTitle: 'Other Tools',
    where: 'Across Partner Portal',
    summary:
      'Grow faster by referring fellow partners, tracking rankings, installing DealKarta™ on your phone, and reaching support when needed.',
    bullets: [
      'Copy your unique Referral Code from My Account to earn referral bonuses on active signups.',
      'Check top-performing partners and standings under the Leaderboard tab.',
      'Tap "Install App" (Android/Chrome) or "Install on iOS" (Safari) to add DealKarta™ to your home screen.',
      'Raise payout, KYC, or booking questions through support (info@dealkarta.com).',
    ],
    tip: 'The installed PWA uses the exact same live login, inventory, and MY Sale records on your phone.',
    actionLabel: 'View Leaderboard',
    actionTarget: 'leaderboard',
    icon: Award,
  },
];

const PHASES: Array<{
  num: 1 | 2 | 3;
  title: string;
  subtitle: string;
  stepIds: GuideStepId[];
}> = [
  {
    num: 1,
    title: '01. Home, Inventory & Booking',
    subtitle: 'Check milestone alerts, browse only available units, and lock your buyer’s unit',
    stepIds: ['home', 'inventory', 'book'],
  },
  {
    num: 2,
    title: '02. Manager Support, Payments & KYC',
    subtitle: 'Collaborate with builder managers, upload payment proof in MY Sale, and submit KYC',
    stepIds: ['manager', 'payment', 'kyc'],
  },
  {
    num: 3,
    title: '03. Auto TDS, Commissions & Growth',
    subtitle: 'Automatic 5% vs 20% TDS, level progression, referrals, leaderboard, and mobile app',
    stepIds: ['tds', 'commission', 'other'],
  },
];

const OTHER_OPERATIONS = [
  {
    area: 'My Account Profile',
    action: 'Update display name, city, RERA reference, and contact details.',
    note: 'Used on booking records and verification reviews.',
  },
  {
    area: 'KYC Submission',
    action: 'Upload PAN, Aadhaar, RERA, Bank Cheque, or GST proof and submit to Admin Queue.',
    note: 'Approval automatically drops TDS from 20% to 5%.',
  },
  {
    area: 'Commission Release Alerts',
    action: 'Dismiss or act on milestone pop-up alerts shown on Home.',
    note: 'Triggered automatically when client payment hits release %.',
  },
  {
    area: 'Referral Program',
    action: 'Copy and share your personal referral code from My Account.',
    note: 'Tracked automatically for eligible referral rewards.',
  },
  {
    area: 'Leaderboard',
    action: 'Compare partner performance and active bookings across the network.',
    note: 'Updated dynamically from live bookings.',
  },
  {
    area: 'Mobile App (PWA)',
    action: 'Use Install App on Android/Desktop or Add to Home Screen on iOS Safari.',
    note: 'Same login, real-time inventory, and offline shell support.',
  },
  {
    area: 'Support & Policies',
    action: 'Review Terms, Privacy, RERA disclosure, and Grievance redressal in the footer.',
    note: 'Contact info@dealkarta.com for escalation.',
  },
];

export function PartnerGuideView({ onNavigate }: PartnerGuideViewProps) {
  const [viewMode, setViewMode] = useState<'flowchart' | 'checklist'>('flowchart');
  const [selectedStepId, setSelectedStepId] = useState<GuideStepId>('home');

  const selectedStep = GUIDE_STEPS.find((s) => s.id === selectedStepId) || GUIDE_STEPS[0];
  const SelectedIcon = selectedStep.icon;

  return (
    <div className="space-y-8 print:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-[#0F766E]">Partner Portal Guide</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl [text-wrap:balance]">
            How to Operate Inside Your Partner Login
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Step-by-step operations flow chart inside your Partner Portal—checking available inventory, booking units, working with assigned builder managers, updating payments in MY Sale, KYC approval, automatic TDS, and payouts.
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
                .map((id) => GUIDE_STEPS.find((s) => s.id === id))
                .filter((s): s is GuideStep => Boolean(s));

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
                                <p className="font-medium text-[#047857]">✓ Approved PAN → 5% TDS</p>
                                <p className="text-slate-500">✕ Pending / Missing → 20% TDS</p>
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

          {/* Selected Step Detail Inspector */}
          <section
            aria-label="Selected step details"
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
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] print:hidden"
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
                    <p className="font-semibold text-[#0F172A]">Decision Rule</p>
                    <p className="mt-2 font-medium text-[#047857]">✓ {selectedStep.branchNote.yes}</p>
                    <p className="mt-1.5 text-red-700">✕ {selectedStep.branchNote.no}</p>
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
                Complete Partner Operations Checklist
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
                  {GUIDE_STEPS.map((s) => (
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
                Additional Operations Inside Partner Login
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Area</th>
                    <th className="px-4 py-2.5 font-semibold">What Partners Can Do</th>
                    <th className="px-4 py-2.5 font-semibold">Key Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {OTHER_OPERATIONS.map((row) => (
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
                <Smartphone className="h-4 w-4" />
              </div>
              <div>
                <p className="font-display text-sm font-bold text-[#0F172A]">Need Partner Support?</p>
                <p className="text-xs text-slate-600">
                  Print this guide as PDF or contact info@dealkarta.com for assistance.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 print:hidden">
              <a
                href="mailto:info@dealkarta.com"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Headset className="h-3.5 w-3.5" />
                <span>Contact Support</span>
              </a>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-bold text-white hover:bg-[#C81E19]"
              >
                <span>Explore Projects</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
