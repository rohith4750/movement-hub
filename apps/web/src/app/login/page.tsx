"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import {
  ArrowLeft,
  CalendarCheck2,
  ClipboardCheck,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Star,
  Tv,
} from "lucide-react";
import { Logo } from "@/components/shell";
import { ErrorText, Field } from "@/components/ui";
import { useFeedback } from "@/components/providers";
import { api } from "@/lib/api";
import { useAuth, type SessionUser } from "@/lib/auth-store";
import { CLINIC_INFO } from "@/lib/clinic-info";

type Session = { accessToken: string; refreshToken: string; user: SessionUser };
type OtpChallenge = {
  otpRequired: true;
  challengeToken: string;
  maskedEmail: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  emailSent: boolean;
  devCode?: string;
};
type ResetRequestRes = {
  sent: boolean;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  devCode?: string;
};
type LoginResponse = Session | OtpChallenge;
type ViewMode = "login" | "otp" | "forgot" | "reset";

const HIGHLIGHTS = [
  { icon: ClipboardCheck, title: "Smart Day Planner", desc: "Plan every physiotherapist's schedule and batch-book regular patients." },
  { icon: CalendarCheck2, title: "Attendance & Leave", desc: "One-click check-in, live team register, yearly leave balances and approvals." },
  { icon: Tv, title: "Live Waiting-Room TV", desc: "Real-time physiotherapist availability, open slots and patient queue display." },
  { icon: ShieldCheck, title: "Email OTP Security", desc: "Two-step SMTP verification & password reset protect every web login." },
];

