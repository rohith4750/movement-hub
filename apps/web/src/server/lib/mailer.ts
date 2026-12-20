import fs from "node:fs";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import type { Attachment } from "nodemailer/lib/mailer";
import { env } from "../config/env";
import { CLINIC_INFO } from "../../lib/clinic-info";

let cachedTransporter: Transporter | null = null;
const LOGO_CID = "movementhub-logo";
const FALLBACK_LOGO_URL = "https://www.movementhub.site/brand/movement-hub-logo.jpg";

/** True when the minimum SMTP credentials are configured in environment variables. */
export function isSmtpConfigured(): boolean {
  return Boolean(env.SMTP_HOST.trim() && env.SMTP_USER.trim() && env.SMTP_PASS.trim());
}

function getTransporter(): Transporter {
  if (cachedTransporter) return cachedTransporter;
  const secure =
    env.SMTP_SECURE === "true" ||
    (env.SMTP_SECURE !== "false" && env.SMTP_PORT === 465);

  cachedTransporter = nodemailer.createTransport({
    host: env.SMTP_HOST.trim(),
    port: env.SMTP_PORT,
    secure,
    auth: {
      user: env.SMTP_USER.trim(),
      pass: env.SMTP_PASS.trim(),
    },
  });
  return cachedTransporter;
}

