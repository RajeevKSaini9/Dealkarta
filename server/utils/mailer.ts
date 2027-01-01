import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface ConsentEmailPayload {
  to: string;
  customerName: string;
  projectName: string;
  unitRef: string;
  sizeLabel: string;
  consentUrl: string;
  expiresAtIso: string;
}

export interface ConsentEmailResult {
  delivered: boolean;
  mode: 'smtp' | 'preview';
  error?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(env.smtpHost && env.smtpUser && env.smtpPass);
}

/**
 * Sends a customer booking consent email containing ONLY project name, unit reference, and size.
 * Intentionally omits any price, rate, discount, or commission details.
 */
export async function sendBookingConsentEmail(
  payload: ConsentEmailPayload
): Promise<ConsentEmailResult> {
  const safeCustomer = escapeHtml(payload.customerName);
  const safeProject = escapeHtml(payload.projectName);
  const safeUnit = escapeHtml(payload.unitRef);
  const safeSize = escapeHtml(payload.sizeLabel);
  const safeUrl = escapeHtml(payload.consentUrl);
  const expiryReadable = new Date(payload.expiresAtIso).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const subject = `Action Required: Confirm your booking consent — ${payload.projectName}`;
  const text = [
    `Hello ${payload.customerName},`,
    '',
    'A booking consent form has been sent to you from DealKarta.',
    'Please review the property details below and confirm your consent to complete the booking:',
    '',
    `Project Name: ${payload.projectName}`,
    `Unit / Plot: ${payload.unitRef}`,
    `Size: ${payload.sizeLabel}`,
    '',
    `Review & Confirm Consent: ${payload.consentUrl}`,
    '',
    `This link expires on ${expiryReadable}.`,
    'If you did not request this booking, you may decline it using the same link or ignore this email.',
    '',
    'Regards,',
    'DealKarta Team (info@dealkarta.com)',
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;background:#F8FAFC;padding:24px;color:#0F172A;">
      <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
        <div style="background:#0F172A;color:#FFFFFF;padding:20px 24px;">
          <p style="margin:0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#FCA5A5;font-weight:700;">DealKarta</p>
          <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;">Booking Consent Form</h1>
        </div>
        <div style="padding:24px;">
          <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Hello <strong>${safeCustomer}</strong>,</p>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#334155;">
            Please review and confirm your consent for the property below. Your booking will be recorded only after you confirm.
          </p>
          <table style="width:100%;border-collapse:collapse;background:#F2FAF8;border:1px solid #C7E6DF;border-radius:12px;overflow:hidden;margin-bottom:20px;">
            <tr>
              <td style="padding:12px 16px;font-size:12px;color:#475569;border-bottom:1px solid #D9EFEA;">Project Name</td>
              <td style="padding:12px 16px;font-size:14px;font-weight:700;color:#0F172A;border-bottom:1px solid #D9EFEA;">${safeProject}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;font-size:12px;color:#475569;border-bottom:1px solid #D9EFEA;">Unit / Plot</td>
              <td style="padding:12px 16px;font-size:14px;font-weight:600;color:#0F172A;border-bottom:1px solid #D9EFEA;">${safeUnit}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;font-size:12px;color:#475569;">Size</td>
              <td style="padding:12px 16px;font-size:14px;font-weight:700;color:#0F766E;">${safeSize}</td>
            </tr>
          </table>
          <div style="text-align:center;margin:24px 0;">
            <a href="${safeUrl}" style="display:inline-block;background:#EE2A24;color:#FFFFFF;text-decoration:none;padding:12px 28px;border-radius:999px;font-size:14px;font-weight:700;">
              Review &amp; Confirm Consent
            </a>
          </div>
          <p style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">
            Link expires on ${escapeHtml(expiryReadable)}. If you did not request this booking, you can open the link to decline or simply ignore this email.
          </p>
        </div>
        <div style="border-top:1px solid #E2E8F0;padding:14px 24px;font-size:11px;color:#64748B;text-align:center;">
          DealKarta · Need help? Contact info@dealkarta.com
        </div>
      </div>
    </div>
  `;

  if (!isSmtpConfigured()) {
    console.info(
      `[ConsentMailer] SMTP not configured. Consent email queued in preview mode for ${payload.to} (${payload.projectName} · ${payload.unitRef} · ${payload.sizeLabel}).`
    );
    return { delivered: false, mode: 'preview' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });
    await transporter.sendMail({
      from: env.smtpFrom,
      to: payload.to,
      subject,
      text,
      html,
    });
    return { delivered: true, mode: 'smtp' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SMTP delivery failed';
    console.error('[ConsentMailer] Failed to send email:', message);
    return { delivered: false, mode: 'preview', error: message };
  }
}

export interface SignupOtpEmailPayload {
  to: string;
  fullName: string;
  accountRole: 'PARTNER' | 'BUILDER';
  otp: string;
  expiresAtIso: string;
}

/**
 * Sends a 6-digit email verification OTP before creating a Partner or Builder account.
 */
export async function sendSignupOtpEmail(
  payload: SignupOtpEmailPayload
): Promise<ConsentEmailResult> {
  const safeName = escapeHtml(payload.fullName);
  const safeOtp = escapeHtml(payload.otp);
  const roleLabel = payload.accountRole === 'BUILDER' ? 'Builder' : 'Partner';
  const expiryReadable = new Date(payload.expiresAtIso).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const subject = `${payload.otp} is your DealKarta ${roleLabel} verification code`;
  const text = [
    `Hello ${payload.fullName},`,
    '',
    `Use the 6-digit OTP below to confirm your email address and activate your DealKarta ${roleLabel} account:`,
    '',
    `Verification Code: ${payload.otp}`,
    '',
    `This code expires on ${expiryReadable}. Your account will not be created until you verify this OTP.`,
    'If you did not request this registration, you can safely ignore this email.',
    '',
    'Regards,',
    'DealKarta Team (info@dealkarta.com)',
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;background:#F8FAFC;padding:24px;color:#0F172A;">
      <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
        <div style="background:#0F172A;color:#FFFFFF;padding:20px 24px;">
          <p style="margin:0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#FCA5A5;font-weight:700;">DealKarta</p>
          <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;">Confirm Your ${roleLabel} Email</h1>
        </div>
        <div style="padding:24px;">
          <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Hello <strong>${safeName}</strong>,</p>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#334155;">
            Enter the 6-digit verification code below to confirm your email and activate your DealKarta ${roleLabel} account. Your account will not be created until this code is verified.
          </p>
          <div style="text-align:center;margin:24px 0;padding:18px;background:#F2FAF8;border:1px solid #C7E6DF;border-radius:12px;">
            <p style="margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#475569;">One-Time Password (OTP)</p>
            <p style="margin:0;font-family:monospace;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#0F766E;">${safeOtp}</p>
          </div>
          <p style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">
            Code expires on ${escapeHtml(expiryReadable)}. If you did not request this account, please ignore this email.
          </p>
        </div>
        <div style="border-top:1px solid #E2E8F0;padding:14px 24px;font-size:11px;color:#64748B;text-align:center;">
          DealKarta · Need help? Contact info@dealkarta.com
        </div>
      </div>
    </div>
  `;

  if (!isSmtpConfigured()) {
    console.info(
      `[SignupOtpMailer] SMTP not configured. Preview OTP for ${payload.to} (${roleLabel}): ${payload.otp}`
    );
    return { delivered: false, mode: 'preview' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });
    await transporter.sendMail({
      from: env.smtpFrom,
      to: payload.to,
      subject,
      text,
      html,
    });
    return { delivered: true, mode: 'smtp' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SMTP delivery failed';
    console.error('[SignupOtpMailer] Failed to send OTP email:', message);
    return { delivered: false, mode: 'preview', error: message };
  }
}

export interface PasswordResetEmailPayload {
  to: string;
  fullName: string;
  code: string;
  resetUrl: string;
  expiresAtIso: string;
}

/**
 * Sends a single-use password reset email containing both a 6-digit reset code
 * and a clickable password reset link.
 */
export async function sendPasswordResetEmail(
  payload: PasswordResetEmailPayload
): Promise<ConsentEmailResult> {
  const safeName = escapeHtml(payload.fullName);
  const safeCode = escapeHtml(payload.code);
  const safeUrl = escapeHtml(payload.resetUrl);
  const expiryReadable = new Date(payload.expiresAtIso).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const subject = 'Reset your DealKarta password';
  const text = [
    `Hello ${payload.fullName},`,
    '',
    'We received a request to reset your DealKarta account password.',
    '',
    `Reset Code: ${payload.code}`,
    '',
    'You can also open the link below directly to choose a new password:',
    payload.resetUrl,
    '',
    `This code and link expire on ${expiryReadable} and can only be used once.`,
    'If you did not request a password reset, you can safely ignore this email.',
    '',
    'Regards,',
    'DealKarta Team (info@dealkarta.com)',
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;background:#F8FAFC;padding:24px;color:#0F172A;">
      <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
        <div style="background:#0F172A;color:#FFFFFF;padding:20px 24px;">
          <p style="margin:0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#FCA5A5;font-weight:700;">DealKarta</p>
          <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;">Reset Your Password</h1>
        </div>
        <div style="padding:24px;">
          <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Hello <strong>${safeName}</strong>,</p>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#334155;">
            Click the button below or enter the 6-digit reset code on the sign-in screen to set a new password for your DealKarta account.
          </p>
          <div style="text-align:center;margin:20px 0;">
            <a href="${safeUrl}" style="display:inline-block;background:#EE2A24;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;padding:12px 24px;border-radius:10px;">
              Reset Password
            </a>
          </div>
          <div style="text-align:center;margin:20px 0;padding:16px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;">
            <p style="margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#475569;">Or use this 6-digit reset code</p>
            <p style="margin:0;font-family:monospace;font-size:28px;font-weight:800;letter-spacing:0.22em;color:#0F172A;">${safeCode}</p>
          </div>
          <p style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">
            This link and code expire on ${escapeHtml(expiryReadable)} and can only be used once. If you did not request this, you can safely ignore this email.
          </p>
        </div>
        <div style="border-top:1px solid #E2E8F0;padding:14px 24px;font-size:11px;color:#64748B;text-align:center;">
          DealKarta · Need help? Contact info@dealkarta.com
        </div>
      </div>
    </div>
  `;

  if (!isSmtpConfigured()) {
    console.info(
      `[PasswordResetMailer] SMTP not configured. Preview reset skipped for ${payload.to}.`
    );
    return { delivered: false, mode: 'preview' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });
    await transporter.sendMail({
      from: env.smtpFrom,
      to: payload.to,
      subject,
      text,
      html,
    });
    return { delivered: true, mode: 'smtp' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SMTP delivery failed';
    console.error('[PasswordResetMailer] Failed to send reset email:', message);
    return { delivered: false, mode: 'preview', error: message };
  }
}

