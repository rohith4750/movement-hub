"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CalendarCheck2, ClipboardCheck, Eye, EyeOff, MapPin, Phone, ShieldCheck, Smartphone, Star, Tv } from "lucide-react";
import { Logo } from "@/components/shell";
import { ErrorText, Field } from "@/components/ui";
import { useFeedback } from "@/components/providers";
import { api } from "@/lib/api";
import { useAuth, type SessionUser } from "@/lib/auth-store";
import { CLINIC_INFO } from "@/lib/clinic-info";

type Session = { accessToken: string; refreshToken: string; user: SessionUser };

const HIGHLIGHTS = [
  { icon: ClipboardCheck, title: "Smart Day Planner", desc: "Plan every physiotherapist's schedule and batch-book regular patients." },
  { icon: CalendarCheck2, title: "Attendance & Leave", desc: "One-click check-in, live team register, yearly leave balances and approvals." },
  { icon: Tv, title: "Live Waiting-Room TV", desc: "Real-time physiotherapist availability, open slots and patient queue display." },
  { icon: ShieldCheck, title: "Role-Based Clinic Portal", desc: "Secure access for admins, front desk, physiotherapists and accountants." },
];

/** Staff sign-in for the web portal (accounts are created by an admin). */
export default function LoginPage() {
  const router = useRouter();
  const setSession = useAuth((s) => s.setSession);
  const { notify } = useFeedback();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const s = await api.post<Session>("/auth/login", { identifier: identifier.trim(), password });
      setSession(s);
      notify(`Welcome back, ${s.user.name.split(" ")[0]}!`);
      router.replace("/dashboard");
    } catch (err) {
      setError(err);
      notify(err instanceof Error ? err.message : "Sign in failed", "error");
    } finally {
      setBusy(false);
    }
  };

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

      {/* Right Sign-in Form */}
      <div className="flex items-center justify-center p-4 sm:p-6 lg:col-span-5 lg:h-full lg:overflow-hidden lg:bg-[#f5f7fb]">
        <div className="w-full max-w-md space-y-3">
          <div className="card p-6 shadow-2xl sm:p-7 lg:border-[#e3e8f0] lg:shadow-[0_12px_40px_rgba(12,35,68,0.08)]">
            <div className="mb-5 flex flex-col items-center text-center">
              <div className="lg:hidden">
                <Logo size={76} />
              </div>
              <div className="hidden lg:block">
                <Logo size={62} />
              </div>
              <h2 className="mt-2.5 text-lg font-bold tracking-wide text-navy-900 sm:text-xl">Sign in to your account</h2>
              <p className="mt-0.5 text-xs font-medium text-muted">
                Movement Hub Staff Portal
              </p>
            </div>

            <form onSubmit={submit} className="space-y-3.5">
              <Field label="Email or mobile number">
                <input
                  className="input"
                  placeholder="you@movementhub.in or 98765 43210"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  autoFocus
                />
              </Field>
              <Field label="Password">
                <div className="relative">
                  <input
                    className="input pr-10"
                    type={show ? "text" : "password"}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-3 text-muted hover:text-navy-900"
                    onClick={() => setShow((s) => !s)}
                    aria-label={show ? "Hide password" : "Show password"}
                  >
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
              <ErrorText error={error} />
              <button className="btn-primary w-full py-2.5 text-sm" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
            <p className="mt-4 text-center text-xs text-muted">
              Forgot your password? Ask your clinic admin to reset it.
            </p>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5 text-xs text-white/90 lg:border-cream-border lg:bg-cream lg:text-navy-800">
            <Smartphone size={17} className="shrink-0 text-gold-300 lg:text-gold-700" />
            <span>On the Movement Hub mobile app, sign in quickly using the 6-digit PIN from your admin.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
