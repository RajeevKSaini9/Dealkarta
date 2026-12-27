import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, UserPlus, X } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { AuthStatus, AuthUser } from '../types';

interface AuthPanelProps {
  authStatus: AuthStatus | null;
  onAuthenticated: (user: AuthUser) => void;
  onClose?: () => void;
  inline?: boolean;
}

export function AuthPanel({ authStatus, onAuthenticated, onClose, inline }: AuthPanelProps) {
  const defaultMode: 'claim' | 'login' | 'register' = authStatus?.bootstrap_available
    ? 'claim'
    : 'login';
  const [mode, setMode] = useState<'claim' | 'login' | 'register'>(defaultMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [partnerType, setPartnerType] = useState<'FREELANCER' | 'CONSULTANT' | 'DEALER'>('CONSULTANT');
  const [reraRef, setReraRef] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'claim') {
        const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/claim-admin', {
          method: 'POST',
          body: JSON.stringify({ full_name: fullName, email, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName,
            email,
            mobile,
            password,
            partner_type: partnerType,
            rera_ref: reraRef || undefined,
            referral_code: referralCode.trim() || undefined,
          }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  const card = (
    <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="relative h-28 w-full overflow-hidden bg-amber-950">
        <img
          src="/assets/aistudio/WhatsApp_Image_2026-12-27_at_13.15.20_e8e13f6b.jpeg"
          alt="DealKarta Real Estate Freelancer Portal"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-center"
        />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in panel"
            className="absolute right-3 top-3 rounded-lg bg-slate-950/60 p-1.5 text-white transition-colors hover:bg-slate-950/80"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="p-6">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            {mode === 'claim'
              ? 'Claim Master Account'
              : mode === 'register'
              ? 'Register Partner Account'
              : 'Sign in to DealKarta'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {mode === 'claim'
              ? 'Create the Master account with full rights to configure the platform, toggle Live Platform Ledger visibility, and assign Admin permissions.'
              : mode === 'register'
              ? 'Onboard as a real estate freelancer or channel partner with KYC verification and RERA tracking.'
              : 'Access your role-scoped DealKarta workspace using a server-verified session token.'}
          </p>
        </div>
      </div>

      <div className="mb-5 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
        {authStatus?.bootstrap_available && (
          <button
            type="button"
            onClick={() => {
              setMode('claim');
              setError('');
            }}
            className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'claim'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Claim Master
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError('');
          }}
          className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            mode === 'login'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError('');
          }}
          className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            mode === 'register'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Register Partner
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {(mode === 'claim' || mode === 'register') && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Rajeev Saini"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
            />
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700">Work Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
          />
        </div>

        {mode === 'register' && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Mobile Number</label>
                <input
                  type="tel"
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+91 98100 00000"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Partner Type</label>
                <select
                  value={partnerType}
                  onChange={(e) => setPartnerType(e.target.value as 'FREELANCER' | 'CONSULTANT' | 'DEALER')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                >
                  <option value="CONSULTANT">Consultant</option>
                  <option value="DEALER">Dealer</option>
                  <option value="FREELANCER">Freelancer</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">RERA Ref (optional)</label>
                <input
                  type="text"
                  value={reraRef}
                  onChange={(e) => setReraRef(e.target.value)}
                  placeholder="RC/HARERA/GGM/..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Referral Code (optional)</label>
                <input
                  type="text"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  placeholder="DK-XXXXXX"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none transition-colors focus:border-slate-900"
                />
              </div>
            </div>
          </>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700">
            Password {mode !== 'login' ? '(min 8 characters)' : ''}
          </label>
          <input
            type="password"
            required
            minLength={mode === 'login' ? 1 : 8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
          />
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EE2A24] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C81E19] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {mode === 'claim' ? (
            <ShieldCheck className="h-4 w-4" />
          ) : mode === 'register' ? (
            <UserPlus className="h-4 w-4" />
          ) : (
            <Lock className="h-4 w-4" />
          )}
          <span>
            {busy
              ? 'Verifying...'
              : mode === 'claim'
              ? 'Claim & Enter Workspace'
              : mode === 'register'
              ? 'Create Partner Account'
              : 'Sign In'}
          </span>
        </button>
      </form>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
        <span>Session tokens remain in memory only.</span>
        <a href="mailto:info@dealkarta.com" className="font-semibold text-[#0F172A] hover:text-[#EE2A24]">
          info@dealkarta.com
        </a>
      </div>
      </div>
    </div>
  );

  if (inline) {
    return <div className="flex items-center justify-center py-8">{card}</div>;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
      {card}
    </div>
  );
}