/** Resolves the Movement Hub logo for inline CID embedding (renders reliably in Gmail without external blocking). */
function getLogoConfig(): { src: string; attachments: Attachment[] } {
  const candidates = [
    path.join(process.cwd(), "public", "brand", "movement-hub-logo.jpg"),
    path.join(process.cwd(), "apps", "web", "public", "brand", "movement-hub-logo.jpg"),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return {
          src: `cid:${LOGO_CID}`,
          attachments: [
            {
              filename: "movement-hub-logo.jpg",
              path: filePath,
              cid: LOGO_CID,
              contentDisposition: "inline",
            },
          ],
        };
      }
    } catch {
      // fall through to public URL
    }
  }
  return { src: FALLBACK_LOGO_URL, attachments: [] };
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "your email";
  if (local.length <= 2) return `${local[0] ?? "*"}***@${domain}`;
  return `${local[0]}${"•".repeat(Math.min(5, local.length - 2))}${local[local.length - 1]}@${domain}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

function formatIstNow(): string {
  return new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

/**
 * Clean, minimal, Gmail-safe single-column email template with the real Movement Hub logo,
 * solid brand colors (no fragile CSS gradients), and effortless copy-friendly OTP box.
 */
function buildOtpEmailHtml(opts: {
  logoSrc: string;
  title: string;
  greetingName: string;
  intro: string;
  code: string;
  codeLabel: string;
  expiryText: string;
  securityNote: string;
  timestamp: string;
  ip?: string;
}): string {
  const name = escapeHtml(opts.greetingName);
  const ipLine = opts.ip ? ` &middot; IP ${escapeHtml(opts.ip)}` : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f5f9;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f5f9;padding:32px 14px;">
    <tr>
      <td align="center">
        <!-- Main Card -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:440px;background-color:#ffffff;border:1px solid #e6eaf0;border-radius:14px;overflow:hidden;">
          <!-- Gold top accent bar -->
          <tr>
            <td style="height:4px;background-color:#c9a14a;font-size:0;line-height:0;">&nbsp;</td>
          </tr>

          <!-- Logo + Brand Header -->
          <tr>
            <td align="center" style="padding:28px 28px 16px 28px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="center" style="padding:3px;border:2px solid #e5c67f;border-radius:50%;background-color:#ffffff;">
                    <img src="${opts.logoSrc}" alt="Movement Hub" width="56" height="56" style="display:block;width:56px;height:56px;border-radius:50%;object-fit:cover;border:0;" />
                  </td>
                </tr>
              </table>
              <div style="margin-top:12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;font-weight:800;letter-spacing:0.14em;color:#0c2344;text-transform:uppercase;">
                MOVEMENT HUB
              </div>
              <div style="margin-top:3px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:10px;font-weight:600;letter-spacing:0.16em;color:#94702a;text-transform:uppercase;">
                ${escapeHtml(CLINIC_INFO.tagline)}
              </div>
            </td>
          </tr>

          <!-- Divider -->
          <tr>
            <td style="padding:0 32px;">
              <div style="height:1px;background-color:#eef1f6;font-size:0;line-height:0;">&nbsp;</div>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td align="center" style="padding:24px 30px 26px 30px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <h1 style="margin:0 0 8px 0;font-size:20px;line-height:1.3;font-weight:700;color:#0c2344;letter-spacing:-0.01em;">
                ${escapeHtml(opts.title)}
              </h1>
              <p style="margin:0 0 22px 0;font-size:13.5px;line-height:1.55;color:#55657d;">
                Hi <strong style="color:#0c2344;">${name}</strong>, ${escapeHtml(opts.intro)}
              </p>

              <!-- OTP Box -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:20px;">
                <tr>
                  <td align="center" style="background-color:#fdf9ef;border:1px solid #ece0bf;border-radius:10px;padding:18px 16px;">
                    <div style="font-size:10px;font-weight:700;letter-spacing:0.16em;color:#94702a;text-transform:uppercase;margin-bottom:8px;">
                      ${escapeHtml(opts.codeLabel)}
                    </div>
                    <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;line-height:1.15;font-weight:800;letter-spacing:8px;color:#0c2344;padding-left:8px;">
                      ${escapeHtml(opts.code)}
                    </div>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 18px 0;font-size:12.5px;line-height:1.5;color:#55657d;">
                ${escapeHtml(opts.expiryText)}
              </p>

              <!-- Security note -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="border-top:1px solid #eef1f6;padding-top:16px;text-align:center;">
                    <p style="margin:0 0 4px 0;font-size:11.5px;line-height:1.5;color:#6b7a90;">
                      ${escapeHtml(opts.securityNote)}
                    </p>
                    <p style="margin:0;font-size:11px;color:#8a97ab;">
                      ${escapeHtml(opts.timestamp)} IST${ipLine}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- Quiet Footer Outside Card -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:440px;">
          <tr>
            <td align="center" style="padding:16px 16px 4px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;line-height:1.55;color:#7a889d;">
              <strong style="color:#475569;">${escapeHtml(CLINIC_INFO.name)}</strong><br />
              ${escapeHtml(CLINIC_INFO.shortAddress)} &middot; ${escapeHtml(CLINIC_INFO.phone)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendLoginOtpEmail(opts: {
  to: string;
  name: string;
  code: string;
  expiresMinutes: number;
  ip?: string;
}): Promise<{ delivered: boolean }> {
  const { to, name, code, expiresMinutes, ip } = opts;

  if (!isSmtpConfigured()) {
    console.info(`[SMTP OTP DEV] To: ${to} | Code: ${code} (expires in ${expiresMinutes}m)`);
    return { delivered: false };
  }

  const from = env.SMTP_FROM.trim() || `"${CLINIC_INFO.shortName}" <${env.SMTP_USER.trim()}>`;
  const firstName = name.trim().split(/\s+/)[0] || name;
  const timestamp = formatIstNow();
  const logo = getLogoConfig();

  const text = [
    `Movement Hub — ${CLINIC_INFO.tagline}`,
    ``,
    `Hi ${firstName},`,
    `Your 6-digit login verification code is: ${code}`,
    ``,
    `Expires in ${expiresMinutes} minutes. Never share this code with anyone.`,
    `Requested: ${timestamp} IST${ip ? ` · IP ${ip}` : ""}`,
    ``,
    `If this wasn't you, change your password right away and inform your clinic admin.`,
    ``,
    `${CLINIC_INFO.name}`,
    `${CLINIC_INFO.shortAddress} · ${CLINIC_INFO.phone}`,
  ].join("\n");

  const html = buildOtpEmailHtml({
    logoSrc: logo.src,
    title: "Verify your sign-in",
    greetingName: firstName,
    intro: "use this code to finish signing in to the Movement Hub portal.",
    code,
    codeLabel: "Verification Code",
    expiryText: `Valid for ${expiresMinutes} minutes. For your security, don't share this code.`,
    securityNote: "Didn't try to sign in? Change your password immediately and contact your admin.",
    timestamp,
    ip,
  });

  await getTransporter().sendMail({
    from,
    to,
    subject: `${code} · Movement Hub Sign-in Code`,
    text,
    html,
    attachments: logo.attachments,
  });

  return { delivered: true };
}

