import { Router } from "../../router";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { rateLimit } from "../../router";
import { postgresStore } from "../../lib/rate-limit-store";
import { z } from "zod";
import { prisma, type User } from "@movement-hub/database";
import { env } from "../../config/env";
import { handler, ok } from "../../lib/http";
import { badRequest, unauthorized } from "../../lib/http-error";
import { nextCode } from "../../lib/codes";
import { authenticate, type AccessPayload } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { looksLikePhone, normalizePhone, phoneSchema } from "../../lib/validators";
import { notify } from "../notifications/notification.service";
import { assertNotLocked, checkPin, pinFields, pinInputSchema, pinLookupCandidates, pinSchema, recordPinResult, rekeyPinLookup } from "../../lib/pin";
import { isSmtpConfigured, maskEmail, sendLoginOtpEmail, sendPasswordResetEmail } from "../../lib/mailer";

export const authRouter = Router();

// Auth limits live in Postgres so they hold across serverless instances and cold starts.
const limiter = rateLimit({ name: "auth", store: postgresStore, windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });
const phone = phoneSchema;
const password = z.string().min(8).max(100);

const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const LOGIN_OTP_TTL_MINUTES = 5;
const LOGIN_OTP_RESEND_COOLDOWN_MS = 30_000;
const loginOtpKey = (userId: string) => `login2fa:${userId}`;

function shouldRequireLoginOtp(): boolean {
  if (env.LOGIN_OTP_REQUIRED === "false") return false;
  if (env.LOGIN_OTP_REQUIRED === "true") return true;
  // Auto-enable once SMTP is configured, and in local development so the flow can be tested.
  return isSmtpConfigured() || env.NODE_ENV === "development";
}

function hashMatches(expectedHash: string, candidateHash: string): boolean {
  const a = Buffer.from(expectedHash, "hex");
  const b = Buffer.from(candidateHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

interface LoginChallengePayload {
  sub: string;
  purpose: "login_otp";
}

function signLoginChallenge(userId: string): string {
  const payload: LoginChallengePayload = { sub: userId, purpose: "login_otp" };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: "10m" });
}

function verifyLoginChallenge(token: string): string {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as Partial<LoginChallengePayload>;
    if (!decoded.sub || decoded.purpose !== "login_otp") throw new Error("bad purpose");
    return decoded.sub;
  } catch {
    throw unauthorized("Verification session expired. Please sign in again.");
  }
}

async function createAndSendLoginOtp(user: User, ip?: string) {
  if (!user.email) {
    throw badRequest("No email address is linked to this account for OTP verification. Please ask your admin to add one.");
  }
  if (env.LOGIN_OTP_REQUIRED === "true" && !isSmtpConfigured()) {
    throw badRequest("SMTP email settings are not configured on the server. Add SMTP_HOST, SMTP_USER and SMTP_PASS.");
  }
  const key = loginOtpKey(user.id);
  const code = String(crypto.randomInt(100000, 999999));

  // Invalidate any previous unused login OTPs for this user
  await prisma.$transaction([
    prisma.otpCode.updateMany({ where: { phone: key, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.otpCode.create({
      data: {
        phone: key,
        codeHash: sha256(code),
        expiresAt: new Date(Date.now() + LOGIN_OTP_TTL_MINUTES * 60_000),
      },
    }),
  ]);

  const mail = await sendLoginOtpEmail({
    to: user.email,
    name: user.name,
    code,
    expiresMinutes: LOGIN_OTP_TTL_MINUTES,
    ip,
  });

  return {
    otpRequired: true as const,
    challengeToken: signLoginChallenge(user.id),
    maskedEmail: maskEmail(user.email),
    expiresInSeconds: LOGIN_OTP_TTL_MINUTES * 60,
    resendAfterSeconds: Math.round(LOGIN_OTP_RESEND_COOLDOWN_MS / 1000),
    emailSent: mail.delivered,
    ...(env.NODE_ENV === "development" && !mail.delivered ? { devCode: code } : {}),
  };
}

async function issueTokens(user: User, req: { ip?: string; get(h: string): string | undefined }) {
  const [therapist, patient] = await Promise.all([
    prisma.therapist.findUnique({ where: { userId: user.id }, select: { id: true, isActive: true } }),
    prisma.patient.findUnique({ where: { userId: user.id }, select: { id: true } }),
  ]);
  const payload: AccessPayload = {
    sub: user.id,
    role: user.role,
    branchId: user.branchId,
    // An MH Admin whose physio profile is turned off no longer acts as a physio.
    therapistId: therapist && (therapist.isActive || user.role === "PHYSIOTHERAPIST") ? therapist.id : null,
    patientId: patient?.id ?? null,
  };
  const accessToken = jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_EXPIRES_IN } as jwt.SignOptions);
  const refreshToken = crypto.randomBytes(48).toString("base64url");
  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256(refreshToken),
      userAgent: req.get("user-agent"),
      ipAddress: req.ip,
      expiresAt: new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86_400_000),
    },
  });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return {
    accessToken,
    refreshToken,
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: payload.role, branchId: payload.branchId, therapistId: payload.therapistId, patientId: payload.patientId },
  };
}

