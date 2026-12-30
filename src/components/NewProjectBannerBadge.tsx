import { Sparkles } from 'lucide-react';
import { formatDate } from '../lib/api';

interface NewProjectBannerBadgeProps {
  isNew?: boolean;
  until?: string | null;
  variant?: 'card' | 'detail';
}

export function NewProjectBannerBadge({
  isNew,
  until,
  variant = 'card',
}: NewProjectBannerBadgeProps) {
  if (!isNew) return null;

  const untilLabel = until ? formatDate(until) : null;

  if (variant === 'detail') {
    return (
      <div
        className="pointer-events-none absolute left-3.5 top-3.5 z-10 flex flex-col items-start gap-1.5"
        role="status"
        aria-label="New approved project"
      >
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EE2A24] px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white shadow-lg ring-2 ring-white/95">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#FDE047] opacity-80" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#FDE047]" />
          </span>
          <Sparkles className="h-3 w-3 shrink-0" />
          <span>New Project</span>
        </div>
        {untilLabel && (
          <span className="rounded-full bg-[#0F172A]/80 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs shadow">
            New launch · Featured till {untilLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-[#EE2A24] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white shadow-lg ring-2 ring-white/90"
      title={untilLabel ? `New approved project — featured till ${untilLabel}` : 'New approved project'}
    >
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#FDE047] opacity-80" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#FDE047]" />
      </span>
      <Sparkles className="h-2.5 w-2.5 shrink-0" />
      <span>New Project</span>
    </div>
  );
}
