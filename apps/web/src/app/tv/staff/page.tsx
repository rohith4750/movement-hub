"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  ArrowLeft,
  Bell,
  Key,
  LogOut,
  Maximize2,
  Minimize2,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import { refresh } from "@/lib/invalidate";
import { qk } from "@/lib/query-keys";

interface StaffAppointment {
  id: string;
  appointmentNo: string;
  patientName: string;
  patientCode: string;
  status: string;
  source: string;
  type: string;
  roomOrBay?: string | null;
  time: string;
  planTitle: string | null;
}

interface StaffColumn {
  id: string;
  name: string;
  colorTag: string;
  appointmentCount: number;
  completedCount?: number;
  appointments: StaffAppointment[];
}

interface StaffData {
  clinic: { name: string; code: string };
  stats: {
    total: number;
    checkedIn: number;
    inProgress: number;
    completed: number;
    walkIns: number;
  };
  columns: StaffColumn[];
  serverTime: string;
}

type StatusFilter = "ALL" | "CHECKED_IN" | "IN_PROGRESS" | "COMPLETED";
const ROOM_OPTIONS = ["", "Cabin 1", "Cabin 2", "Bay 1", "Bay 2", "Bay 3", "Rehab Gym"];

export default function TvStaffWallPage() {
  const qc = useQueryClient();
  const [clock, setClock] = useState("");
  const [dateStr, setDateStr] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [selectedRoom, setSelectedRoom] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Digital clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setClock(now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }));
      setDateStr(now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }));
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  // Load key from query string or localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    const urlKey = new URLSearchParams(window.location.search).get("key");
    const local = localStorage.getItem("mh_tv_staff_key");
    if (urlKey) {
      setSavedKey(urlKey);
      localStorage.setItem("mh_tv_staff_key", urlKey);
    } else if (local) {
      setSavedKey(local);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  };

  // Fetch staff wall feed every 15s
  const { data, error, isError, isLoading, isFetching } = useQuery<StaffData>({
    queryKey: qk.tv.staff(savedKey ?? ""),
    queryFn: async () => {
      const url = savedKey ? `/api/v1/tv/staff?key=${encodeURIComponent(savedKey)}` : `/api/v1/tv/staff`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 401) throw new Error("INVALID_KEY");
        throw new Error("Failed to load staff wall");
      }
      const json = await res.json();
      return json.data;
    },
    refetchInterval: 15_000,
    retry: false,
  });

  // Call or Re-call patient to waiting-room TV screen (authenticated with staff key)
  const callPatient = useMutation({
    mutationFn: async ({ appointmentId, roomOrBay }: { appointmentId: string; roomOrBay?: string }) => {
      const url = savedKey ? `/api/v1/tv/call?key=${encodeURIComponent(savedKey)}` : `/api/v1/tv/call`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId,
          roomOrBay: roomOrBay || undefined,
          key: savedKey || undefined,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.message ?? "Failed to call patient");
      }
      return res.json();
    },
    meta: { successMessage: "Patient called to waiting-room TV!" },
    onSuccess: () => {
      void refresh(qc, "tv");
    },
  });

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    localStorage.setItem("mh_tv_staff_key", keyInput.trim());
    setSavedKey(keyInput.trim());
  };

  const handleLock = () => {
    localStorage.removeItem("mh_tv_staff_key");
    setSavedKey(null);
    setKeyInput("");
  };

  // Key required screen
  if (error && (error as Error).message === "INVALID_KEY") {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#061224] p-6 text-white font-sans">
        <form
          onSubmit={handleSaveKey}
          className="w-full max-w-md rounded-[12px] border border-[#1c3358] bg-[#0a1c38] p-7 shadow-2xl"
        >
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[8px] border border-[#e5c67f]/40 bg-[#c9a14a]/15 text-[#e5c67f]">
            <Key size={22} />
          </div>
          <h2 className="text-xl font-extrabold text-white">Staff Wall Access Key</h2>
          <p className="mt-1.5 mb-5 text-xs leading-relaxed text-slate-300/80">
            This display shows confidential clinic workloads and patient names. Enter the TV staff key from Admin Settings.
          </p>

          <input
            type="password"
            placeholder="Enter Staff Key"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            className="mb-4 w-full rounded-[6px] border border-[#243f6a] bg-[#061326] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#e5c67f] focus:outline-none"
            autoFocus
          />

          <button
            type="submit"
            className="w-full cursor-pointer rounded-[6px] bg-[#c9a14a] py-2.5 text-sm font-extrabold text-[#071a33] transition hover:bg-[#e5c67f]"
          >
            Unlock Staff Wall
          </button>

          <div className="mt-4 text-center">
            <Link href="/tv" className="text-xs font-medium text-slate-300 underline hover:text-white">
              Back to Patient Waiting Board
            </Link>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#061224] text-slate-100 select-none font-sans">
      {/* ── TOP HEADER ── */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#1c3358] bg-[#08172e] px-6 py-3 shadow-lg">
        <div className="flex items-center gap-3">
          <Link
            href="/tv"
            className="flex items-center gap-1.5 rounded-[6px] border border-[#1c3358] bg-[#0b1d38] px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:border-[#e5c67f]/50 hover:text-white"
          >
            <ArrowLeft size={14} />
            <span>Waiting Board</span>
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold tracking-tight text-white">Staff Operations Wall</h1>
              <span className="rounded-[4px] border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                INTERNAL
              </span>
            </div>
            <p className="text-[11px] font-medium text-slate-300/75">
              {data?.clinic.name ?? "Movement Hub"} · Live Physio Workload &amp; Calling Console
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* KPI Tiles */}
          {data?.stats && (
            <div className="flex flex-wrap items-center gap-2">
              <StatPill label="Total" value={data.stats.total} cls="border-[#1c3358] bg-[#0b1f3c] text-white" />
              <StatPill label="Waiting" value={data.stats.checkedIn} cls="border-amber-500/40 bg-amber-950/50 text-amber-300" />
              <StatPill label="Active" value={data.stats.inProgress} cls="border-emerald-500/40 bg-emerald-950/50 text-emerald-300" />
              <StatPill label="Done" value={data.stats.completed} cls="border-blue-500/40 bg-blue-950/50 text-blue-300" />
              <StatPill label="Walk-ins" value={data.stats.walkIns} cls="border-[#e5c67f]/40 bg-[#c9a14a]/15 text-[#f7e7ba]" />
            </div>
          )}

          {/* Clock + Controls */}
          <div className="flex items-center gap-2 border-l border-[#1c3358] pl-3">
            <div className="text-right">
              <div className="font-mono text-xl font-extrabold leading-none text-white tabular-nums">{clock}</div>
              <div className="mt-0.5 text-[10px] text-[#e5c67f]/85">{dateStr}</div>
            </div>
            <button
              type="button"
              onClick={() => void refresh(qc, "tv")}
              title="Refresh now"
              className="cursor-pointer rounded-[6px] border border-[#1c3358] bg-[#0b1d38] p-1.5 text-slate-300 hover:text-white"
            >
              <RefreshCw size={14} className={isFetching ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Toggle fullscreen"
              className="cursor-pointer rounded-[6px] border border-[#1c3358] bg-[#0b1d38] p-1.5 text-slate-300 hover:text-white"
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
            {savedKey && (
              <button
                type="button"
                onClick={handleLock}
                title="Lock staff wall"
                className="cursor-pointer rounded-[6px] border border-[#1c3358] bg-[#0b1d38] p-1.5 text-slate-300 hover:text-rose-300"
              >
                <LogOut size={14} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ── TOOLBAR: Status Filter + Quick Room Picker for Calls ── */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#1c3358]/80 bg-[#0a1c38]/90 px-6 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["ALL", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"] as StatusFilter[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(s)}
              className={clsx(
                "cursor-pointer rounded-[6px] border px-2.5 py-1 text-[11px] font-bold transition",
                filter === s
                  ? "border-[#e5c67f]/60 bg-[#c9a14a] text-[#071a33]"
                  : "border-[#1c3358] bg-[#061326] text-slate-300 hover:text-white",
              )}
            >
              {s === "ALL" ? "All Visits" : s === "CHECKED_IN" ? "Waiting" : s === "IN_PROGRESS" ? "In Session" : "Completed"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-300/80">Call to Room:</span>
          <div className="flex flex-wrap items-center gap-1">
            {ROOM_OPTIONS.map((r) => (
              <button
                key={r || "auto"}
                type="button"
                onClick={() => setSelectedRoom(r)}
                className={clsx(
                  "cursor-pointer rounded-[5px] border px-2 py-0.5 text-[11px] font-semibold transition",
                  selectedRoom === r
                    ? "border-emerald-400/60 bg-emerald-950 text-emerald-300"
                    : "border-[#1c3358] bg-[#061326] text-slate-400 hover:text-white",
                )}
              >
                {r || "Auto"}
              </button>
            ))}
          </div>
          <span
            className={clsx(
              "ml-2 inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 font-mono text-[10px] font-bold",
              isError ? "bg-amber-950/70 text-amber-300" : "bg-emerald-950/70 text-emerald-300",
            )}
          >
            {isError ? <WifiOff size={11} /> : <Wifi size={11} />}
            {isError ? "OFFLINE" : "LIVE"}
          </span>
        </div>
      </div>

      {/* ── MAIN WORKLOAD BOARD ── */}
      <main className="flex-1 min-h-0 overflow-auto p-5">
        {data?.columns && data.columns.length > 0 ? (
          <div
            className={clsx(
              "grid h-full gap-4",
              data.columns.length <= 2
                ? "grid-cols-1 md:grid-cols-2"
                : data.columns.length === 3
                ? "grid-cols-1 lg:grid-cols-3"
                : "grid-cols-1 md:grid-cols-2 xl:grid-cols-4",
            )}
          >
            {data.columns.map((col) => {
              const list = filter === "ALL" ? col.appointments : col.appointments.filter((a) => a.status === filter);
              const done = col.completedCount ?? col.appointments.filter((a) => a.status === "COMPLETED").length;
              const pct = col.appointmentCount > 0 ? Math.round((done / col.appointmentCount) * 100) : 0;

              return (
                <div
                  key={col.id}
                  className="flex min-h-0 flex-col rounded-[12px] border border-[#1c3358] bg-[#0a1c38]/95 p-4 shadow-xl"
                >
                  <div className="mb-3 border-b border-[#1c3358] pb-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-3.5 w-3.5 shrink-0 rounded-full"
                          style={{ backgroundColor: col.colorTag || "#3b82f6" }}
                        />
                        <h3 className="truncate text-base font-extrabold text-white" title={col.name}>
                          {col.name}
                        </h3>
                      </div>
                      <span className="shrink-0 rounded-[5px] bg-[#102546] px-2 py-0.5 font-mono text-[11px] font-bold text-[#f7e7ba]">
                        {done}/{col.appointmentCount}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#13294a]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, background: col.colorTag || "#c9a14a" }}
                      />
                    </div>
                  </div>

                  <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
                    {list.length > 0 ? (
                      list.map((appt) => (
                        <div
                          key={appt.id}
                          className={clsx(
                            "rounded-[8px] border p-3 transition",
                            appt.status === "IN_PROGRESS"
                              ? "border-emerald-500/55 bg-emerald-950/30"
                              : appt.status === "CHECKED_IN"
                              ? "border-amber-500/50 bg-amber-950/25"
                              : appt.status === "COMPLETED"
                              ? "border-[#1c3358]/60 bg-[#061326]/60 opacity-60"
                              : "border-[#1c3358] bg-[#0d2240]",
                          )}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-extrabold text-white">{appt.time}</span>
                            <div className="flex items-center gap-1">
                              {appt.source === "WALK_IN" && (
                                <span className="rounded-[4px] border border-[#e5c67f]/40 bg-[#c9a14a]/15 px-1.5 py-0.5 text-[9px] font-extrabold text-[#f7e7ba]">
                                  WALK-IN
                                </span>
                              )}
                              <span
                                className={clsx(
                                  "rounded-[4px] px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase",
                                  appt.status === "IN_PROGRESS"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : appt.status === "CHECKED_IN"
                                    ? "bg-amber-500/20 text-amber-300"
                                    : appt.status === "COMPLETED"
                                    ? "bg-slate-700 text-slate-300"
                                    : "bg-slate-800 text-slate-300",
                                )}
                              >
                                {appt.status.replace("_", " ")}
                              </span>
                            </div>
                          </div>

                          <div className="text-sm font-bold text-white">{appt.patientName}</div>
                          <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-400">
                            <span className="font-mono">{appt.patientCode}</span>
                            {appt.roomOrBay && <span className="text-[#e5c67f]">{appt.roomOrBay}</span>}
                          </div>

                          {appt.planTitle && (
                            <div className="mt-1 truncate text-[11px] text-[#e5c67f]/85">{appt.planTitle}</div>
                          )}

                          {/* Call to Screen / Call Again */}
                          {(appt.status === "CHECKED_IN" || appt.status === "IN_PROGRESS") && (
                            <button
                              type="button"
                              onClick={() =>
                                callPatient.mutate({
                                  appointmentId: appt.id,
                                  roomOrBay: selectedRoom || appt.roomOrBay || undefined,
                                })
                              }
                              disabled={callPatient.isPending}
                              className={clsx(
                                "mt-2.5 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border py-1.5 text-xs font-bold transition",
                                appt.status === "IN_PROGRESS"
                                  ? "border-emerald-500/40 bg-emerald-950/70 text-emerald-200 hover:bg-emerald-900/70"
                                  : "border-[#e5c67f]/50 bg-[#c9a14a]/20 text-[#f7e7ba] hover:bg-[#c9a14a]/35",
                              )}
                            >
                              <Bell size={13} />
                              <span>
                                {appt.status === "IN_PROGRESS" ? "Call Again" : "Call to TV"}
                                {selectedRoom ? ` · ${selectedRoom}` : ""}
                              </span>
                            </button>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="flex h-28 items-center justify-center text-xs text-slate-400">
                        {filter === "ALL" ? "No visits scheduled today" : "No matching visits"}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-64 items-center justify-center text-sm text-slate-300">
            {isLoading ? "Loading staff schedule…" : "No active physiotherapists found for this branch."}
          </div>
        )}
      </main>
    </div>
  );
}

function StatPill({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className={clsx("flex items-center gap-2 rounded-[6px] border px-3 py-1", cls)}>
      <span className="text-[10.5px] font-semibold opacity-80">{label}</span>
      <span className="font-mono text-sm font-black tabular-nums">{value}</span>
    </div>
  );
}