authRouter.post(
  "/login",
  limiter,
  validate({ body: z.object({ identifier: z.string().min(3), password: z.string().min(1) }) }),
  handler(async (req, res) => {
    const { identifier, password: pw } = req.body;
    const user = await prisma.user.findFirst({
      where: { OR: [{ email: identifier.toLowerCase() }, { phone: looksLikePhone(identifier) ? normalizePhone(identifier) : identifier }], deletedAt: null },
    });
    if (!user?.passwordHash || !user.isActive || !(await bcrypt.compare(pw, user.passwordHash))) {
      throw unauthorized("Invalid credentials");
    }
    if (shouldRequireLoginOtp()) {
      ok(res, await createAndSendLoginOtp(user, req.ip));
      return;
    }
    ok(res, await issueTokens(user, req));
  }),
);

/** Step 2 of web login: verify the 6-digit email OTP using the short-lived password challenge token. */
authRouter.post(
  "/login/verify-otp",
  limiter,
  validate({
    body: z.object({
      challengeToken: z.string().min(20),
      code: z.string().regex(/^\d{6}$/, "Enter the 6-digit verification code"),
    }),
  }),
  handler(async (req, res) => {
    const userId = verifyLoginChallenge(req.body.challengeToken);
    const key = loginOtpKey(userId);
    const otp = await prisma.otpCode.findFirst({
      where: { phone: key, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!otp || otp.attempts >= 5) {
      throw unauthorized("Verification code expired. Please resend a new code or sign in again.");
    }
    if (!hashMatches(otp.codeHash, sha256(req.body.code))) {
      const nextAttempts = otp.attempts + 1;
      await prisma.otpCode.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 }, ...(nextAttempts >= 5 ? { usedAt: new Date() } : {}) },
      });
      const left = Math.max(0, 5 - nextAttempts);
      throw unauthorized(left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong attempts. Please resend a new code.");
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt || !user.isActive) {
      throw unauthorized("Account is unavailable. Please contact your admin.");
    }

    await prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });
    ok(res, await issueTokens(user, req));
  }),
);

/** Resend a fresh 6-digit login OTP (30s cooldown per user). */
authRouter.post(
  "/login/resend-otp",
  limiter,
  validate({ body: z.object({ challengeToken: z.string().min(20) }) }),
  handler(async (req, res) => {
    const userId = verifyLoginChallenge(req.body.challengeToken);
    const key = loginOtpKey(userId);
    const latest = await prisma.otpCode.findFirst({
      where: { phone: key },
      orderBy: { createdAt: "desc" },
    });
    if (latest) {
      const elapsed = Date.now() - latest.createdAt.getTime();
      if (elapsed < LOGIN_OTP_RESEND_COOLDOWN_MS) {
        const wait = Math.ceil((LOGIN_OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
        throw badRequest(`Please wait ${wait}s before requesting a new code.`);
      }
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt || !user.isActive) {
      throw unauthorized("Account is unavailable. Please contact your admin.");
    }
    ok(res, await createAndSendLoginOtp(user, req.ip));
  }),
);

/* ─────────────── Staff mobile-app PIN ─────────────── */

// PIN-only sign-in has no account to lock before the PIN matches, so wrong guesses are limited per
// device/IP (per /64 for IPv6). Successful sign-ins don't count, so staff sharing the clinic Wi-Fi
// aren't blocked.
const pinLimiter = rateLimit({
  name: "pin-login",
  store: postgresStore,
  windowMs: 15 * 60_000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ success: false, error: { code: "TOO_MANY_ATTEMPTS", message: "Too many PIN attempts from this device. Please wait 15 minutes and try again." } }),
});

/** Mobile app sign-in for staff: 6-digit PIN only (each staff member's PIN is unique). */
authRouter.post(
  "/pin/login",
  pinLimiter,
  validate({ body: z.object({ pin: pinInputSchema }) }),
  handler(async (req, res) => {
    const user = await prisma.user.findFirst({ where: { pinLookup: { in: pinLookupCandidates(req.body.pin) } } });
    // Belt and braces: the fingerprint matched, now verify the bcrypt hash too.
    if (!user || user.deletedAt || user.role === "PATIENT" || !(await checkPin(req.body.pin, user.pinHash))) {
      throw unauthorized("Incorrect PIN. Forgot it? Ask your admin to reset it.");
    }
    if (!user.isActive) throw unauthorized("Your account is disabled. Please contact your admin.");
    await assertNotLocked(user.id);
    await rekeyPinLookup(user.id, user.pinLookup, req.body.pin);
    await recordPinResult(user.id, true, { ip: req.ip, userAgent: req.get("user-agent") });
    ok(res, await issueTokens(user, req));
  }),
);