/** Staff sign-in with SMTP Email OTP 2FA & self-service Forgot Password. */
export default function LoginPage() {
  const router = useRouter();
  const setSession = useAuth((s) => s.setSession);
  const { notify } = useFeedback();

  const [mode, setMode] = useState<ViewMode>("login");

  // Credentials
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);

  // Login OTP state
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [expiresLeft, setExpiresLeft] = useState(0);
  const [resendLeft, setResendLeft] = useState(0);
  const [resending, setResending] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Reset password state
  const [resetIdentifier, setResetIdentifier] = useState("");
  const [resetDevCode, setResetDevCode] = useState<string | undefined>(undefined);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);

  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  // Countdowns for OTP / Reset expiry & resend cooldown
  useEffect(() => {
    if (mode !== "otp" && mode !== "reset") return;
    const t = setInterval(() => {
      setExpiresLeft((s) => (s > 0 ? s - 1 : 0));
      setResendLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [mode]);

  const startOtpStep = (c: OtpChallenge) => {
    setChallenge(c);
    setDigits(["", "", "", "", "", ""]);
    setExpiresLeft(c.expiresInSeconds);
    setResendLeft(c.resendAfterSeconds);
    setError(null);
    setMode("otp");
    setTimeout(() => inputRefs.current[0]?.focus(), 80);
  };

  const resetToLogin = () => {
    setMode("login");
    setChallenge(null);
    setError(null);
    setDigits(["", "", "", "", "", ""]);
    setResetDevCode(undefined);
    setNewPassword("");
    setConfirmPassword("");
  };

  /* ── Step 1: Password login ── */
  const submitCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<LoginResponse>("/auth/login", { identifier: identifier.trim(), password });
      if ("otpRequired" in res && res.otpRequired) {
        startOtpStep(res);
        notify(
          res.emailSent
            ? `Verification code sent to ${res.maskedEmail}`
            : `OTP generated (local dev mode)`,
          "info",
        );
        return;
      }
      setSession(res as Session);
      notify(`Welcome back, ${(res as Session).user.name.split(" ")[0]}!`);
      router.replace("/dashboard");
    } catch (err) {
      setError(err);
      notify(err instanceof Error ? err.message : "Sign in failed", "error");
    } finally {
      setBusy(false);
    }
  };

  /* ── Step 2: Verify Login OTP ── */
  const verifyOtpCode = async (code: string) => {
    if (!challenge || code.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const session = await api.post<Session>("/auth/login/verify-otp", {
        challengeToken: challenge.challengeToken,
        code,
      });
      setSession(session);
      notify(`Welcome back, ${session.user.name.split(" ")[0]}!`);
      router.replace("/dashboard");
    } catch (err) {
      setError(err);
      notify(err instanceof Error ? err.message : "Invalid verification code", "error");
      setDigits(["", "", "", "", "", ""]);
      setTimeout(() => inputRefs.current[0]?.focus(), 60);
    } finally {
      setBusy(false);
    }
  };

  const resendLoginOtp = async () => {
    if (!challenge || resendLeft > 0 || resending) return;
    setResending(true);
    setError(null);
    try {
      const res = await api.post<OtpChallenge>("/auth/login/resend-otp", {
        challengeToken: challenge.challengeToken,
      });
      startOtpStep(res);
      notify(res.emailSent ? `New code sent to ${res.maskedEmail}` : "New dev OTP generated", "info");
    } catch (err) {
      setError(err);
      notify(err instanceof Error ? err.message : "Could not resend OTP", "error");
    } finally {
      setResending(false);
    }
  };

  /* ── Forgot Password Step 1: Send Reset Email OTP ── */
  const requestResetOtp = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const target = resetIdentifier.trim();
    if (!target) return;
    if (e) setBusy(true);
    else setResending(true);
    setError(null);
    try {
      const res = await api.post<ResetRequestRes>("/auth/forgot-password", { identifier: target });
      setDigits(["", "", "", "", "", ""]);
      setExpiresLeft(res.expiresInSeconds || 600);
      setResendLeft(res.resendAfterSeconds || 30);
      setResetDevCode(res.devCode);
      setMode("reset");
      notify("If an account exists, a 6-digit reset code was emailed.", "info");
      setTimeout(() => inputRefs.current[0]?.focus(), 80);
    } catch (err) {
      setError(err);
      notify(err instanceof Error ? err.message : "Could not send reset code", "error");
    } finally {
      setBusy(false);
      setResending(false);
    }
  };

  /* ── Forgot Password Step 2: Verify OTP & Update Password ── */
  const submitPasswordReset = async (e: FormEvent) => {
    e.preventDefault();
    const code = digits.join("");
    if (code.length !== 6) {
      setError(new Error("Enter the 6-digit reset code sent to your email."));
      return;
    }
    if (newPassword.length < 8) {
      setError(new Error("New password must be at least 8 characters."));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(new Error("Passwords do not match."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post("/auth/reset-password", {
        identifier: resetIdentifier.trim(),
        code,
        newPassword,
      });
      setIdentifier(resetIdentifier.trim());
      setPassword("");
      resetToLogin();
      notify("Password updated! Please sign in with your new password.", "success");
    } catch (err) {
      setError(err);
      notify(err instanceof Error ? err.message : "Password reset failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDigitChange = (idx: number, raw: string, autoVerifyLogin: boolean) => {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[idx] = "";
      setDigits(next);
      return;
    }
    const char = cleaned[cleaned.length - 1];
    const next = [...digits];
    next[idx] = char;
    setDigits(next);
    if (idx < 5) inputRefs.current[idx + 1]?.focus();
    const joined = next.join("");
    if (autoVerifyLogin && joined.length === 6 && next.every(Boolean)) {
      void verifyOtpCode(joined);
    }
  };

  const handleDigitKeyDown = (idx: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) inputRefs.current[idx - 1]?.focus();
    else if (e.key === "ArrowLeft" && idx > 0) inputRefs.current[idx - 1]?.focus();
    else if (e.key === "ArrowRight" && idx < 5) inputRefs.current[idx + 1]?.focus();
  };

  const handlePaste = (e: ClipboardEvent<HTMLDivElement>, autoVerifyLogin: boolean) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ["", "", "", "", "", ""];
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i];
    setDigits(next);
    inputRefs.current[Math.min(5, pasted.length)]?.focus();
    if (autoVerifyLogin && pasted.length === 6) void verifyOtpCode(pasted);
  };

  const mm = String(Math.floor(expiresLeft / 60)).padStart(2, "0");
  const ss = String(expiresLeft % 60).padStart(2, "0");

  return (
    <div className="grid min-h-dvh bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 lg:h-dvh lg:grid-cols-12 lg:overflow-hidden">
      {/* Left Brand Showcase (desktop) */}
      <div className="relative hidden flex-col justify-between overflow-hidden px-10 py-8 text-white lg:col-span-7 lg:flex xl:px-14 xl:py-10">
        <div className="pointer-events-none absolute -left-20 -top-20 h-80 w-80 rounded-full bg-gold-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-navy-500/25 blur-3xl" />

        <div className="relative flex shrink-0 items-center gap-3.5">
          <Logo size={46} />
          <div>
            <div className="text-lg font-bold tracking-wider">MOVEMENT HUB</div>
            <div className="text-[11px] font-medium uppercase tracking-[0.22em] text-gold-300">
              {CLINIC_INFO.tagline}
            </div>
          </div>
        </div>

        <div className="relative my-auto max-w-xl py-4">
          <span className="inline-block rounded-full border border-gold-300/30 bg-gold-500/10 px-3 py-1 text-[11px] font-semibold text-gold-300">
            Clinic Management Portal
          </span>
          <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
            Move better. <span className="text-gold-300">Manage smarter.</span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-white/75">
            One unified workspace for appointments, patient progress, attendance, leave, billing, analytics, and your waiting-room TV board.
          </p>

          <div className="mt-6 grid grid-cols-2 gap-3">
            {HIGHLIGHTS.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-xl bg-gold-500/20 text-gold-300">
                  <Icon size={16} />
                </div>
                <div className="text-xs font-bold text-white xl:text-sm">{title}</div>
                <p className="mt-1 text-[11px] leading-snug text-white/65 xl:text-xs">{desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative shrink-0 space-y-1.5 border-t border-white/10 pt-3 text-[11px] text-white/70">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href={CLINIC_INFO.googleUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-gold-300 hover:underline"
            >
              <Star size={12} fill="currentColor" /> {CLINIC_INFO.googleRating.toFixed(1)} · {CLINIC_INFO.googleReviewCount} Google Reviews
            </a>
            <a href={`tel:${CLINIC_INFO.phoneRaw}`} className="inline-flex items-center gap-1 hover:text-white">
              <Phone size={12} /> {CLINIC_INFO.phone}
            </a>
          </div>
          <div className="flex items-center gap-1.5 text-white/60">
            <MapPin size={12} className="shrink-0" />
            <span className="truncate">{CLINIC_INFO.shortAddress} · {CLINIC_INFO.opensLabel}</span>
          </div>
          <div className="text-white/45">
            © {new Date().getFullYear()} {CLINIC_INFO.name}
          </div>
        </div>
      </div>

      {/* Right Sign-in / OTP / Forgot Password Card */}
      <div className="flex items-center justify-center p-4 sm:p-6 lg:col-span-5 lg:h-full lg:overflow-hidden lg:bg-[#f5f7fb]">
        <div className="w-full max-w-md space-y-3">
          <div className="card p-6 shadow-2xl sm:p-7 lg:border-[#e3e8f0] lg:shadow-[0_12px_40px_rgba(12,35,68,0.08)]">
            {mode === "login" && (
              <>
                <div className="mb-5 flex flex-col items-center text-center">
                  <div className="lg:hidden"><Logo size={76} /></div>
                  <div className="hidden lg:block"><Logo size={62} /></div>
                  <h2 className="mt-2.5 text-lg font-bold tracking-wide text-navy-900 sm:text-xl">Sign in to your account</h2>
                  <p className="mt-0.5 text-xs font-medium text-muted">Movement Hub Staff Portal</p>
                </div>

                <form onSubmit={submitCredentials} className="space-y-3.5">
                  <Field label="Email or mobile number">
                    <input
                      className="input"
                      placeholder="you@movementhub.site or 90007 07795"
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      required
                    />
                  </Field>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="label mb-0">Password</span>
                      <button
                        type="button"
                        onClick={() => {
                          setResetIdentifier(identifier);
                          setError(null);
                          setMode("forgot");
                        }}
                        className="cursor-pointer text-[11px] font-semibold text-navy-700 hover:text-gold-700 hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        className="input pr-10"
                        type={show ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShow((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-navy-500 hover:text-navy-900"
                        aria-label={show ? "Hide password" : "Show password"}
                      >
                        {show ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <ErrorText error={error} />

                  <button className="btn-primary w-full py-2 text-sm" disabled={busy}>
                    {busy ? "Verifying…" : "Continue"}
                  </button>
                </form>

                <p className="mt-3.5 text-center text-xs text-muted">
                  Protected with 2-step email OTP verification.
                </p>
              </>
            )}

            {mode === "otp" && challenge && (
              <>
                <div className="mb-5 flex flex-col items-center text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-[10px] border border-gold-300/70 bg-gold-100 text-gold-700">
                    <MailCheck size={24} />
                  </div>
                  <h2 className="mt-3 text-lg font-bold tracking-tight text-navy-900">Enter verification code</h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    We sent a 6-digit OTP to <strong className="text-navy-900">{challenge.maskedEmail}</strong>
                  </p>
                </div>

                {challenge.devCode && (
                  <div className="mb-3 rounded-[6px] border border-amber-300 bg-amber-50 px-3 py-2 text-center text-xs font-medium text-amber-900">
                    Local Dev Mode · OTP: <strong className="font-mono tracking-widest">{challenge.devCode}</strong>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void verifyOtpCode(digits.join(""));
                  }}
                  className="space-y-4"
                >
                  <div className="flex justify-center gap-2" onPaste={(e) => handlePaste(e, true)}>
                    {digits.map((d, i) => (
                      <input
                        key={i}
                        ref={(el) => { inputRefs.current[i] = el; }}
                        type="text"
                        inputMode="numeric"
                        autoComplete={i === 0 ? "one-time-code" : "off"}
                        maxLength={1}
                        value={d}
                        onChange={(e) => handleDigitChange(i, e.target.value, true)}
                        onKeyDown={(e) => handleDigitKeyDown(i, e)}
                        className="h-12 w-11 rounded-[6px] border border-[#d6e0ee] bg-white text-center font-mono text-xl font-bold text-navy-900 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-100"
                        aria-label={`OTP digit ${i + 1}`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-xs text-muted">
                    <span className="font-mono font-semibold tabular-nums">
                      {expiresLeft > 0 ? `Expires in ${mm}:${ss}` : "Code expired"}
                    </span>
                    <button
                      type="button"
                      disabled={resendLeft > 0 || resending}
                      onClick={() => void resendLoginOtp()}
                      className="inline-flex cursor-pointer items-center gap-1 font-semibold text-navy-700 hover:text-gold-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw size={12} className={resending ? "animate-spin" : ""} />
                      {resendLeft > 0 ? `Resend in ${resendLeft}s` : "Resend OTP"}
                    </button>
                  </div>

                  <ErrorText error={error} />

                  <button className="btn-primary w-full py-2 text-sm" disabled={busy || digits.join("").length !== 6}>
                    {busy ? "Verifying code…" : "Verify & Sign in"}
                  </button>

                  <button type="button" onClick={resetToLogin} className="btn-ghost w-full py-1.5 text-xs">
                    <ArrowLeft size={14} /> Use a different account
                  </button>
                </form>
              </>
            )}

            {mode === "forgot" && (
              <>
                <div className="mb-5 flex flex-col items-center text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-[10px] border border-gold-300/70 bg-gold-100 text-gold-700">
                    <KeyRound size={22} />
                  </div>
                  <h2 className="mt-3 text-lg font-bold tracking-tight text-navy-900">Reset your password</h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Enter your registered email or mobile number. We&apos;ll send a 6-digit reset code to your email.
                  </p>
                </div>

                <form onSubmit={(e) => void requestResetOtp(e)} className="space-y-3.5">
                  <Field label="Email or mobile number">
                    <input
                      className="input"
                      placeholder="you@movementhub.site or 90007 07795"
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      autoFocus
                      required
                    />
                  </Field>

                  <ErrorText error={error} />

                  <button className="btn-primary w-full py-2 text-sm" disabled={busy || !resetIdentifier.trim()}>
                    {busy ? "Sending reset code…" : "Send reset code"}
                  </button>

                  <button type="button" onClick={resetToLogin} className="btn-ghost w-full py-1.5 text-xs">
                    <ArrowLeft size={14} /> Back to sign in
                  </button>
                </form>
              </>
            )}

            {mode === "reset" && (
              <>
                <div className="mb-4 flex flex-col items-center text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-gold-300/70 bg-gold-100 text-gold-700">
                    <MailCheck size={22} />
                  </div>
                  <h2 className="mt-2.5 text-lg font-bold tracking-tight text-navy-900">Set a new password</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Enter the 6-digit code emailed for <strong className="text-navy-900">{resetIdentifier}</strong>
                  </p>
                </div>

                {resetDevCode && (
                  <div className="mb-3 rounded-[6px] border border-amber-300 bg-amber-50 px-3 py-2 text-center text-xs font-medium text-amber-900">
                    Local Dev Mode · Reset OTP: <strong className="font-mono tracking-widest">{resetDevCode}</strong>
                  </div>
                )}

                <form onSubmit={submitPasswordReset} className="space-y-3">
                  <div className="flex justify-center gap-2" onPaste={(e) => handlePaste(e, false)}>
                    {digits.map((d, i) => (
                      <input
                        key={i}
                        ref={(el) => { inputRefs.current[i] = el; }}
                        type="text"
                        inputMode="numeric"
                        autoComplete={i === 0 ? "one-time-code" : "off"}
                        maxLength={1}
                        value={d}
                        onChange={(e) => handleDigitChange(i, e.target.value, false)}
                        onKeyDown={(e) => handleDigitKeyDown(i, e)}
                        className="h-11 w-10 rounded-[6px] border border-[#d6e0ee] bg-white text-center font-mono text-lg font-bold text-navy-900 outline-none transition focus:border-gold-500 focus:ring-2 focus:ring-gold-100"
                        aria-label={`Reset OTP digit ${i + 1}`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span className="font-mono font-semibold tabular-nums">
                      {expiresLeft > 0 ? `Expires in ${mm}:${ss}` : "Code expired"}
                    </span>
                    <button
                      type="button"
                      disabled={resendLeft > 0 || resending}
                      onClick={() => void requestResetOtp()}
                      className="inline-flex cursor-pointer items-center gap-1 font-semibold text-navy-700 hover:text-gold-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw size={11} className={resending ? "animate-spin" : ""} />
                      {resendLeft > 0 ? `Resend in ${resendLeft}s` : "Resend code"}
                    </button>
                  </div>

                  <Field label="New password (min 8 characters)">
                    <div className="relative">
                      <input
                        className="input pr-10"
                        type={showNew ? "text" : "password"}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowNew((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-navy-500 hover:text-navy-900"
                        aria-label={showNew ? "Hide password" : "Show password"}
                      >
                        {showNew ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </Field>

                  <Field label="Confirm new password">
                    <input
                      className="input"
                      type={showNew ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />
                  </Field>

                  <ErrorText error={error} />

                  <button className="btn-primary w-full py-2 text-sm" disabled={busy}>
                    {busy ? "Resetting password…" : "Reset password"}
                  </button>

                  <button type="button" onClick={resetToLogin} className="btn-ghost w-full py-1.5 text-xs">
                    <ArrowLeft size={14} /> Back to sign in
                  </button>
                </form>
              </>
            )}
          </div>

          <div className="card-cream flex items-start gap-2.5 text-xs text-navy-900">
            <Smartphone size={15} className="mt-0.5 shrink-0 text-gold-700" />
            <span>
              On the <b>Movement Hub mobile app</b>, sign in quickly using the 6-digit PIN from your admin.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
