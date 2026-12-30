import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');

export const env = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  appUrl: (process.env.APP_URL || '').trim().replace(/\/+$/, ''),
  mongodbUri: (process.env.MONGODB_URI || '').trim(),
  sessionSecret: (process.env.SESSION_SECRET || '').trim() || runtimeFallbackSecret,
  adminBootstrapPasscode: (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim(),
  smtpHost: (process.env.SMTP_HOST || '').trim(),
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
  smtpUser: (process.env.SMTP_USER || '').trim(),
  smtpPass: (process.env.SMTP_PASS || '').trim(),
  smtpFrom: (process.env.SMTP_FROM || 'DealKarta <info@dealkarta.com>').trim(),
  staleInventoryDays: 7,
  duplicateWindowDays: 90,
};