export async function sendPasswordResetEmail(opts: {
  to: string;
  name: string;
  code: string;
  expiresMinutes: number;
  ip?: string;
}): Promise<{ delivered: boolean }> {
  const { to, name, code, expiresMinutes, ip } = opts;

  if (!isSmtpConfigured()) {
    console.info(`[SMTP RESET DEV] To: ${to} | Code: ${code} (expires in ${expiresMinutes}m)`);
    return { delivered: false };
  }

  const from = env.SMTP_FROM.trim() || `"${CLINIC_INFO.shortName}" <${env.SMTP_USER.trim()}>`;
  const firstName = name.trim().split(/\s+/)[0] || name;
  const timestamp = formatIstNow();
  const logo = getLogoConfig();

  const text = [
    `Movement Hub — ${CLINIC_INFO.tagline}`,
    ``,
    `Hi ${firstName},`,
    `Your 6-digit password reset code is: ${code}`,
    ``,
    `Expires in ${expiresMinutes} minutes. Using this code signs out other devices.`,
    `Requested: ${timestamp} IST${ip ? ` · IP ${ip}` : ""}`,
    ``,
    `If you didn't request a password reset, you can safely ignore this email.`,
    ``,
    `${CLINIC_INFO.name}`,
    `${CLINIC_INFO.shortAddress} · ${CLINIC_INFO.phone}`,
  ].join("\n");

  const html = buildOtpEmailHtml({
    logoSrc: logo.src,
    title: "Reset your password",
    greetingName: firstName,
    intro: "enter this code to set a new password for your Movement Hub account.",
    code,
    codeLabel: "Password Reset Code",
    expiryText: `Valid for ${expiresMinutes} minutes. Once reset, other active devices will be signed out.`,
    securityNote: "Didn't request this reset? You can safely ignore this email — your password won't change.",
    timestamp,
    ip,
  });

  await getTransporter().sendMail({
    from,
    to,
    subject: `${code} · Movement Hub Password Reset Code`,
    text,
    html,
    attachments: logo.attachments,
  });

  return { delivered: true };
}

