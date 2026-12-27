import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

export type RoleCode =
  | 'MASTER'
  | 'ADMIN'
  | 'OPS'
  | 'FINANCE'
  | 'PARTNER'
  | 'AGENCY_OWNER'
  | 'BUILDER'
  | 'VIEWER';

export const ALL_PERMISSIONS = [
  'manage_projects',
  'manage_mandates',
  'manage_leads',
  'manage_bookings',
  'manage_finance',
  'manage_verifications',
  'manage_tickets',
  'manage_policies',
  'view_audit',
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number];

export interface SessionPayload {
  user_id: string;
  email: string;
  roles: RoleCode[];
  exp: number;
}

export interface AuthedRequest extends Request {
  auth?: SessionPayload;
}

const SCRYPT_KEYLEN = 64;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const parts = stored.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function safeCompareString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signSessionToken(user_id: string, email: string, roles: RoleCode[]): string {
  const payload: SessionPayload = {
    user_id,
    email,
    roles,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', env.sessionSecret)
    .update(encoded)
    .digest();
  return `${encoded}.${base64UrlEncode(sig)}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', env.sessionSecret).update(encoded).digest()
  );
  if (!safeCompareString(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(encoded)) as SessionPayload;
    if (!payload.user_id || !payload.email || !Array.isArray(payload.roles)) return null;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function containsNoSqlOperators(value: unknown, depth = 0): boolean {
  if (depth > 8) return true;
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsNoSqlOperators(item, depth + 1));
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor') {
      return true;
    }
    if (containsNoSqlOperators(nested, depth + 1)) return true;
  }
  return false;
}

export function sanitizeBodyMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.body && containsNoSqlOperators(req.body)) {
    res.status(400).json({ error: 'Invalid input payload keys detected.' });
    return;
  }
  if (req.query && containsNoSqlOperators(req.query)) {
    res.status(400).json({ error: 'Invalid query parameter syntax.' });
    return;
  }
  next();
}

export function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export function attachOptionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (token) {
    const payload = verifySessionToken(token);
    if (payload) {
      req.auth = payload;
    }
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.auth = payload;
  next();
}

export function requireRoles(...allowed: RoleCode[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const ok = req.auth.roles.some((r) => allowed.includes(r) || r === 'MASTER');
    if (!ok) {
      res.status(403).json({
        error: `Insufficient permissions. Required role: ${allowed.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}

export function requireMaster(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!req.auth.roles.includes('MASTER')) {
    res.status(403).json({
      error: 'Master account privileges are required for this action.',
    });
    return;
  }
  next();
}

export function normalizeMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return `+${digits}`;
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function generateRef(prefix: string): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const yr = new Date().getUTCFullYear().toString().slice(-2);
  return `${prefix}-${yr}-${rand}`;
}
