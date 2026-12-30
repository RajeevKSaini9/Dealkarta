import { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Building2,
  CheckCircle2,
  HardHat,
  LogIn,
  MailCheck,
  Printer,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';

interface SignUpGuideViewProps {
  onOpenAuth: () => void;
  onNavigate?: (tab: string) => void;
}

interface SignupStep {
  num: string;
  title: string;
  where: string;
  description: string;
  details: string[];
  branch?: {
    yes: string;
    no: string;
  };
  icon: typeof UserPlus;
}

const PARTNER_SIGNUP_STEPS: SignupStep[] = [
  {
    num: '01',
    title: 'Choose Partner Role',
    where: 'Top Bar → Login / Register',
    description:
      'Click "Login / Register", switch to Register, and select the Partner option (freelancer or channel partner). Joining is completely free.',
    details: [
      'Enter your full name, city, and active mobile number.',
      'Provide a valid Email ID where you can receive the confirmation code.',
      'Create a secure password and optionally add a friend’s referral code.',
    ],
    icon: UserPlus,
  },
  {
    num: '02',
    title: 'Confirm Email OTP',
    where: 'OTP Verification Screen',
    description:
      'A 6-digit OTP is emailed to your Email ID. Your account is only created and activated after you confirm this code.',
    details: [
      'Open your email inbox (or Spam/Junk folder) and copy the 6-digit OTP.',
      'Enter the code and click "Verify OTP & Activate Account".',
      'If needed, use "Resend OTP" after the short countdown.',
    ],
    branch: {
      yes: 'Valid OTP entered → Partner account created & activated.',
      no: 'Not verified → Account is not created; cannot log in.',
    },
    icon: MailCheck,
  },
  {
    num: '03',
    title: 'Log In to Partner Portal',
    where: 'Login / Register → Sign In',
    description:
      'Sign in using your verified Email ID and password to unlock your private Partner Portal workspace and detailed partner guide.',
    details: [
      'Access live available inventory, booking tools, and MY Sale.',
      'Upload KYC documents to drop automatic TDS from 20% to 5%.',
      'Open the "Partner Guide" tab after login for the full step-by-step operations flow chart.',
    ],
    icon: LogIn,
  },
];

const BUILDER_SIGNUP_STEPS: SignupStep[] = [
  {
    num: '01',
    title: 'Choose Builder Role',
    where: 'Top Bar → Login / Register',
    description:
      'Click "Login / Register", switch to Register, and select the Builder option to onboard your developer company.',
    details: [
      'Enter company / brand name, contact person name, city, and mobile number.',
      'Provide your official Email ID for OTP verification.',
      'Add your RERA / registration details and set a secure password.',
    ],
    icon: HardHat,
  },
  {
    num: '02',
    title: 'Confirm Email OTP',
    where: 'OTP Verification Screen',
    description:
      'A 6-digit confirmation OTP is emailed to your company Email ID. Your builder account is created only after verification.',
    details: [
      'Check your inbox (and Spam/Junk folder) for the 6-digit OTP.',
      'Enter the code and click "Verify OTP & Activate Account".',
      'Use "Resend OTP" if the code expires before confirmation.',
    ],
    branch: {
      yes: 'Valid OTP entered → Builder account created & activated.',
      no: 'Not verified → Account is not created; cannot log in.',
    },
    icon: MailCheck,
  },
  {
    num: '03',
    title: 'Log In Directly to Builder Home',
    where: 'Builder Portal Workspace',
    description:
      'Signing in redirects you straight to your private Builder Home page—isolated to your own company’s projects and inventory.',
    details: [
      'Only your own projects and uploaded Available, Booked, and Sold units are shown.',
      'New projects go live after Admin verification checks are completed.',
      'Open the "Builder Guide" tab inside your login for the full operations flow chart.',
    ],
    icon: Building2,
  },
];

function SignupFlowSection({
  id,
  kicker,
  title,
  subtitle,
  steps,
  icon: HeaderIcon,
  accentColor,
}: {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  steps: SignupStep[];
  icon: typeof Users;
  accentColor: string;
}) {
  return (
    <section
      id={id}
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: accentColor }}
          >
            <HeaderIcon className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {kicker}
            </p>
            <h2 className="mt-0.5 font-display text-lg font-bold text-[#0F172A]">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-600">{subtitle}</p>
          </div>
        </div>
      </div>

      {/* Connected 3-step horizontal flow chart on desktop, vertical on mobile */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-stretch">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          return (
            <div key={step.num} className="contents">
              <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#0F766E] tabular-nums">
                      Step {step.num}
                    </span>
                    <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                  </div>
                  <h3 className="mt-2 font-display text-sm font-bold text-[#0F172A]">
                    {step.title}
                  </h3>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">{step.where}</p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-700">{step.description}</p>
                  <ul className="mt-3 space-y-1.5 text-[11px] text-slate-600">
                    {step.details.map((d) => (
                      <li key={d} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                        <span>{d}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {step.branch && (
                  <div className="mt-4 space-y-1 border-t border-slate-200 pt-3 text-[11px]">
                    <p className="font-semibold text-[#047857]">✓ {step.branch.yes}</p>
                    <p className="text-red-700">✕ {step.branch.no}</p>
                  </div>
                )}
              </div>

              {idx < steps.length - 1 && (
                <div
                  className="flex items-center justify-center py-0.5 text-slate-300 lg:px-1 lg:py-0"
                  aria-hidden="true"
                >
                  <ArrowRight className="hidden h-5 w-5 text-[#0F766E] lg:block" />
                  <ArrowDown className="h-5 w-5 text-[#0F766E] lg:hidden" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SignUpGuideView({ onOpenAuth }: SignUpGuideViewProps) {
  const [filter, setFilter] = useState<'both' | 'partner' | 'builder'>('both');

  return (
    <div className="space-y-8 print:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-[#0F766E]">Getting Started</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl [text-wrap:balance]">
            Sign Up Guide for Partners &amp; Builders
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Both freelancers/channel partners and developer companies follow a quick 3-step signup with mandatory Email OTP confirmation. Full portal guides unlock automatically inside your account after you log in.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-semibold">
            {(
              [
                ['both', 'Both'],
                ['partner', 'Partner'],
                ['builder', 'Builder'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 transition-colors ${
                  filter === key
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / PDF</span>
          </button>

          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EE2A24] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C81E19]"
          >
            <span>Register Now</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Partner Sign-Up Flow Chart */}
      {(filter === 'both' || filter === 'partner') && (
        <SignupFlowSection
          id="partner-signup-flow"
          kicker="For Freelancers & Channel Partners"
          title="Partner Sign-Up Process"
          subtitle="Free joining · Verify Email ID with 6-digit OTP to activate your Partner Portal"
          steps={PARTNER_SIGNUP_STEPS}
          icon={Users}
          accentColor="#EE2A24"
        />
      )}

      {/* Builder Sign-Up Flow Chart */}
      {(filter === 'both' || filter === 'builder') && (
        <SignupFlowSection
          id="builder-signup-flow"
          kicker="For Developer Companies"
          title="Builder Sign-Up Process"
          subtitle="Official developer onboarding · Verify Email ID with 6-digit OTP to activate your Builder Portal"
          steps={BUILDER_SIGNUP_STEPS}
          icon={HardHat}
          accentColor="#0F766E"
        />
      )}

      {/* Security & Next Steps Note */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F766E] border border-slate-200">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <p className="font-display text-sm font-bold text-[#0F172A]">
              Detailed User Guides Unlock After Login
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              Once your email OTP is confirmed and you sign in, partners receive the full <strong>Partner Guide</strong> and builders receive the full <strong>Builder Guide</strong> inside their private portal.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenAuth}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 print:hidden"
        >
          <span>Login / Register</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </section>
    </div>
  );
}
