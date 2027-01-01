import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  Eye,
  EyeOff,
  FileText,
  Lock,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import { signInWithGoogle } from '../lib/firebase';
import type { AuthStatus, AuthUser, KycDocType } from '../types';

const KYC_DOC_OPTIONS: Array<{ value: KycDocType; label: string }> = [
  { value: 'PAN_CARD', label: 'PAN Card' },
  { value: 'AADHAAR_ID', label: 'Aadhaar / ID Proof' },
  { value: 'RERA_CERT', label: 'RERA Certificate' },
  { value: 'BANK_CHEQUE', label: 'Cancelled Cheque / Bank Proof' },
  { value: 'GST_CERT', label: 'GST Certificate' },
  { value: 'OTHER', label: 'Other Document' },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

interface AuthPanelProps {
  authStatus: AuthStatus | null;
  onAuthenticated: (user: AuthUser) => void;
  onClose?: () => void;
  inline?: boolean;
  initialResetToken?: string | null;
  initialResetEmail?: string | null;
  onClearResetToken?: () => void;
}

interface OtpResponse {
  otp_sent: boolean;
  email: string;
  account_role: 'PARTNER' | 'BUILDER';
  expires_at: string;
  email_delivered: boolean;
  email_mode: 'smtp' | 'preview';
  email_error?: string | null;
  preview_otp?: string | null;
}

export function AuthPanel({
  authStatus,
  onAuthenticated,
  onClose,
  inline,
  initialResetToken,
  initialResetEmail,
  onClearResetToken,
}: AuthPanelProps) {
  const defaultMode: 'claim' | 'login' | 'register' | 'forgot' = initialResetToken
    ? 'forgot'
    : authStatus?.bootstrap_available
    ? 'claim'
    : 'login';
  const [mode, setMode] = useState<'claim' | 'login' | 'register' | 'forgot'>(defaultMode);
  const [forgotStep, setForgotStep] = useState<'request' | 'confirm'>(
    initialResetToken ? 'confirm' : 'request'
  );
  const [resetToken, setResetToken] = useState<string>(initialResetToken || '');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [registerRole, setRegisterRole] = useState<'PARTNER' | 'BUILDER'>('PARTNER');
  const [otpStep, setOtpStep] = useState<'form' | 'verify'>('form');
  const [otpCode, setOtpCode] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [otpExpiresAt, setOtpExpiresAt] = useState<string | null>(null);
  const [otpDelivered, setOtpDelivered] = useState(false);
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Common fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(initialResetEmail || '');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');

  // Partner fields
  const [partnerType, setPartnerType] = useState<'FREELANCER' | 'CONSULTANT' | 'DEALER'>('CONSULTANT');
  const [reraRef, setReraRef] = useState('');
  const [panRef, setPanRef] = useState('');
  const [gstRef, setGstRef] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [pendingDocType, setPendingDocType] = useState<KycDocType>('PAN_CARD');
  const [kycFiles, setKycFiles] = useState<Array<{ doc_type: KycDocType; file: File }>>([]);

  // Builder fields
  const [builderBrandName, setBuilderBrandName] = useState('');
  const [builderLegalName, setBuilderLegalName] = useState('');
  const [builderRegRef, setBuilderRegRef] = useState('');
  const [builderCity, setBuilderCity] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (initialResetToken) {
      setMode('forgot');
      setForgotStep('confirm');
      setResetToken(initialResetToken);
      if (initialResetEmail) setEmail(initialResetEmail);
      setNotice('Email link verified. Choose a new password below.');
      setError('');
    }
  }, [initialResetToken, initialResetEmail]);

  function resetOtpState() {
    setOtpStep('form');
    setOtpCode('');
    setOtpEmail('');
    setOtpExpiresAt(null);
    setOtpDelivered(false);
    setPreviewOtp(null);
    setResendCooldown(0);
    setNotice('');
  }

  async function handleGoogleSignIn() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const res = await fetch('/api/auth/firebase', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : null;
      if (!res.ok) {
        throw new Error(data?.error || `Google sign-in failed (${res.status})`);
      }
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setError('Google sign-in window was closed before completing.');
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function uploadQueuedKycFiles() {
    if (kycFiles.length === 0) return;
    const uploadedDocs: Array<{
      doc_type: KycDocType;
      title: string;
      filename: string;
      mime_type: string;
    }> = [];
    for (const item of kycFiles) {
      const dataUrl = await fileToBase64(item.file);
      const up = await apiFetch<{
        filename: string;
        mime_type: string;
        original_name: string;
      }>('/api/uploads/kyc-doc', {
        method: 'POST',
        body: JSON.stringify({
          filename: item.file.name,
          mime_type: item.file.type,
          content_base64: dataUrl,
        }),
      });
      const label =
        KYC_DOC_OPTIONS.find((o) => o.value === item.doc_type)?.label || item.doc_type;
      uploadedDocs.push({
        doc_type: item.doc_type,
        title: `${label} — ${up.original_name}`,
        filename: up.filename,
        mime_type: up.mime_type,
      });
    }
    await apiFetch('/api/partners/kyc-documents', {
      method: 'POST',
      body: JSON.stringify({ documents: uploadedDocs }),
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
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
        if (otpStep === 'form') {
          const payload =
            registerRole === 'BUILDER'
              ? {
                  account_role: 'BUILDER',
                  full_name: fullName.trim(),
                  email: email.trim(),
                  mobile: mobile.trim(),
                  password,
                  brand_name: builderBrandName.trim(),
                  legal_name: builderLegalName.trim(),
                  registration_ref: builderRegRef.trim().toUpperCase(),
                  city: builderCity.trim(),
                }
              : {
                  account_role: 'PARTNER',
                  full_name: fullName.trim(),
                  email: email.trim(),
                  mobile: mobile.trim(),
                  password,
                  partner_type: partnerType,
                  pan_ref: panRef.trim() || undefined,
                  gst_ref: gstRef.trim() || undefined,
                  rera_ref: reraRef.trim() || undefined,
                  referral_code: referralCode.trim() || undefined,
                };

          const res = await apiFetch<OtpResponse>('/api/auth/register/request-otp', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setOtpEmail(res.email);
          setOtpExpiresAt(res.expires_at);
          setOtpDelivered(res.email_delivered);
          setPreviewOtp(res.preview_otp || null);
          setOtpCode('');
          setOtpStep('verify');
          setResendCooldown(30);
          setNotice(
            res.email_delivered
              ? `A 6-digit OTP has been emailed to ${res.email}. Verify it below to activate your account.`
              : `Email delivery (SMTP) is not configured yet in this preview. Verify using the OTP code below to finish creating your account.`
          );
        } else {
          const res = await apiFetch<{
            token: string;
            user: AuthUser;
            account_role: 'PARTNER' | 'BUILDER';
          }>('/api/auth/register/verify-otp', {
            method: 'POST',
            body: JSON.stringify({
              email: otpEmail || email.trim(),
              otp: otpCode.trim(),
            }),
          });
          setAuthToken(res.token);
          if (res.account_role === 'PARTNER' && kycFiles.length > 0) {
            await uploadQueuedKycFiles();
          }
          onAuthenticated(res.user);
        }
      } else if (mode === 'forgot') {
        if (forgotStep === 'request') {
          const res = await apiFetch<{ sent: boolean; message: string }>('/api/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email: email.trim() }),
          });
          setForgotStep('confirm');
          setResetCode('');
          setResetToken('');
          setNewPassword('');
          setConfirmPassword('');
          setNotice(
            res.message ||
              'If an active account exists for this email address, a password reset code and link have been sent.'
          );
        } else {
          if (newPassword.length < 8) {
            throw new Error('New password must be at least 8 characters long.');
          }
          if (newPassword !== confirmPassword) {
            throw new Error('New password and confirm password do not match.');
          }
          const payload: Record<string, string> = {
            email: email.trim(),
            new_password: newPassword,
          };
          if (resetToken) {
            payload.token = resetToken;
          } else {
            payload.code = resetCode.trim();
          }
          const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setResetToken('');
          setResetCode('');
          setNewPassword('');
          setConfirmPassword('');
          setPassword('');
          setForgotStep('request');
          setMode('login');
          onClearResetToken?.();
          setNotice(res.message || 'Password updated successfully. You can now sign in.');
        }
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

  async function handleResendOtp() {
    if (!otpEmail || resendCooldown > 0 || busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await apiFetch<OtpResponse>('/api/auth/register/resend-otp', {
        method: 'POST',
        body: JSON.stringify({ email: otpEmail }),
      });
      setOtpExpiresAt(res.expires_at);
      setOtpDelivered(res.email_delivered);
      setPreviewOtp(res.preview_otp || null);
      setResendCooldown(30);
      setNotice(
        res.email_delivered
          ? `A fresh 6-digit OTP has been sent to ${res.email}.`
          : `A fresh OTP has been generated for ${res.email}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend OTP.');
    } finally {
      setBusy(false);
    }
  }

  const card = (
    <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="relative h-28 w-full overflow-hidden bg-amber-950">
        <img
          src="/assets/aistudio/WhatsApp_Image_2026-12-27_at_13.15.20_e8e13f6b.jpeg"
          alt="DealKarta Real Estate Portal"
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
      <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-6">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">
              {mode === 'claim'
                ? 'Claim Master Account'
                : mode === 'forgot'
                ? forgotStep === 'confirm'
                  ? 'Set a New Password'
                  : 'Reset Your Password'
                : mode === 'register'
                ? otpStep === 'verify'
                  ? 'Verify Your Email OTP'
                  : registerRole === 'BUILDER'
                  ? 'Register Builder Account'
                  : 'Register Partner Account'
                : 'Sign in to DealKarta'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {mode === 'claim'
                ? 'Create the Master account with full rights to configure the platform, toggle Live Platform Ledger visibility, and assign Admin permissions.'
                : mode === 'forgot'
                ? forgotStep === 'confirm'
                  ? resetToken
                    ? 'Enter your new password below to complete your reset.'
                    : 'Enter the 6-digit code sent to your email along with your new password.'
                  : 'Enter your registered email address and we will send you a password reset link and 6-digit code.'
                : mode === 'register'
                ? otpStep === 'verify'
                  ? 'Enter the 6-digit OTP sent to your email. Your account is created and activated only after confirmation.'
                  : registerRole === 'BUILDER'
                  ? 'Onboard your developer company with email OTP confirmation before accessing the Builder Portal.'
                  : 'Onboard as a real estate freelancer or channel partner with email OTP confirmation and KYC tracking.'
                : 'Access your role-scoped DealKarta workspace using a server-verified session token.'}
            </p>
          </div>
        </div>

        {mode === 'forgot' ? (
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setForgotStep('request');
              setResetToken('');
              setResetCode('');
              setNewPassword('');
              setConfirmPassword('');
              setError('');
              setNotice('');
              onClearResetToken?.();
            }}
            className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Sign In</span>
          </button>
        ) : (
          <div className="mb-5 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {authStatus?.bootstrap_available && (
              <button
                type="button"
                onClick={() => {
                  setMode('claim');
                  setError('');
                  resetOtpState();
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
                resetOtpState();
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
                resetOtpState();
              }}
              className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'forgot' ? (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Registered Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={forgotStep === 'confirm' && Boolean(resetToken)}
                  placeholder="name@company.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              {forgotStep === 'confirm' && (
                <>
                  {resetToken ? (
                    <div className="flex items-center gap-2 rounded-lg border border-[#C7E6DF] bg-[#F2FAF8] px-3 py-2 text-xs font-medium text-[#0F766E]">
                      <MailCheck className="h-4 w-4 shrink-0" />
                      <span>Reset link attached — enter your new password below.</span>
                    </div>
                  ) : (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-slate-700">
                          6-Digit Reset Code (from email)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotStep('request');
                            setResetCode('');
                            setError('');
                            setNotice('');
                          }}
                          className="text-[11px] font-semibold text-[#0F766E] hover:underline"
                        >
                          Resend email
                        </button>
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-center font-mono text-xl font-bold tracking-[0.35em] text-slate-900 outline-none transition-colors focus:border-[#0F766E]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      New Password (min 8 characters)
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Enter new password"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 transition-colors hover:text-slate-900"
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={
                          showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                        }
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 transition-colors hover:text-slate-900"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          ) : mode === 'register' && otpStep === 'verify' ? (
            <>
              <div className="rounded-xl border border-[#C7E6DF] bg-[#F2FAF8] p-4">
                <div className="flex items-start gap-3">
                  <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0F766E]" />
                  <div className="min-w-0 text-xs text-slate-700">
                    <p className="font-semibold text-[#0F172A]">
                      Confirming {registerRole === 'BUILDER' ? 'Builder' : 'Partner'} email
                    </p>
                    <p className="mt-0.5 break-all font-mono text-[11px] font-semibold text-[#0F766E]">
                      {otpEmail}
                    </p>
                    {otpExpiresAt && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        OTP expires at{' '}
                        {new Date(otpExpiresAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        . Account will not be created until verified.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {!otpDelivered && previewOtp && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                  <p className="font-semibold">Development preview OTP (SMTP not configured):</p>
                  <p className="mt-1 font-mono text-base font-bold tracking-[0.25em] text-amber-950">
                    {previewOtp}
                  </p>
                  <p className="mt-1 text-[11px] text-amber-800">
                    Configure SMTP credentials in Settings → Secrets to deliver OTPs to real inboxes.
                  </p>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Enter 6-Digit Email OTP
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-center font-mono text-xl font-bold tracking-[0.35em] text-slate-900 outline-none transition-colors focus:border-[#0F766E]"
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    resetOtpState();
                  }}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Edit details / email</span>
                </button>
                <button
                  type="button"
                  disabled={resendCooldown > 0 || busy}
                  onClick={handleResendOtp}
                  className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              {mode === 'register' && (
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setRegisterRole('PARTNER');
                      setError('');
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                      registerRole === 'PARTNER'
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Partner</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegisterRole('BUILDER');
                      setError('');
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                      registerRole === 'BUILDER'
                        ? 'bg-white text-[#0F172A] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    <span>Builder</span>
                  </button>
                </div>
              )}

              {(mode === 'claim' || mode === 'register') && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {mode === 'register' && registerRole === 'BUILDER'
                      ? 'Authorised Contact Name'
                      : 'Full Name'}
                  </label>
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
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {mode === 'register' ? 'Email ID (OTP will be sent here)' : 'Work Email'}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                />
              </div>

              {mode === 'register' && registerRole === 'BUILDER' && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        Mobile Number
                      </label>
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
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        City
                      </label>
                      <input
                        type="text"
                        required
                        value={builderCity}
                        onChange={(e) => setBuilderCity(e.target.value)}
                        placeholder="e.g. Gurugram"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        Brand Name
                      </label>
                      <input
                        type="text"
                        required
                        value={builderBrandName}
                        onChange={(e) => setBuilderBrandName(e.target.value)}
                        placeholder="e.g. Aurum Estates"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        Legal Company Name
                      </label>
                      <input
                        type="text"
                        required
                        value={builderLegalName}
                        onChange={(e) => setBuilderLegalName(e.target.value)}
                        placeholder="e.g. Aurum Infra Pvt Ltd"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      RERA / Company Registration Ref
                    </label>
                    <input
                      type="text"
                      required
                      value={builderRegRef}
                      onChange={(e) => setBuilderRegRef(e.target.value.toUpperCase())}
                      placeholder="e.g. HARERA/DEV/2026/001"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none transition-colors focus:border-slate-900"
                    />
                  </div>
                </>
              )}

              {mode === 'register' && registerRole === 'PARTNER' && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        Mobile Number
                      </label>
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
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        Partner Type
                      </label>
                      <select
                        value={partnerType}
                        onChange={(e) =>
                          setPartnerType(e.target.value as 'FREELANCER' | 'CONSULTANT' | 'DEALER')
                        }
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
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        RERA Ref (optional)
                      </label>
                      <input
                        type="text"
                        value={reraRef}
                        onChange={(e) => setReraRef(e.target.value)}
                        placeholder="RC/HARERA/GGM/..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        Referral Code (optional)
                      </label>
                      <input
                        type="text"
                        value={referralCode}
                        onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                        placeholder="DK-XXXXXX"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        PAN Number (optional)
                      </label>
                      <input
                        type="text"
                        value={panRef}
                        onChange={(e) => setPanRef(e.target.value.toUpperCase())}
                        placeholder="ABCDE1234F"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700">
                        GST Number (optional)
                      </label>
                      <input
                        type="text"
                        value={gstRef}
                        onChange={(e) => setGstRef(e.target.value.toUpperCase())}
                        placeholder="06ABCDE1234F1Z5"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 outline-none transition-colors focus:border-slate-900"
                      />
                    </div>
                  </div>
                  <div className="space-y-2 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3">
                    <p className="text-[11px] font-semibold text-slate-800">
                      Upload KYC Documents (optional at signup)
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={pendingDocType}
                        onChange={(e) => setPendingDocType(e.target.value as KycDocType)}
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      >
                        {KYC_DOC_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50">
                        <Upload className="h-3.5 w-3.5" />
                        <span>Add File</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          className="hidden"
                          onChange={(e: ChangeEvent<HTMLInputElement>) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            if (
                              !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(
                                file.type
                              )
                            ) {
                              setError('KYC document must be a JPG, PNG, WebP image or PDF.');
                              return;
                            }
                            const maxBytes =
                              file.type === 'application/pdf' ? 10 * 1024 * 1024 : 8 * 1024 * 1024;
                            if (file.size > maxBytes) {
                              setError(`"${file.name}" exceeds the file size limit.`);
                              return;
                            }
                            setError('');
                            setKycFiles((prev) => [
                              ...prev.slice(0, 5),
                              { doc_type: pendingDocType, file },
                            ]);
                          }}
                        />
                      </label>
                    </div>
                    {kycFiles.length > 0 && (
                      <ul className="space-y-1 pt-1">
                        {kycFiles.map((item, idx) => (
                          <li
                            key={`${item.file.name}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px]"
                          >
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-slate-800">
                              <FileText className="h-3 w-3 shrink-0 text-[#0F766E]" />
                              <span className="truncate">
                                {KYC_DOC_OPTIONS.find((o) => o.value === item.doc_type)?.label}:{' '}
                                {item.file.name}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setKycFiles((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="shrink-0 text-slate-400 hover:text-red-600"
                              aria-label="Remove KYC file"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Password {mode !== 'login' ? '(min 8 characters)' : ''}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setForgotStep('request');
                        setResetToken('');
                        setResetCode('');
                        setNewPassword('');
                        setConfirmPassword('');
                        setError('');
                        setNotice('');
                      }}
                      className="text-xs font-semibold text-[#EE2A24] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'login' ? 1 : 8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-10 text-sm text-slate-900 outline-none transition-colors focus:border-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 transition-colors hover:text-slate-900"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </>
          )}

          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {notice}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={
              busy ||
              (mode === 'register' && otpStep === 'verify' && otpCode.length !== 6) ||
              (mode === 'forgot' && forgotStep === 'confirm' && !resetToken && resetCode.length !== 6)
            }
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EE2A24] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C81E19] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {mode === 'claim' ? (
              <ShieldCheck className="h-4 w-4" />
            ) : mode === 'forgot' ? (
              <MailCheck className="h-4 w-4" />
            ) : mode === 'register' ? (
              otpStep === 'verify' ? (
                <MailCheck className="h-4 w-4" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )
            ) : (
              <Lock className="h-4 w-4" />
            )}
            <span>
              {busy
                ? mode === 'register' && otpStep === 'form'
                  ? 'Sending OTP...'
                  : mode === 'forgot' && forgotStep === 'request'
                  ? 'Sending Reset Email...'
                  : mode === 'forgot' && forgotStep === 'confirm'
                  ? 'Updating Password...'
                  : 'Verifying...'
                : mode === 'claim'
                ? 'Claim & Enter Workspace'
                : mode === 'forgot'
                ? forgotStep === 'confirm'
                  ? 'Update Password'
                  : 'Send Reset Email'
                : mode === 'register'
                ? otpStep === 'verify'
                  ? 'Verify OTP & Activate Account'
                  : `Send Email OTP (${registerRole === 'BUILDER' ? 'Builder' : 'Partner'})`
                : 'Sign In'}
            </span>
          </button>

          {mode === 'login' && (
            <>
              <div className="relative my-1 flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 shrink text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Or
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>
            </>
          )}
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>Session tokens remain in memory only.</span>
          <a
            href="mailto:info@dealkarta.com"
            className="font-semibold text-[#0F172A] hover:text-[#EE2A24]"
          >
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