/** Gmail-safe card for a plain notice (no code box): a title, a short message and a few label/value rows. */
function buildNoticeEmailHtml(opts: {
  logoSrc: string;
  title: string;
  greetingName: string;
  intro: string;
  rows: { label: string; value: string }[];
  badge?: { text: string; color: string; bg: string };
  footerNote: string;
}): string {
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const rows = opts.rows
    .map(
      (r) => `<tr>
        <td style="padding:7px 0;font-size:12px;color:#6b7a90;width:38%;vertical-align:top;">${escapeHtml(r.label)}</td>
        <td style="padding:7px 0;font-size:13px;color:#0c2344;font-weight:600;vertical-align:top;">${escapeHtml(r.value)}</td>
      </tr>`,
    )
    .join("");
  const badge = opts.badge
    ? `<div style="display:inline-block;margin-bottom:14px;padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${opts.badge.color};background-color:${opts.badge.bg};">${escapeHtml(opts.badge.text)}</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="color-scheme" content="light" /><title>${escapeHtml(opts.title)}</title></head>
<body style="margin:0;padding:0;background-color:#f3f5f9;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f5f9;padding:32px 14px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:460px;background-color:#ffffff;border:1px solid #e6eaf0;border-radius:14px;overflow:hidden;">
        <tr><td style="height:4px;background-color:#c9a14a;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td align="center" style="padding:24px 28px 12px 28px;">
          <img src="${opts.logoSrc}" alt="Movement Hub" width="48" height="48" style="display:block;width:48px;height:48px;border-radius:50%;border:0;" />
          <div style="margin-top:10px;font-family:${font};font-size:12px;font-weight:800;letter-spacing:0.14em;color:#0c2344;">MOVEMENT HUB</div>
        </td></tr>
        <tr><td style="padding:0 32px;"><div style="height:1px;background-color:#eef1f6;font-size:0;line-height:0;">&nbsp;</div></td></tr>
        <tr><td style="padding:22px 30px 24px 30px;font-family:${font};">
          <div style="text-align:center;">
            ${badge}
            <h1 style="margin:0 0 8px 0;font-size:19px;line-height:1.3;font-weight:700;color:#0c2344;">${escapeHtml(opts.title)}</h1>
            <p style="margin:0 0 18px 0;font-size:13.5px;line-height:1.55;color:#55657d;">Hi <strong style="color:#0c2344;">${escapeHtml(opts.greetingName)}</strong>, ${escapeHtml(opts.intro)}</p>
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;border:1px solid #eef1f6;border-radius:10px;padding:8px 16px;">
            ${rows}
          </table>
          <p style="margin:16px 0 0 0;font-size:11.5px;line-height:1.5;color:#6b7a90;text-align:center;">${escapeHtml(opts.footerNote)}</p>
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:460px;">
        <tr><td align="center" style="padding:16px 16px 4px 16px;font-family:${font};font-size:11px;line-height:1.55;color:#7a889d;">
          <strong style="color:#475569;">${escapeHtml(CLINIC_INFO.name)}</strong><br />${escapeHtml(CLINIC_INFO.shortAddress)} &middot; ${escapeHtml(CLINIC_INFO.phone)}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export type LeaveEmailKind = "request" | "approved" | "rejected" | "cancelled" | "added";

const LEAVE_EMAIL: Record<LeaveEmailKind, { subject: string; title: string; badge?: { text: string; color: string; bg: string } }> = {
  request: { subject: "Leave request", title: "New leave request", badge: { text: "Waiting for approval", color: "#94702a", bg: "#fdf3dc" } },
  approved: { subject: "Leave approved", title: "Your leave is approved", badge: { text: "Approved", color: "#166534", bg: "#dcfce7" } },
  rejected: { subject: "Leave not approved", title: "Your leave was not approved", badge: { text: "Not approved", color: "#991b1b", bg: "#fee2e2" } },
  cancelled: { subject: "Leave cancelled", title: "Your leave was cancelled", badge: { text: "Cancelled", color: "#475569", bg: "#e2e8f0" } },
  added: { subject: "Leave added", title: "Leave added for you", badge: { text: "Approved", color: "#166534", bg: "#dcfce7" } },
};

/**
 * Leave emails: a new request goes to the admins; the decision (approved / not approved / cancelled / added by the clinic)
 * goes to the staff member. Never throws: an email problem must not undo the leave action.
 */
export async function sendLeaveEmail(opts: {
  kind: LeaveEmailKind;
  to: string[];
  /** Who the email greets: "Admin" for a request, otherwise the staff member's name. */
  greetingName: string;
  staffName: string;
  dates: string;
  days: number;
  unpaidDays: number;
  reason: string | null;
  decidedBy?: string | null;
}): Promise<{ delivered: boolean }> {
  const recipients = opts.to.filter(Boolean);
  if (recipients.length === 0) return { delivered: false };
  const meta = LEAVE_EMAIL[opts.kind];
  const daysText = `${opts.days} day${opts.days === 1 ? "" : "s"}${opts.unpaidDays > 0 ? ` (${opts.unpaidDays} unpaid)` : ""}`;

  if (!isSmtpConfigured()) {
    console.info(`[SMTP LEAVE DEV] ${meta.subject} → ${recipients.join(", ")} | ${opts.staffName} | ${opts.dates} | ${daysText}`);
    return { delivered: false };
  }

  try {
    const firstName = opts.greetingName.trim().split(/\s+/)[0] || opts.greetingName;
    const intro =
      opts.kind === "request"
        ? `${opts.staffName} has applied for leave. Please approve or decline it in the Movement Hub app (Leave).`
        : opts.kind === "approved"
          ? "your leave request has been approved. Enjoy your time off!"
          : opts.kind === "rejected"
            ? "your leave request was not approved. Please speak to the clinic admin if you have questions."
            : opts.kind === "cancelled"
              ? "your leave has been cancelled by the clinic. Please speak to the clinic admin if this is unexpected."
              : "the clinic has recorded the following leave for you.";

    const rows = [
      ...(opts.kind === "request" ? [{ label: "Staff member", value: opts.staffName }] : []),
      { label: "Dates", value: opts.dates },
      { label: "Days", value: daysText },
      ...(opts.reason ? [{ label: "Reason", value: opts.reason }] : []),
      ...(opts.decidedBy && opts.kind !== "request" ? [{ label: "By", value: opts.decidedBy }] : []),
      { label: "Updated", value: `${formatIstNow()} IST` },
    ];

    const text = [
      `Movement Hub — ${meta.title}`,
      ``,
      `Hi ${firstName}, ${intro}`,
      ``,
      ...rows.map((r) => `${r.label}: ${r.value}`),
      ``,
      `${CLINIC_INFO.name}`,
      `${CLINIC_INFO.shortAddress} · ${CLINIC_INFO.phone}`,
    ].join("\n");

    const logo = getLogoConfig();
    const html = buildNoticeEmailHtml({
      logoSrc: logo.src,
      title: meta.title,
      greetingName: firstName,
      intro,
      rows,
      badge: meta.badge,
      footerNote: opts.kind === "request" ? "You'll find it under Leave → Requests." : "You can see all your leave under My leave in the app.",
    });

    await getTransporter().sendMail({
      from: env.SMTP_FROM.trim() || `"${CLINIC_INFO.shortName}" <${env.SMTP_USER.trim()}>`,
      to: recipients,
      subject: opts.kind === "request" ? `Leave request: ${opts.staffName} · ${opts.dates}` : `${meta.subject} · ${opts.dates}`,
      text,
      html,
      attachments: logo.attachments,
    });
    return { delivered: true };
  } catch (err) {
    console.error("[SMTP LEAVE] send failed", err);
    return { delivered: false };
  }
}

/**
 * Welcome email for a new staff member with their sign-in email and the password the system made for them.
 * Never throws: a mail problem must not undo creating the account (the caller shows the password instead).
 */
export async function sendWelcomeEmail(opts: { to: string; name: string; password: string; roleText: string }): Promise<{ delivered: boolean }> {
  if (!isSmtpConfigured()) {
    console.info(`[SMTP WELCOME DEV] To: ${opts.to} | account created (password not logged)`);
    return { delivered: false };
  }
  try {
    const firstName = opts.name.trim().split(/\s+/)[0] || opts.name;
    const intro = `your Movement Hub account as ${opts.roleText} is ready. Use these details to sign in to the web portal. Please change the password after your first sign-in.`;
    const rows = [
      { label: "Sign-in email", value: opts.to },
      { label: "Password", value: opts.password },
      { label: "Web portal", value: "https://www.movementhub.site" },
    ];
    const text = [
      `Movement Hub — Welcome`,
      ``,
      `Hi ${firstName}, ${intro}`,
      ``,
      ...rows.map((r) => `${r.label}: ${r.value}`),
      ``,
      `For the mobile app, sign in with the PIN the clinic set for you.`,
      ``,
      `${CLINIC_INFO.name}`,
      `${CLINIC_INFO.shortAddress} · ${CLINIC_INFO.phone}`,
    ].join("\n");
    const logo = getLogoConfig();
    const html = buildNoticeEmailHtml({
      logoSrc: logo.src,
      title: "Welcome to Movement Hub",
      greetingName: firstName,
      intro,
      rows,
      badge: { text: "Account created", color: "#166534", bg: "#dcfce7" },
      footerNote: "For the mobile app, sign in with the PIN the clinic set for you. Never share your password.",
    });
    await getTransporter().sendMail({
      from: env.SMTP_FROM.trim() || `"${CLINIC_INFO.shortName}" <${env.SMTP_USER.trim()}>`,
      to: opts.to,
      subject: "Your Movement Hub account",
      text,
      html,
      attachments: logo.attachments,
    });
    return { delivered: true };
  } catch (err) {
    console.error("[SMTP WELCOME] send failed", err);
    return { delivered: false };
  }
}