/** Staff change their own PIN (from the app's profile). */
authRouter.post(
  "/pin/change",
  authenticate,
  limiter,
  validate({ body: z.object({ currentPin: pinInputSchema, newPin: pinSchema }) }),
  handler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (user.role === "PATIENT" || !user.pinHash) throw unauthorized("No app PIN is set for this account");
    await assertNotLocked(user.id);
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };
    if (!(await checkPin(req.body.currentPin, user.pinHash))) {
      const left = await recordPinResult(user.id, false, meta);
      throw unauthorized(`Current PIN is incorrect. ${left} attempt${left === 1 ? "" : "s"} left.`);
    }
    if (req.body.currentPin === req.body.newPin) throw badRequest("New PIN must be different from the current PIN");
    const fields = await pinFields(req.body.newPin, user.id);
    await recordPinResult(user.id, true, meta);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: fields });
      // Sign out other devices; this one gets a fresh session below.
      await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    ok(res, await issueTokens(user, req));
  }),
);

authRouter.post(
  "/otp/request",
  limiter,
  validate({ body: z.object({ phone }) }),
  handler(async (req, res) => {
    const code = String(crypto.randomInt(100000, 999999));
    await prisma.otpCode.create({
      data: { phone: req.body.phone, codeHash: sha256(code), expiresAt: new Date(Date.now() + 5 * 60_000) },
    });
    await notify({ phone: req.body.phone, channel: "SMS", type: "APPOINTMENT_CONFIRMATION", templateKey: "otp", payload: { code } });
    ok(res, { sent: true, expiresInSeconds: 300, ...(env.NODE_ENV === "development" ? { devCode: code } : {}) });
  }),
);

authRouter.post(
  "/otp/verify",
  limiter,
  validate({
    body: z.object({
      phone,
      code: z.string().length(6),
      firstName: z.string().min(1).optional(),
      lastName: z.string().optional(),
      gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
    }),
  }),
  handler(async (req, res) => {
    const { phone: ph, code, firstName, lastName, gender } = req.body;
    const otp = await prisma.otpCode.findFirst({
      where: { phone: ph, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!otp || otp.attempts >= 5) throw unauthorized("OTP expired. Request a new one.");
    if (otp.codeHash !== sha256(code)) {
      await prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw unauthorized("Incorrect OTP");
    }
    let user = await prisma.user.findUnique({ where: { phone: ph } });
    if (!user) {
      // Patient registered at reception: link the existing record — no re-registration needed.
      const existing = await prisma.patient.findFirst({ where: { phone: ph, userId: null, deletedAt: null }, orderBy: { createdAt: "asc" } });
      if (existing) {
        user = await prisma.$transaction(async (tx) => {
          const u = await tx.user.create({
            data: { role: "PATIENT", name: `${existing.firstName} ${existing.lastName ?? ""}`.trim(), phone: ph, email: existing.email ?? undefined, branchId: existing.branchId },
          });
          await tx.patient.update({ where: { id: existing.id }, data: { userId: u.id } });
          return u;
        });
      } else {
        const branch = await prisma.branch.findFirst({ where: { isActive: true }, orderBy: { createdAt: "asc" } });
        if (!branch) throw badRequest("No active branch configured");
        if (!firstName || !gender) throw badRequest("New patient: firstName and gender are required", "REGISTRATION_REQUIRED");
        user = await prisma.$transaction(async (tx) => {
          const u = await tx.user.create({ data: { role: "PATIENT", name: `${firstName} ${lastName ?? ""}`.trim(), phone: ph, branchId: branch.id } });
          await tx.patient.create({
            data: { userId: u.id, branchId: branch.id, patientCode: await nextCode(tx, "patient"), firstName, lastName, gender, phone: ph },
          });
          return u;
        });
      }
    }
    if (!user.isActive) throw unauthorized("Account disabled");
    await prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });
    ok(res, await issueTokens(user, req));
  }),
);

authRouter.post(
  "/refresh",
  validate({ body: z.object({ refreshToken: z.string().min(10) }) }),
  handler(async (req, res) => {
    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(req.body.refreshToken) }, include: { user: true } });
    if (!stored || stored.revokedAt || stored.expiresAt < new Date() || !stored.user.isActive) throw unauthorized("Invalid refresh token");
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } }); // rotation
    ok(res, await issueTokens(stored.user, req));
  }),
);

