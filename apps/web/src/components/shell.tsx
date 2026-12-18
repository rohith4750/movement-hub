"use client";

import clsx from "clsx";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Bell,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  Stethoscope,
  Tv,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { qk } from "@/lib/query-keys";
import { useAuth } from "@/lib/auth-store";
import { CLINIC_INFO } from "@/lib/clinic-info";
import { dateTime, label } from "@/lib/format";
import { can, homeForRole, type Permission } from "@/lib/permissions";
import { Avatar } from "./ui";
import { useFeedback } from "./providers";

type NavItem = { href: string; label: string; icon: typeof Home; perm: Permission; external?: boolean };

const ITEMS = {
  dashboard: { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, perm: "dashboard.view" },
  planner: { href: "/planner", label: "Day Planner", icon: ClipboardCheck, perm: "planner.use" },
  schedule: { href: "/schedule", label: "Schedule", icon: CalendarDays, perm: "schedule.view" },
  book: { href: "/appointments/book", label: "Book Visit", icon: CalendarPlus, perm: "appointments.book" },
  appointments: { href: "/appointments", label: "Appointments", icon: CalendarClock, perm: "appointments.view" },
  patients: { href: "/patients", label: "Patients", icon: Users, perm: "patients.view" },
  homeVisits: { href: "/home-visits", label: "Home Visits", icon: Home, perm: "homeVisits.view" },
  tv: { href: "/tv", label: "Waiting TV Board", icon: Tv, perm: "tv.view", external: true },
  sessions: { href: "/therapy-sessions", label: "Therapy Sessions", icon: Activity, perm: "sessions.view" },
  plans: { href: "/treatment-plans", label: "Treatment Plans", icon: ClipboardList, perm: "plans.view" },
  attendance: { href: "/attendance", label: "Attendance", icon: CalendarCheck2, perm: "attendance.me" },
  myAttendance: { href: "/attendance", label: "My Attendance", icon: CalendarCheck2, perm: "attendance.me" },
  leave: { href: "/leave", label: "Leave Approvals", icon: CalendarOff, perm: "leave.manage" },
  myLeave: { href: "/leave", label: "My Leave", icon: CalendarOff, perm: "leave.me" },
  billing: { href: "/billing", label: "Billing", icon: CreditCard, perm: "billing.view" },
  packages: { href: "/packages", label: "Packages", icon: Package, perm: "packages.view" },
  reports: { href: "/reports", label: "Reports & Analytics", icon: BarChart3, perm: "reports.view" },
  therapists: { href: "/therapists", label: "Therapists", icon: Stethoscope, perm: "therapists.view" },
  staff: { href: "/staff", label: "Staff & Permissions", icon: UserCog, perm: "staff.manage" },
  settings: { href: "/settings", label: "Settings", icon: Settings, perm: "settings.manage" },
} satisfies Record<string, NavItem>;

const ADMIN_NAV: { section: string; items: NavItem[] }[] = [
  { section: "Overview", items: [ITEMS.dashboard, ITEMS.planner, ITEMS.schedule] },
  { section: "Front desk", items: [ITEMS.appointments, ITEMS.patients, ITEMS.homeVisits, ITEMS.tv] },
  { section: "Clinical", items: [ITEMS.sessions, ITEMS.plans] },
  { section: "Team & HR", items: [ITEMS.attendance, ITEMS.leave] },
  { section: "Finance", items: [ITEMS.billing, ITEMS.packages, ITEMS.reports] },
  { section: "Administration", items: [ITEMS.therapists, ITEMS.staff, ITEMS.settings] },
];

/**
 * Clean, no-scroll physiotherapist navigation: only the tools a physio uses daily.
 * (Book Visit, My Attendance, TV Board stay 1 click away via Dashboard / top check-in pill / action buttons.)
 */
const THERAPIST_NAV: { section: string; items: NavItem[] }[] = [
  { section: "My work", items: [ITEMS.dashboard, ITEMS.appointments, ITEMS.sessions, ITEMS.plans, ITEMS.myLeave] },
  { section: "Clinic", items: [ITEMS.patients, ITEMS.planner, ITEMS.schedule, ITEMS.homeVisits] },
  { section: "Finance", items: [ITEMS.billing, ITEMS.packages, ITEMS.reports] },
];

