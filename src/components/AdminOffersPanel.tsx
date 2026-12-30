import { useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, Edit3, Gift, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { apiFetch, formatDate } from '../lib/api';
import type {
  PartnerOffer,
  PartnerOfferAudience,
  PartnerOfferCtaTarget,
  PartnerOfferDisplayMode,
  PartnerOfferTheme,
} from '../types';
import { OFFER_THEME_STYLES } from './PartnerOfferUI';

interface AdminOffersPanelProps {
  onChanged: () => void;
}

interface OfferFormState {
  badge_label: string;
  title: string;
  message: string;
  highlight_value: string;
  theme: PartnerOfferTheme;
  display_mode: PartnerOfferDisplayMode;
  audience: PartnerOfferAudience;
  cta_label: string;
  cta_target: PartnerOfferCtaTarget;
  valid_until: string;
  is_active: boolean;
}

const EMPTY_FORM: OfferFormState = {
  badge_label: 'Special Scheme',
  title: '',
  message: '',
  highlight_value: '',
  theme: 'GOLD',
  display_mode: 'BOTH',
  audience: 'PARTNER_PORTAL',
  cta_label: 'View Live Projects',
  cta_target: 'PROJECTS',
  valid_until: '',
  is_active: true,
};

const THEME_LABELS: Record<PartnerOfferTheme, string> = {
  GOLD: 'Gold Bonus',
  RED: 'Flash Red',
  TEAL: 'Emerald Teal',
  NAVY: 'Premium Navy',
};

const MODE_LABELS: Record<PartnerOfferDisplayMode, string> = {
  BOTH: 'Banner + Pop-up',
  BANNER: 'Banner Only',
  POPUP: 'One-Time Pop-up Only',
};

const AUDIENCE_LABELS: Record<PartnerOfferAudience, string> = {
  PARTNER_PORTAL: 'Partner Portal Only',
  HOME_PAGE: 'Site Home Page Only',
  BOTH: 'Both Home Page & Partner Portal',
};

const CTA_LABELS: Record<PartnerOfferCtaTarget, string> = {
  NONE: 'No button',
  PROJECTS: 'Projects page',
  COMMISSION: 'Commission Rates',
  MYSALE: 'My Sale / Bookings',
  LEADERBOARD: 'Leaderboard',
  ACCOUNT: 'My Account / KYC',
};

function isExpired(validUntil: string | null): boolean {
  if (!validUntil) return false;
  const endMs = new Date(`${validUntil}T23:59:59.999Z`).getTime();
  return Number.isFinite(endMs) && endMs < Date.now();
}

export function AdminOffersPanel({ onChanged }: AdminOffersPanelProps) {
  const [offers, setOffers] = useState<PartnerOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState<OfferFormState>(EMPTY_FORM);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadOffers() {
    setLoading(true);
    try {
      const res = await apiFetch<{ offers: PartnerOffer[] }>('/api/admin/partner-offers');
      setOffers(res.offers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load partner offers.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOffers();
  }, []);

  function resetForm() {
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  function startEdit(offer: PartnerOffer) {
    setEditingId(offer.offer_id);
    setError('');
    setNotice('');
    setForm({
      badge_label: offer.badge_label || 'Special Scheme',
      title: offer.title || '',
      message: offer.message || '',
      highlight_value: offer.highlight_value || '',
      theme: offer.theme || 'GOLD',
      display_mode: offer.display_mode || 'BOTH',
      audience: offer.audience || 'PARTNER_PORTAL',
      cta_label: offer.cta_label || '',
      cta_target: offer.cta_target || 'NONE',
      valid_until: offer.valid_until || '',
      is_active: Boolean(offer.is_active),
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      if (editingId) {
        const res = await apiFetch<{ offers: PartnerOffer[] }>(`/api/admin/partner-offers/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        setOffers(res.offers || []);
        setNotice('Partner scheme updated and synced to active partner portals.');
      } else {
        const res = await apiFetch<{ offers: PartnerOffer[] }>('/api/admin/partner-offers', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setOffers(res.offers || []);
        setNotice('New partner scheme published! Partners will see it automatically.');
      }
      resetForm();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save partner offer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(offer: PartnerOffer) {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ offers: PartnerOffer[] }>(`/api/admin/partner-offers/${offer.offer_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !offer.is_active }),
      });
      setOffers(res.offers || []);
      setNotice(offer.is_active ? 'Offer paused and hidden from partners.' : 'Offer activated for partners.');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle offer status.');
    }
  }

  async function handleDelete(offerId: string) {
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ offers: PartnerOffer[] }>(`/api/admin/partner-offers/${offerId}`, {
        method: 'DELETE',
      });
      setOffers(res.offers || []);
      setConfirmDeleteId(null);
      if (editingId === offerId) resetForm();
      setNotice('Partner offer deleted.');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete offer.');
    }
  }

  const previewStyle = OFFER_THEME_STYLES[form.theme] || OFFER_THEME_STYLES.GOLD;
  const previewDark = form.theme === 'NAVY';

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Gift className="mt-0.5 h-5 w-5 shrink-0 text-[#EE2A24]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Partner Schemes &amp; Custom Offers
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Publish customized announcements, bonus schemes, festive rewards, or flash offers directly to logged-in partner portals as a banner, one-time pop-up, or both.
              </p>
            </div>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {notice && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form onSubmit={handleSubmit} className="space-y-3.5 lg:col-span-7">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Badge Label</span>
                <input
                  required
                  maxLength={40}
                  value={form.badge_label}
                  onChange={(e) => setForm((f) => ({ ...f, badge_label: e.target.value }))}
                  placeholder="e.g. Festive Bonus"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Reward Highlight (optional)</span>
                <input
                  maxLength={40}
                  value={form.highlight_value}
                  onChange={(e) => setForm((f) => ({ ...f, highlight_value: e.target.value }))}
                  placeholder="e.g. +₹50,000 or Extra 0.5%"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">Headline / Offer Title</span>
              <input
                required
                minLength={3}
                maxLength={120}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Close 2 bookings this month and unlock a ₹50,000 bonus"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">Short Message / Terms</span>
              <textarea
                required
                minLength={4}
                maxLength={360}
                rows={3}
                value={form.message}
                onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                placeholder="Explain eligibility, applicable projects, or payout timing in 1-2 short sentences."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Where to Show (Placement)</span>
                <select
                  value={form.audience}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, audience: e.target.value as PartnerOfferAudience }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium focus:border-[#EE2A24] focus:outline-none"
                >
                  {(Object.keys(AUDIENCE_LABELS) as PartnerOfferAudience[]).map((k) => (
                    <option key={k} value={k}>
                      {AUDIENCE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Display Mode</span>
                <select
                  value={form.display_mode}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, display_mode: e.target.value as PartnerOfferDisplayMode }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none"
                >
                  {(Object.keys(MODE_LABELS) as PartnerOfferDisplayMode[]).map((k) => (
                    <option key={k} value={k}>
                      {MODE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Color Theme</span>
                <select
                  value={form.theme}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, theme: e.target.value as PartnerOfferTheme }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none"
                >
                  {(Object.keys(THEME_LABELS) as PartnerOfferTheme[]).map((k) => (
                    <option key={k} value={k}>
                      {THEME_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Valid Until (optional)</span>
                <input
                  type="date"
                  value={form.valid_until}
                  onChange={(e) => setForm((f) => ({ ...f, valid_until: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Button Action</span>
                <select
                  value={form.cta_target}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, cta_target: e.target.value as PartnerOfferCtaTarget }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none"
                >
                  {(Object.keys(CTA_LABELS) as PartnerOfferCtaTarget[]).map((k) => (
                    <option key={k} value={k}>
                      {CTA_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700">Button Label</span>
                <input
                  maxLength={40}
                  disabled={form.cta_target === 'NONE'}
                  value={form.cta_label}
                  onChange={(e) => setForm((f) => ({ ...f, cta_label: e.target.value }))}
                  placeholder="e.g. Explore Projects"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE2A24] focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-[#EE2A24] focus:ring-[#EE2A24]"
                />
                <span>{form.is_active ? 'Active immediately on selected screen(s)' : 'Save as paused draft'}</span>
              </label>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#EE2A24] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C81E19] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving...' : editingId ? 'Save Changes' : 'Publish Offer'}</span>
              </button>
            </div>
          </form>

          {/* Live Preview */}
          <div className="space-y-2.5 lg:col-span-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Live Partner Preview
            </p>
            <div className={`rounded-2xl border p-4 shadow-xs ${previewStyle.bannerBg} ${previewStyle.bannerBorder}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${previewStyle.badgeBg} ${previewStyle.badgeText}`}
                >
                  {form.badge_label || 'Special Scheme'}
                </span>
                {form.highlight_value && (
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-extrabold ${previewStyle.highlightBg} ${previewStyle.highlightText}`}
                  >
                    {form.highlight_value}
                  </span>
                )}
              </div>
              <p className={`mt-2 text-sm font-bold leading-snug ${previewDark ? 'text-white' : 'text-[#0F172A]'}`}>
                {form.title || 'Your offer headline will appear here'}
              </p>
              <p className={`mt-1 text-xs leading-relaxed ${previewDark ? 'text-slate-300' : 'text-slate-700'}`}>
                {form.message || 'Write a short, compelling message explaining the scheme or bonus.'}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {form.valid_until ? (
                  <span className={`inline-flex items-center gap-1 text-[10px] font-semibold ${previewDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    <CalendarClock className="h-3 w-3" />
                    <span>Valid till {formatDate(form.valid_until)}</span>
                  </span>
                ) : (
                  <span className={`text-[10px] ${previewDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    No expiry date
                  </span>
                )}
                {form.cta_target !== 'NONE' && form.cta_label && (
                  <span className={`inline-flex items-center rounded-lg px-2.5 py-1 text-[11px] font-bold ${previewStyle.ctaBg} ${previewStyle.ctaText}`}>
                    {form.cta_label}
                  </span>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Showing on: <span className="font-semibold text-slate-700">{AUDIENCE_LABELS[form.audience]}</span> ·{' '}
              Mode: <span className="font-semibold text-slate-700">{MODE_LABELS[form.display_mode]}</span>.
              One-time pop-ups remember each dismissal so they never spam visitors or partners.
            </p>
          </div>
        </div>
      </div>

      {/* Existing Offers List */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Published &amp; Saved Schemes ({offers.length})
          </h3>
        </div>
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading offers...</div>
        ) : offers.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No custom offers yet. Create your first bonus scheme or announcement above.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {offers.map((offer) => {
              const expired = isExpired(offer.valid_until);
              const statusLabel = expired ? 'Expired' : offer.is_active ? 'Live' : 'Paused';
              const statusClass = expired
                ? 'bg-slate-100 text-slate-600'
                : offer.is_active
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800';
              return (
                <div key={offer.offer_id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusClass}`}>
                        {statusLabel}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {offer.badge_label} · {AUDIENCE_LABELS[offer.audience || 'PARTNER_PORTAL']} · {MODE_LABELS[offer.display_mode]} · {THEME_LABELS[offer.theme]}
                      </span>
                      {offer.highlight_value && (
                        <span className="font-mono text-[11px] font-bold text-[#0F766E]">
                          {offer.highlight_value}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-sm font-bold text-[#0F172A]">{offer.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{offer.message}</p>
                    {offer.valid_until && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Valid until {formatDate(offer.valid_until)}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(offer)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {offer.is_active ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      <span>{offer.is_active ? 'Pause' : 'Activate'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(offer)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    {confirmDeleteId === offer.offer_id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(offer.offer_id)}
                          className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-700"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-slate-300 px-2 py-1.5 text-[11px] font-medium text-slate-600"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(offer.offer_id)}
                        aria-label={`Delete ${offer.title}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