authRouter.post(
  "/logout",
  authenticate,
  validate({ body: z.object({ refreshToken: z.string().optional() }) }),
  handler(async (req, res) => {
    if (req.body.refreshToken) {
      await prisma.refreshToken.updateMany({ where: { tokenHash: sha256(req.body.refreshToken), userId: req.user!.id }, data: { revokedAt: new Date() } });
    }
    ok(res, { loggedOut: true });
  }),
);

authRouter.get(
  "/me",
  authenticate,
  handler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: req.user!.id },
      select: {
        id: true, name: true, email: true, phone: true, role: true, branchId: true,
        therapist: { select: { id: true, colorTag: true } },
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true } },
      },
    });
    ok(res, user);
  }),
);

authRouter.post(
  "/change-password",
  authenticate,
  validate({ body: z.object({ currentPassword: z.string(), newPassword: password }) }),
  handler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!user.passwordHash || !(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) throw unauthorized("Current password is incorrect");
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(req.body.newPassword, 10) } }),
      prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    ok(res, { changed: true });
  }),
);

const resetOtpKey = (userId: string) => `resetpw:${userId}`;
const RESET_OTP_TTL_MINUTES = 10;

authRouter.post(
  "/forgot-password",
  limiter,
  validate({ body: z.object({ identifier: z.string().min(3) }) }),
  handler(async (req, res) => {
    const id = req.body.identifier.trim();
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: id.toLowerCase() }, { phone: looksLikePhone(id) ? normalizePhone(id) : id }],
        deletedAt: null,
        isActive: true,
      },
    });
    let devCode: string | undefined;
    if (user && user.role !== "PATIENT" && user.email) {
      const key = resetOtpKey(user.id);
      const latest = await prisma.otpCode.findFirst({ where: { phone: key }, orderBy: { createdAt: "desc" } });
      if (latest && Date.now() - latest.createdAt.getTime() < LOGIN_OTP_RESEND_COOLDOWN_MS) {
        const wait = Math.ceil((LOGIN_OTP_RESEND_COOLDOWN_MS - (Date.now() - latest.createdAt.getTime())) / 1000);
        throw badRequest(`Please wait ${wait}s before requesting another reset code.`);
      }
      const code = String(crypto.randomInt(100000, 999999));
      await prisma.$transaction([
        prisma.otpCode.updateMany({ where: { phone: key, usedAt: null }, data: { usedAt: new Date() } }),
        prisma.otpCode.create({
          data: {
            phone: key,
            codeHash: sha256(code),
            expiresAt: new Date(Date.now() + RESET_OTP_TTL_MINUTES * 60_000),
          },
        }),
      ]);
      const mail = await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        code,
        expiresMinutes: RESET_OTP_TTL_MINUTES,
        ip: req.ip,
      });
      if (env.NODE_ENV === "development" && !mail.delivered) devCode = code;
    }
    // Same response either way: prevents account enumeration
    ok(res, {
      sent: true,
      expiresInSeconds: RESET_OTP_TTL_MINUTES * 60,
      resendAfterSeconds: Math.round(LOGIN_OTP_RESEND_COOLDOWN_MS / 1000),
      ...(devCode ? { devCode } : {}),
    });
  }),
);

authRouter.post(
  "/reset-password",
  limiter,
  validate({
    body: z.object({
      identifier: z.string().min(3),
      code: z.string().regex(/^\d{6}$/, "Enter the 6-digit reset code"),
      newPassword: password,
    }),
  }),
  handler(async (req, res) => {
    const id = req.body.identifier.trim();
    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: id.toLowerCase() }, { phone: looksLikePhone(id) ? normalizePhone(id) : id }],
        deletedAt: null,
        isActive: true,
      },
    });
    if (!user) throw unauthorized("Invalid or expired reset code");
    const key = resetOtpKey(user.id);
    const otp = await prisma.otpCode.findFirst({
      where: { phone: key, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!otp || otp.attempts >= 5) {
      throw unauthorized("Reset code expired. Please request a new one.");
    }
    if (!hashMatches(otp.codeHash, sha256(req.body.code))) {
      const nextAttempts = otp.attempts + 1;
      await prisma.otpCode.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 }, ...(nextAttempts >= 5 ? { usedAt: new Date() } : {}) },
      });
      const left = Math.max(0, 5 - nextAttempts);
      throw unauthorized(left > 0 ? `Incorrect reset code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong attempts. Please request a new code.");
    }
    await prisma.$transaction([
      prisma.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } }),
      prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(req.body.newPassword, 10) } }),
      prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    ok(res, { reset: true });
  }),
);
