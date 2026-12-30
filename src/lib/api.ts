// Strictly in-memory session token (never persisted to localStorage or sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text || 'Unexpected server response' };
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchProtectedBlob(path: string): Promise<Blob> {
  const headers: Record<string, string> = {};
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const res = await fetch(path, { headers });
  if (!res.ok) {
    throw new Error(`Unable to load document (${res.status}).`);
  }
  return res.blob();
}

export function formatINR(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '₹0.00';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatINRCompact(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '₹0';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  if (Math.abs(num) >= 10_000_000) return `₹${(num / 10_000_000).toFixed(2)} Cr`;
  if (Math.abs(num) >= 100_000) return `₹${(num / 100_000).toFixed(2)} L`;
  return formatINR(num);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatRate(
  rateType?: string | null,
  rateValue?: string | null
): string {
  if (!rateType || !rateValue) return '—';
  if (rateType === 'PERCENTAGE') return `${rateValue}%`;
  if (rateType === 'FIXED') return formatINRCompact(rateValue);
  if (rateType === 'PER_SQYD') return `${formatINR(rateValue)} / sq yd`;
  return `${formatINR(rateValue)} / unit`;
}

export function humanize(code: string | null | undefined): string {
  if (!code) return '—';
  return code
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function isMasterUser(user: { roles: string[]; is_master?: boolean } | null | undefined): boolean {
  if (!user) return false;
  return Boolean(user.is_master || user.roles.includes('MASTER'));
}

export function hasUserPerm(
  user: { roles: string[]; permissions?: string[]; is_master?: boolean } | null | undefined,
  perm: string,
  ...fallbackRoles: string[]
): boolean {
  if (!user) return false;
  if (isMasterUser(user)) return true;
  if (user.roles.includes('ADMIN') && user.permissions?.includes(perm)) return true;
  if (fallbackRoles.length > 0 && user.roles.some((r) => fallbackRoles.includes(r))) return true;
  return false;
}
