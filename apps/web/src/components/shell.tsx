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
import { hasRole, useAuth, type Role } from "@/lib/auth-store";
import { dateTime, label } from "@/lib/format";
import { Avatar } from "./ui";

type NavItem = { href: string; label: string; icon: typeof Home; roles: Role[] };

/** Sidebar, grouped the way the clinic works. Sections with no visible items are hidden. */
const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"] },
      { href: "/planner", label: "Day Planner", icon: ClipboardCheck, roles: ["ADMIN", "RECEPTIONIST"] },
      { href: "/schedule", label: "Schedule", icon: CalendarDays, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"] },
    ],
  },
  {
    section: "Front desk",
    items: [
      { href: "/appointments", label: "Appointments", icon: CalendarClock, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "PATIENT"] },
      { href: "/patients", label: "Patients", icon: Users, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"] },
      { href: "/home-visits", label: "Home Visits", icon: Home, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"] },
      { href: "/tv", label: "Waiting TV Board", icon: Tv, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"] },
    ],
  },
  {
    section: "Clinical",
    items: [
      { href: "/therapy-sessions", label: "Therapy Sessions", icon: Activity, roles: ["ADMIN", "PHYSIOTHERAPIST", "RECEPTIONIST"] },
      { href: "/treatment-plans", label: "Treatment Plans", icon: ClipboardList, roles: ["ADMIN", "PHYSIOTHERAPIST", "RECEPTIONIST", "PATIENT"] },
    ],
  },
  {
    section: "Team & HR",
    items: [
      { href: "/attendance", label: "Attendance", icon: CalendarCheck2, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"] },
      { href: "/leave", label: "Leave", icon: CalendarOff, roles: ["ADMIN", "PHYSIOTHERAPIST"] },
    ],
  },
  {
    section: "Finance",
    items: [
      { href: "/billing", label: "Billing", icon: CreditCard, roles: ["ADMIN", "ACCOUNTANT", "RECEPTIONIST", "PATIENT"] },
      { href: "/packages", label: "Packages", icon: Package, roles: ["ADMIN", "RECEPTIONIST", "ACCOUNTANT", "PATIENT"] },
      { href: "/reports", label: "Reports & Analytics", icon: BarChart3, roles: ["ADMIN", "ACCOUNTANT"] },
    ],
  },
  {
    section: "Administration",
    items: [
      { href: "/therapists", label: "Therapists", icon: Stethoscope, roles: ["ADMIN", "RECEPTIONIST"] },
      { href: "/staff", label: "Staff", icon: UserCog, roles: ["ADMIN"] },
      { href: "/settings", label: "Settings", icon: Settings, roles: ["SUPER_ADMIN"] },
    ],
  },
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
    queryKey: ["attendance-me"],
    queryFn: () => api.get<MyAttendanceLite>("/attendance/me"),
    enabled: hydrated && !!accessToken && isStaff,
    staleTime: 60_000,
  });
  const notifs = useQuery({
    queryKey: ["notifications-me"],
    queryFn: () => api.page<NotifItem>("/notifications/me", { page: 1, limit: 8 }),
    enabled: hydrated && !!accessToken && notifOpen,
  });
  const pendingLeaves = useQuery({
    queryKey: ["leave-pending-count"],
    queryFn: () => api.get<{ id: string }[]>("/leave/requests", { status: "PENDING" }),
    enabled: hydrated && !!accessToken && hasRole(user, "ADMIN"),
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
    router.replace("/login");
  };

  const sections = NAV.map((s) => ({ ...s, items: s.items.filter((n) => hasRole(user, ...n.roles)) })).filter((s) => s.items.length);
  const isActive = (href: string) => pathname === href || !!pathname?.startsWith(`${href}/`);
  const allItems = sections.flatMap((s) => s.items);
  const currentNav = allItems.find((n) => isActive(n.href));
  const pendingLeaveCount = pendingLeaves.data?.length ?? 0;

  // Bottom bar items for phones/tablets (< lg)
  const mobileTabDefs: NavItem[] = [
    { href: "/dashboard", label: "Home", icon: LayoutDashboard, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"] },
    { href: "/appointments", label: "Visits", icon: CalendarClock, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "PATIENT"] },
    { href: "/patients", label: "Patients", icon: Users, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"] },
    { href: "/attendance", label: "Check-in", icon: CalendarCheck2, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"] },
  ];
  const mobileTabs = mobileTabDefs.filter((t) => hasRole(user, ...t.roles));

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
          "fixed inset-y-0 left-0 z-40 flex w-68 shrink-0 transform flex-col bg-gradient-to-b from-navy-900 via-navy-800 to-navy-950 text-white shadow-2xl transition-transform duration-200 lg:static lg:w-64 lg:translate-x-0 lg:shadow-none",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-4">
          <Link href="/dashboard" className="flex min-w-0 items-center gap-3">
            <Logo size={40} />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-wider text-white">MOVEMENT HUB</div>
              <div className="truncate text-[10px] font-medium uppercase tracking-[0.16em] text-gold-300">
                Physiotherapy &amp; Rehab
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3">
          {sections.map(({ section, items }) => (
            <div key={section} className="mb-3">
              <div className="px-3 pb-1.5 pt-2 text-[10px] font-bold uppercase tracking-[0.16em] text-gold-300/75">
                {section}
              </div>
              <div className="space-y-0.5">
                {items.map(({ href, label: l, icon: Icon }) => {
                  const active = isActive(href);
                  const badgeCount = href === "/leave" ? pendingLeaveCount : 0;
                  return (
                    <Link
                      key={href}
                      href={href}
                      target={href === "/tv" ? "_blank" : undefined}
                      aria-current={active ? "page" : undefined}
                      className={clsx(
                        "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition",
                        active
                          ? "bg-gold-500 font-semibold text-navy-950 shadow-[0_4px_14px_rgba(201,161,74,0.35)]"
                          : "text-white/80 hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <Icon size={17} className={active ? "text-navy-950" : "text-white/65 group-hover:text-gold-300"} />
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
        <div className="shrink-0 border-t border-white/10 p-3">
          <div className="flex items-center gap-3 rounded-xl bg-white/8 px-3 py-2.5">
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
        <header className="z-20 flex shrink-0 items-center justify-between gap-3 border-b border-[#e3e8f0] bg-white/90 px-3 py-2.5 backdrop-blur-md sm:px-5 sm:py-3">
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
                Move better. Live better.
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
          <div className="mx-auto w-full max-w-[1440px] p-3.5 pb-6 sm:p-5 lg:p-6">
            {children}
          </div>
        </main>

        {/* Desktop footer */}
        <footer className="hidden shrink-0 items-center justify-between gap-2 border-t border-[#e3e8f0] bg-white px-5 py-2 text-[11px] text-muted lg:flex">
          <span>© {new Date().getFullYear()} Movement Hub – Physiotherapy &amp; Rehab</span>
          <span className="font-semibold text-gold-700">Move better. Live better.</span>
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
