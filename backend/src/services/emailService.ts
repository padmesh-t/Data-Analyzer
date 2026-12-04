import nodemailer from "nodemailer";
import { settings } from "../config.js";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createTransport() {
  return nodemailer.createTransport({
    host: settings.SMTP_HOST,
    port: settings.SMTP_PORT,
    secure: false,
    requireTLS: settings.SMTP_PORT === 587,
    auth:
      settings.SMTP_USER && settings.SMTP_PASSWORD
        ? { user: settings.SMTP_USER, pass: settings.SMTP_PASSWORD }
        : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
  });
}

export async function sendResetEmail(toEmail: string, token: string): Promise<void> {
  if (!settings.SMTP_HOST) {
    console.warn(
      `SMTP not configured — password reset email for ${toEmail} was not sent. The reset token is stored in the database.`
    );
    return;
  }

  const frontendUrl = (settings.FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "");
  const resetLink = `${frontendUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const subject = "Password Reset — Agentic Analytics";

  const bodyHtml = `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; padding: 24px; color: #333; line-height: 1.6;">
  <h2 style="color: #4f46e5; margin-bottom: 16px;">Password Reset Request</h2>
  <p>We received a request to reset your password for <strong>Agentic Analytics</strong>.</p>
  <p>Click the button below to set a new password. This link expires in 30 minutes.</p>
  <p style="text-align: center; margin: 28px 0;">
    <a href="${resetLink}"
       style="background-color: #6366f1; color: #fff; padding: 12px 32px;
              border-radius: 6px; text-decoration: none; display: inline-block; font-weight: bold;">
      Reset Password
    </a>
  </p>
  <p style="font-size: 14px; color: #555; margin-bottom: 6px;">If the button above does not open directly, copy and paste this link in your browser:</p>
  <p style="font-size: 13px; word-break: break-all; background-color: #f3f4f6; padding: 10px 14px; border-radius: 6px; margin-bottom: 16px;">
    <a href="${resetLink}" style="color: #4f46e5;">${resetLink}</a>
  </p>
  <p style="margin-top: 24px; font-size: 13px; color: #6b7280;">If you didn't request this, you can safely ignore this email.</p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
  <p style="font-size: 12px; color: #9ca3af;">Agentic Analytics &mdash; ${escapeHtml(frontendUrl)}</p>
</body>
</html>`;

  try {
    const transporter = createTransport();
    await transporter.sendMail({
      from: `${settings.SMTP_FROM_NAME} <${settings.SMTP_FROM_EMAIL}>`,
      to: toEmail,
      subject,
      html: bodyHtml,
    });
  } catch (err) {
    console.error(`Failed to send reset email to ${toEmail}:`, err);
  }
}

export interface SecurityAlertEmailParams {
  toEmail: string;
  userName: string;
  userEmail: string;
  userId: number | string;
  companyId: number | string | null;
  naturalLanguage?: string | null;
  attemptedSql?: string | null;
  violationType: string;
  reason: string;
  source?: string;
  timestamp?: string | null;
}

export async function sendSecurityAlertEmail(params: SecurityAlertEmailParams): Promise<boolean> {
  if (!settings.SMTP_HOST) {
    console.warn(`SMTP not configured — security alert email to ${params.toEmail} skipped.`);
    return false;
  }

  const frontendUrl = (settings.FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "");
  const ts = params.timestamp || new Date().toISOString();
  const safeNl = escapeHtml(params.naturalLanguage || "N/A");
  const safeSql = escapeHtml(params.attemptedSql || "N/A");
  const safeReason = escapeHtml(params.reason);
  const subject = `[CRITICAL SECURITY ALERT] Destructive Query / Injection Blocked - ${params.violationType}`;

  const bodyHtml = `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; padding: 24px; color: #1f2937; line-height: 1.6;">
  <div style="border: 2px solid #dc2626; border-radius: 8px; padding: 20px; background: #fef2f2;">
    <h2 style="color: #b91c1c; margin-top: 0;">Security Guard Alert: ${escapeHtml(params.violationType)}</h2>
    <p><strong>Reason:</strong> ${safeReason}</p>
    <p><strong>Source:</strong> ${escapeHtml(params.source || "MCP / Query System")}</p>
    <p><strong>User:</strong> ${escapeHtml(params.userName)} (${escapeHtml(params.userEmail)}, ID: ${escapeHtml(String(params.userId))})</p>
    <p><strong>Company ID:</strong> ${escapeHtml(String(params.companyId ?? "N/A"))}</p>
    <p><strong>Timestamp:</strong> ${escapeHtml(ts)}</p>
    <p><strong>Natural Language Prompt:</strong></p>
    <pre style="background: #fff; padding: 10px; border-radius: 4px; overflow-x: auto;">${safeNl}</pre>
    <p><strong>Attempted SQL:</strong></p>
    <pre style="background: #fff; padding: 10px; border-radius: 4px; overflow-x: auto;">${safeSql}</pre>
    <p><a href="${frontendUrl}/dashboard/settings/audit-logs" style="color: #b91c1c; font-weight: bold;">View Audit Logs</a></p>
  </div>
</body>
</html>`;

  try {
    const transporter = createTransport();
    await transporter.sendMail({
      from: `${settings.SMTP_FROM_NAME} <${settings.SMTP_FROM_EMAIL}>`,
      to: params.toEmail,
      subject,
      html: bodyHtml,
    });
    return true;
  } catch (err) {
    console.error(`Failed to send security alert email to ${params.toEmail}:`, err);
    return false;
  }
}