const PATIENT_NAV: { section: string; items: NavItem[] }[] = [
  { section: "My care", items: [ITEMS.appointments, ITEMS.plans] },
  { section: "Billing", items: [ITEMS.billing, ITEMS.packages] },
];

export function Logo({ size = 44 }: { size?: number }) {
  return (
    <Image
      src="/brand/movement-hub-logo.jpg"
      alt="Movement Hub"
      width={size}
      height={size}
      className="shrink-0 rounded-full ring-2 ring-gold-300/40"
      priority
    />
  );
}

interface NotifItem {
  id: string;
  type: string;
  payload: Record<string, string> | null;
  createdAt: string;
}

interface MyAttendanceLite {
  status: "PRESENT" | "LATE" | "ABSENT" | "ON_LEAVE" | "OFF" | "NOT_YET";
  record: { checkIn: string; checkOut: string | null } | null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, accessToken, refreshToken, clear } = useAuth();
  const { notify } = useFeedback();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => setHydrated(true), []);
  useEffect(() => {
    if (hydrated && !accessToken) router.replace("/login");
  }, [hydrated, accessToken, router]);
  useEffect(() => {
    setOpen(false);
    setNotifOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!notifOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [notifOpen]);

  const isStaff = !!user && user.role !== "PATIENT";
  const myAtt = useQuery({
    queryKey: qk.attendance.me(),
    queryFn: () => api.get<MyAttendanceLite>("/attendance/me"),
    enabled: hydrated && !!accessToken && isStaff,
    staleTime: 60_000,
  });
  const notifs = useQuery({
    queryKey: qk.notificationsMe(),
    queryFn: () => api.page<NotifItem>("/notifications/me", { page: 1, limit: 8 }),
    enabled: hydrated && !!accessToken && notifOpen,
  });
  const pendingLeaves = useQuery({
    queryKey: qk.leave.pendingCount(),
    queryFn: () => api.get<{ id: string }[]>("/leave/requests", { status: "PENDING" }),
    enabled: hydrated && !!accessToken && can(user, "leave.manage"),
    staleTime: 60_000,
  });

  if (!hydrated || !user) return null;

  const logout = async () => {
    try {
      await api.post("/auth/logout", { refreshToken });
    } catch {
      /* already logged out */
    }
    clear();
    notify("Signed out", "info");
    router.replace("/login");
  };

  const baseNav =
    user.role === "PHYSIOTHERAPIST"
      ? THERAPIST_NAV
      : user.role === "PATIENT"
      ? PATIENT_NAV
      : ADMIN_NAV;

  const sections = baseNav
    .map((s) => ({ ...s, items: s.items.filter((n) => can(user, n.perm)) }))
    .filter((s) => s.items.length);

  const isActive = (href: string) => {
    if (href === "/appointments/book") return pathname === "/appointments/book";
    if (href === "/appointments") return pathname === "/appointments" || (!!pathname?.startsWith("/appointments/") && pathname !== "/appointments/book");
    return pathname === href || !!pathname?.startsWith(`${href}/`);
  };

  const allItems = sections.flatMap((s) => s.items);
  const currentNav = allItems.find((n) => isActive(n.href));
  const pendingLeaveCount = pendingLeaves.data?.length ?? 0;

  // Tailored mobile bottom navigation per role
  const mobileTabs: NavItem[] =
    user.role === "PHYSIOTHERAPIST"
      ? [
          { ...ITEMS.dashboard, label: "My day" },
          { ...ITEMS.appointments, label: "Visits" },
          { ...ITEMS.patients, label: "Patients" },
          { ...ITEMS.sessions, label: "Sessions" },
        ]
      : user.role === "PATIENT"
      ? [
          { ...ITEMS.appointments, label: "Visits" },
          { ...ITEMS.plans, label: "Plans" },
          { ...ITEMS.billing, label: "Bills" },
          { ...ITEMS.packages, label: "Packages" },
        ]
      : [
          { ...ITEMS.dashboard, label: "Home" },
          { ...ITEMS.appointments, label: "Visits" },
          { ...ITEMS.patients, label: "Patients" },
          { ...ITEMS.attendance, label: "Check-in" },
        ].filter((t) => can(user, t.perm));

  const attPill = (() => {
    if (!myAtt.data) return null;
    if (myAtt.data.record?.checkOut) return { dot: "bg-slate-400", text: `Out ${myAtt.data.record.checkOut}`, cls: "bg-slate-100 text-slate-700" };
    if (myAtt.data.record) return { dot: "bg-emerald-500", text: `In ${myAtt.data.record.checkIn}`, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    if (myAtt.data.status === "ON_LEAVE") return { dot: "bg-sky-500", text: "On leave", cls: "bg-sky-50 text-sky-700 border-sky-200" };
    if (myAtt.data.status === "OFF") return { dot: "bg-slate-400", text: "Day off", cls: "bg-slate-100 text-slate-600" };
    return { dot: "bg-amber-500 animate-pulse", text: "Check in", cls: "bg-amber-50 text-amber-800 border-amber-200" };
  })();

  return (
    <div className="flex h-dvh overflow-hidden bg-[#f5f7fb]">
      {/* Fixed navy sidebar (desktop static, mobile slide-over drawer) */}
      <aside
        className={clsx(
          "fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 transform flex-col bg-gradient-to-b from-navy-900 via-navy-800 to-navy-950 text-white shadow-2xl transition-transform duration-200 lg:static lg:w-56 lg:translate-x-0 lg:shadow-none",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-white/10 px-3 py-3">
          <Link href={homeForRole(user.role)} className="flex min-w-0 items-center gap-2.5">
            <Logo size={34} />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-bold tracking-wider text-white">MOVEMENT HUB</div>
              <div className="truncate text-[9px] font-medium uppercase tracking-[0.15em] text-gold-300">
                Physiotherapy &amp; Rehab
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close menu"
          >
            <X size={16} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-2">
          {sections.map(({ section, items }) => (
            <div key={section} className="mb-1.5">
              <div className="px-2.5 pb-1 pt-1.5 text-[9.5px] font-bold uppercase tracking-[0.15em] text-gold-300/70">
                {section}
              </div>
              <div className="space-y-0.5">
                {items.map(({ href, label: l, icon: Icon, external }) => {
                  const active = isActive(href);
                  const badgeCount = href === "/leave" && can(user, "leave.manage") ? pendingLeaveCount : 0;
                  return (
                    <Link
                      key={`${section}-${href}-${l}`}
                      href={href}
                      target={external ? "_blank" : undefined}
                      aria-current={active ? "page" : undefined}
                      className={clsx(
                        "group flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[12.5px] font-medium transition",
                        active
                          ? "bg-gold-500 font-semibold text-navy-950 shadow-[0_2px_10px_rgba(201,161,74,0.3)]"
                          : "text-white/80 hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <Icon size={15} className={active ? "text-navy-950" : "text-white/65 group-hover:text-gold-300"} />
                      <span className="flex-1 truncate">{l}</span>
                      {badgeCount > 0 && (
                        <span
                          className={clsx(
                            "rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none",
                            active ? "bg-navy-950 text-gold-300" : "bg-amber-400 text-navy-950",
                          )}
                        >
                          {badgeCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom user card */}
        <div className="shrink-0 border-t border-white/10 p-2">
          <div className="flex items-center gap-2 rounded-[6px] bg-white/8 px-2.5 py-1.5">
            <Link href="/account" className="flex min-w-0 flex-1 items-center gap-2.5 hover:opacity-90">
              <Avatar name={user.name} color="#c9a14a" size="sm" />
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-white">{user.name}</div>
                <div className="truncate text-[10px] font-medium text-gold-300/90">{label(user.role)}</div>
              </div>
            </Link>
            <button
              type="button"
              onClick={logout}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white"
              title="Log out"
              aria-label="Log out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {open && (
        <div
          className="fixed inset-0 z-30 bg-navy-950/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky translucent top toolbar */}
        <header className="z-20 flex shrink-0 items-center justify-between gap-3 border-b border-[#e3e8f0] bg-white/90 px-3 py-1.5 backdrop-blur-md sm:px-4 sm:py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e3e8f0] bg-white text-navy-700 hover:bg-navy-50 lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <div className="flex items-center gap-2 lg:hidden">
              <Logo size={28} />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-navy-900 sm:text-base">
                {currentNav?.label ?? "Movement Hub"}
              </div>
              <div className="hidden text-[11px] font-medium text-muted sm:block">
                {label(user.role)} · Move better. Live better.
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Quick staff check-in status pill */}
            {isStaff && attPill && (
              <Link
                href="/attendance"
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-85 sm:px-3 sm:text-xs",
                  attPill.cls,
                )}
                title="Staff attendance"
              >
                <span className={clsx("h-2 w-2 rounded-full", attPill.dot)} />
                <span className="hidden xs:inline">{attPill.text}</span>
                <span className="xs:hidden">{myAtt.data?.record ? "In" : "Clock"}</span>
              </Link>
            )}

            {/* Notifications popover */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[#e3e8f0] bg-white text-navy-700 transition hover:bg-navy-50"
                title="Notifications"
                aria-label="Notifications"
              >
                <Bell size={16} />
              </button>
              {notifOpen && (
                <div className="animate-fade-in absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[#e3e8f0] bg-white p-3 shadow-2xl">
                  <div className="mb-2 flex items-center justify-between border-b border-[#edf0f5] pb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-navy-700">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-muted hover:text-navy-900"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 space-y-1.5 overflow-y-auto">
                    {notifs.isLoading ? (
                      <div className="py-6 text-center text-xs text-muted">Loading…</div>
                    ) : !notifs.data?.data.length ? (
                      <div className="py-6 text-center text-xs text-muted">You&apos;re all caught up.</div>
                    ) : (
                      notifs.data.data.map((n) => (
                        <div key={n.id} className="rounded-xl bg-[#f8f9fb] p-2.5 text-xs">
                          <div className="font-semibold text-navy-900">
                            {n.payload?.title ?? label(n.type)}
                          </div>
                          {n.payload?.body && <div className="mt-0.5 text-muted">{n.payload.body}</div>}
                          <div className="mt-1 text-[10px] text-slate-400">{dateTime(n.createdAt)}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <Link
              href="/account"
              className="hidden items-center gap-2.5 rounded-xl py-1 pl-1 pr-2 transition hover:bg-navy-50 sm:flex"
              title="My account"
            >
              <Avatar name={user.name} size="sm" />
              <div className="hidden text-left md:block">
                <div className="max-w-36 truncate text-xs font-bold text-navy-900">{user.name}</div>
                <div className="text-[10px] font-medium text-muted">{label(user.role)}</div>
              </div>
            </Link>

            <button
              type="button"
              onClick={logout}
              className="hidden h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-[#e3e8f0] bg-white text-navy-700 transition hover:bg-rose-50 hover:text-rose-700 sm:flex"
              title="Log out"
              aria-label="Log out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </header>

        {/* Scrollable page body */}
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1440px] p-3 pb-5 sm:p-4">
            {children}
          </div>
        </main>

        {/* Desktop footer */}
        <footer className="hidden shrink-0 items-center justify-between gap-2 border-t border-[#e3e8f0] bg-white px-4 py-1.5 text-[11px] text-muted lg:flex">
          <span className="truncate">
            © {new Date().getFullYear()} {CLINIC_INFO.name} · {CLINIC_INFO.shortAddress} ·{" "}
            <a href={`tel:${CLINIC_INFO.phoneRaw}`} className="font-medium hover:text-navy-900">
              {CLINIC_INFO.phone}
            </a>
          </span>
          <span className="shrink-0 font-semibold text-gold-700">
            <a href={CLINIC_INFO.googleUrl} target="_blank" rel="noreferrer" className="hover:underline">
              ★ {CLINIC_INFO.googleRating.toFixed(1)} ({CLINIC_INFO.googleReviewCount} Reviews)
            </a>
            {" · "}
            {CLINIC_INFO.tagline}
          </span>
        </footer>

        {/* Mobile/tablet bottom navigation bar */}
        <nav
          aria-label="Quick navigation"
          className="safe-pb flex shrink-0 items-center justify-around border-t border-[#e3e8f0] bg-white/95 px-2 pt-1.5 backdrop-blur-md lg:hidden"
        >
          {mobileTabs.map(({ href, label: l, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                className={clsx(
                  "flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition",
                  active ? "text-navy-800" : "text-muted hover:text-navy-700",
                )}
              >
                <span
                  className={clsx(
                    "flex h-7 w-12 items-center justify-center rounded-full transition",
                    active ? "bg-gold-100 text-gold-700" : "",
                  )}
                >
                  <Icon size={18} />
                </span>
                <span className="truncate">{l}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold text-muted transition hover:text-navy-700"
          >
            <span className="flex h-7 w-12 items-center justify-center rounded-full">
              <Menu size={18} />
            </span>
            <span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
