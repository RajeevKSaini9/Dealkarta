import { useState } from 'react';
import { Check, Copy, Download, Monitor, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'compact';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  // Only hide when the user is already running the installed standalone app
  if (isInstalled) {
    return null;
  }

  const isInIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable in restricted context
    }
  };

  const label = isIOS ? 'Install on iOS' : 'Install App';

  const buttonClass =
    variant === 'sidebar'
      ? 'inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#C7E6DF] bg-[#F2FAF8] px-3.5 py-2 text-xs font-bold text-[#0F766E] transition-colors hover:bg-[#E1F4F0]'
      : variant === 'compact'
      ? 'inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#C7E6DF] bg-[#F2FAF8] px-2.5 py-1.5 text-[11px] font-bold text-[#0F766E] transition-colors hover:bg-[#E1F4F0]'
      : 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#C7E6DF] bg-[#F2FAF8] px-3.5 py-2 text-xs font-bold text-[#0F766E] transition-colors hover:bg-[#E1F4F0]';

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClass} title={label}>
        {isIOS ? (
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Download className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{variant === 'compact' ? 'Install' : label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Install DealKarta App"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/apple-touch-icon.png"
                  alt="DealKarta icon"
                  className="h-11 w-11 rounded-xl border border-slate-200 bg-white object-contain p-1"
                />
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F172A]">
                    Install DealKarta™ App
                  </h3>
                  <p className="text-xs text-slate-500">
                    Works on Android, iPhone/iPad &amp; Desktop
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close install instructions"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isInIframe && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="font-semibold">Viewing inside a preview window</p>
                <p className="mt-1 leading-relaxed text-amber-800">
                  Browsers block one-tap install prompts inside embedded preview frames. Copy the link below and open it directly in your browser (or open your published app URL) to install.
                </p>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-[#047857]" />
                      <span>Copied URL</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy App Link</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="mt-5 space-y-4 text-xs text-slate-700">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="flex items-center gap-1.5 font-bold text-[#0F172A]">
                  <Smartphone className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>iPhone / iPad (Safari)</span>
                </p>
                <ol className="mt-2 space-y-1.5 pl-4 text-slate-600 list-decimal">
                  <li>
                    Open DealKarta™ in <strong>Safari</strong> and tap{' '}
                    <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 font-semibold text-slate-900 border border-slate-200">
                      <Share className="h-3 w-3" /> Share
                    </span>
                  </li>
                  <li>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </li>
                  <li>
                    Tap <strong>Add</strong> in the top-right corner.
                  </li>
                </ol>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="flex items-center gap-1.5 font-bold text-[#0F172A]">
                  <Monitor className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>Android / Chrome / Edge Desktop</span>
                </p>
                <ol className="mt-2 space-y-1.5 pl-4 text-slate-600 list-decimal">
                  <li>
                    Tap the browser menu (<strong>⋮</strong>) or address-bar{' '}
                    <strong>Install icon</strong>.
                  </li>
                  <li>
                    Select <strong>Install app</strong> / <strong>Add to Home screen</strong>.
                  </li>
                </ol>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#0F172A] py-2.5 text-xs font-bold text-white transition-colors hover:bg-slate-800"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[60] flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>You are offline — showing cached app shell</span>
    </div>
  );
}
