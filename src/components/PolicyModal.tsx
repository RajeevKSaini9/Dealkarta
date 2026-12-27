import { Download, X } from 'lucide-react';
import { formatDate } from '../lib/api';
import type { PolicyEntry } from '../types';

export function PolicyDocumentBody({ content }: { content: string }) {
  const lines = content
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-700">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (/^\d+\.\s+[A-Z][A-Z\s&/()-]+$/.test(line)) {
          return (
            <h3
              key={idx}
              className="font-display text-base font-extrabold tracking-tight text-[#0F172A]"
            >
              {line}
            </h3>
          );
        }

        if (/^\d+\.\d+\.?\s+/.test(line)) {
          return (
            <h4
              key={idx}
              className="pt-3 font-display text-sm font-bold text-[#0F172A]"
            >
              {line}
            </h4>
          );
        }

        if (/^[A-D]\.\s+/.test(line)) {
          return (
            <h5
              key={idx}
              className="pt-2 text-xs font-bold uppercase tracking-wide text-slate-800"
            >
              {line}
            </h5>
          );
        }

        if (line.startsWith('- ')) {
          return (
            <p key={idx} className="flex gap-2 pl-3 text-sm text-slate-700">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#EE2A24]" />
              <span>{line.slice(2)}</span>
            </p>
          );
        }

        if (/^\d+\.\s+/.test(line)) {
          const match = line.match(/^(\d+\.)\s+(.*)$/);
          return (
            <p key={idx} className="flex gap-2 pl-3 text-sm text-slate-700">
              <span className="min-w-[1.5rem] shrink-0 font-mono text-xs font-semibold text-slate-500">
                {match?.[1]}
              </span>
              <span>{match?.[2] || line}</span>
            </p>
          );
        }

        return (
          <p key={idx} className="text-sm text-slate-700">
            {line}
          </p>
        );
      })}
    </div>
  );
}

interface PolicyModalProps {
  policy: PolicyEntry;
  onClose: () => void;
}

export function PolicyModal({ policy, onClose }: PolicyModalProps) {
  function handleDownload() {
    const blob = new Blob([policy.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DealKarta-${policy.slug}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="policy-modal-title"
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="policy-modal-title"
              className="font-display text-lg font-bold text-[#0F172A]"
            >
              {policy.title}
            </h2>
            <p className="text-xs text-slate-500">
              DealKarta™ · Contact: info@dealkarta.com
              {policy.updated_at ? ` · Updated ${formatDate(policy.updated_at)}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close policy dialog"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          <PolicyDocumentBody content={policy.content} />
        </div>

        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#0F172A] px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
