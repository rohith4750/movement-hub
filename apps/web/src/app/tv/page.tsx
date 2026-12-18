"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Clock,
  Layers,
  Maximize2,
  Minimize2,
  Phone,
  Play,
  Pause,
  Stethoscope,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { TvQr } from "@/components/tv-qr";
import {
  announcePatientCall,
  enableAudioOnFirstInteraction,
  playClinicChime,
} from "@/lib/tv-chime";
import { CLINIC_INFO } from "@/lib/clinic-info";
import { qk } from "@/lib/query-keys";

interface SessionItem {
  id: string;
  appointmentNo: string;
  patientName: string;
  therapistId?: string;
  therapistName: string;
  colorTag: string;
  time: string;
  endsAt?: string;
  type: string;
  roomOrBay: string;
  sessionNumber: number | null;
  calledAt?: string;
}

interface NextUpItem {
  id: string;
  appointmentNo: string;
  patientName: string;
  therapistName: string;
  colorTag: string;
  time: string;
  status: string;
  type: string;
  queueNo: number;
}

interface SlotItem {
  id: string;
  time: string;
  status: "AVAILABLE" | "BOOKED" | "BLOCKED";
  isPast: boolean;
}

interface TherapistItem {
  id: string;
  name: string;
  qualification: string;
  experienceYears: number;
  specializations: string[];
  colorTag: string;
  isOnLeave: boolean;
  isFreeNow: boolean;
  statusText: string;
  currentSession: {
    roomOrBay: string;
    endsAt: string;
  } | null;
  nextAppointmentTime: string | null;
  nextFreeSlot?: string | null;
  utilizationPercent?: number;
  totalSlotsCount?: number;
  freeSlotsCount: number;
  bookedSlotsCount?: number;
  blockedSlotsCount?: number;
  allSlots?: SlotItem[];
  freeSlots: string[];
}

interface SummaryData {
  totalPhysios: number;
  onDutyCount?: number;
  freeNowCount: number;
  inSessionCount: number;
  onLeaveCount: number;
  checkedInCount?: number;
  completedToday?: number;
  totalFreeSlots: number;
  totalBookedSlots?: number;
  totalBlockedSlots?: number;
}

interface SlideItem {
  id: string;
  tag: string;
  title: string;
  body: string;
  subtitle?: string;
  qrUrl?: string;
  qrLabel?: string;
}

interface BoardData {
  clinic: {
    id: string;
    name: string;
    code: string;
    phone: string | null;
    openingTime: string;
    closingTime: string;
    isClinicOpen?: boolean;
  };
  summary?: SummaryData;
  therapists?: TherapistItem[];
  nowInSession: SessionItem[];
  nextUp: NextUpItem[];
  slides: SlideItem[];
  qr?: { url: string; label: string };
  serverTime: string;
}

type TvViewMode = "doctors" | "split" | "queue";
type SoundMode = "off" | "chime" | "voice";

const VIEW_ORDER: TvViewMode[] = ["doctors", "split", "queue"];
const AUTO_ROTATE_MS = 25_000;
const CALLOUT_MS = 9_500;
const SLIDE_MS = 10_000;

export default function TvWaitingBoardPage() {
  const [clock, setClock] = useState("");
  const [dateStr, setDateStr] = useState("");
  const [soundMode, setSoundMode] = useState<SoundMode>("off");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [viewMode, setViewMode] = useState<TvViewMode>("doctors");
  const [autoCycle, setAutoCycle] = useState(false);
  const [secondsAgo, setSecondsAgo] = useState<number>(0);

  // Call-out flash banner state
  const [callout, setCallout] = useState<{
    key: string;
    patientName: string;
    therapistName: string;
    roomOrBay: string;
  } | null>(null);
  const knownCallTokens = useRef<Map<string, string>>(new Map());
  const initialFetchDone = useRef(false);
  const calloutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore persisted preferences or URL params
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const urlView = params.get("view") as TvViewMode | null;
    if (urlView && VIEW_ORDER.includes(urlView)) {
      setViewMode(urlView);
    } else {
      const saved = localStorage.getItem("movement_hub_tv_view") as TvViewMode | null;
      if (saved && VIEW_ORDER.includes(saved)) setViewMode(saved);
    }
    if (params.get("rotate") === "1" || localStorage.getItem("movement_hub_tv_rotate") === "1") {
      setAutoCycle(true);
    }
  }, []);

  const changeViewMode = useCallback((mode: TvViewMode, fromUser = true) => {
    setViewMode(mode);
    if (typeof window !== "undefined") {
      localStorage.setItem("movement_hub_tv_view", mode);
    }
    if (fromUser) {
      setAutoCycle(false);
      if (typeof window !== "undefined") localStorage.setItem("movement_hub_tv_rotate", "0");
    }
  }, []);

  const toggleAutoCycle = useCallback(() => {
    setAutoCycle((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") localStorage.setItem("movement_hub_tv_rotate", next ? "1" : "0");
      return next;
    });
  }, []);

  const cycleSoundMode = useCallback(() => {
    enableAudioOnFirstInteraction();
    setSoundMode((prev) => {
      const next: SoundMode = prev === "off" ? "voice" : prev === "voice" ? "chime" : "off";
      if (next !== "off") playClinicChime();
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (typeof document === "undefined") return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // 1. Fetch board data every 15s (snappy waiting room updates)
  const { data, isError, isLoading, dataUpdatedAt } = useQuery<BoardData>({
    queryKey: qk.tv.board(),
    queryFn: async () => {
      const res = await fetch("/api/v1/tv/board", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load TV board data");
      const json = await res.json();
      return json.data;
    },
    refetchInterval: 15_000,
    staleTime: 8_000,
    retry: 2,
  });

  // 2. Live clock + "Updated Xs ago" ticker
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setClock(
        now.toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        }),
      );
      setDateStr(
        now.toLocaleDateString("en-IN", {
          weekday: "long",
          day: "numeric",
          month: "short",
          year: "numeric",
        }),
      );
      if (dataUpdatedAt) {
        setSecondsAgo(Math.max(0, Math.floor((Date.now() - dataUpdatedAt) / 1000)));
      }
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, [dataUpdatedAt]);

  // 3. Auto-cycle views when enabled
  useEffect(() => {
    if (!autoCycle) return;
    const timer = setInterval(() => {
      setViewMode((curr) => VIEW_ORDER[(VIEW_ORDER.indexOf(curr) + 1) % VIEW_ORDER.length]);
    }, AUTO_ROTATE_MS);
    return () => clearInterval(timer);
  }, [autoCycle]);

  // 4. Smart TV remote & keyboard shortcuts (1/2/3, Arrows, A, M, F)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "1") changeViewMode("doctors");
      else if (e.key === "2") changeViewMode("split");
      else if (e.key === "3") changeViewMode("queue");
      else if (e.key === "ArrowRight") {
        setViewMode((curr) => VIEW_ORDER[(VIEW_ORDER.indexOf(curr) + 1) % VIEW_ORDER.length]);
      } else if (e.key === "ArrowLeft") {
        setViewMode((curr) => VIEW_ORDER[(VIEW_ORDER.indexOf(curr) + VIEW_ORDER.length - 1) % VIEW_ORDER.length]);
      } else if (e.key.toLowerCase() === "a") toggleAutoCycle();
      else if (e.key.toLowerCase() === "m") cycleSoundMode();
      else if (e.key.toLowerCase() === "f") toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [changeViewMode, toggleAutoCycle, cycleSoundMode, toggleFullscreen]);

  // 5. Screen Wake Lock (keeps Smart TV display awake, with proper cleanup)
  useEffect(() => {
    if (typeof window === "undefined" || !("wakeLock" in navigator)) return;
    let released = false;
    let lock: { release?: () => Promise<void> } | null = null;
    const requestLock = async () => {
      if (released) return;
      try {
        lock = await (
          navigator as unknown as { wakeLock: { request: (t: string) => Promise<{ release?: () => Promise<void> }> } }
        ).wakeLock.request("screen");
      } catch {
        // wake lock optional
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void requestLock();
    };
    void requestLock();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void lock?.release?.().catch(() => {});
    };
  }, []);

  // 6. Call-out & Chime + Voice Trigger (supports both new calls AND staff "Call Again")
  useEffect(() => {
    if (!data?.nowInSession) return;

    const nextMap = new Map<string, string>();
    for (const s of data.nowInSession) {
      nextMap.set(s.id, s.calledAt ?? s.id);
    }

    if (!initialFetchDone.current) {
      knownCallTokens.current = nextMap;
      initialFetchDone.current = true;
      return;
    }

    const newlyCalled = data.nowInSession.find((s) => {
      const prevToken = knownCallTokens.current.get(s.id);
      const currToken = s.calledAt ?? s.id;
      return !prevToken || prevToken !== currToken;
    });

    knownCallTokens.current = nextMap;

    if (newlyCalled) {
      if (soundMode === "chime") {
        playClinicChime();
      } else if (soundMode === "voice") {
        playClinicChime();
        announcePatientCall(newlyCalled.patientName, newlyCalled.therapistName, newlyCalled.roomOrBay);
      }

      if (calloutTimer.current) clearTimeout(calloutTimer.current);
      setCallout({
        key: `${newlyCalled.id}-${newlyCalled.calledAt ?? Date.now()}`,
        patientName: newlyCalled.patientName,
        therapistName: newlyCalled.therapistName,
        roomOrBay: newlyCalled.roomOrBay,
      });

      calloutTimer.current = setTimeout(() => {
        setCallout(null);
      }, CALLOUT_MS);
    }
  }, [data?.nowInSession, soundMode]);

  useEffect(() => {
    return () => {
      if (calloutTimer.current) clearTimeout(calloutTimer.current);
    };
  }, []);

  // 7. Rotate Announcement Slides every 10s
  useEffect(() => {
    if (!data?.slides || data.slides.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % data.slides.length);
    }, SLIDE_MS);
    return () => clearInterval(timer);
  }, [data?.slides]);

  const currentSlide = data?.slides ? data.slides[slideIndex % data.slides.length] : null;
  const summary = data?.summary;
  const therapists = data?.therapists ?? [];
  const qrInfo = data?.qr;

  // Dynamic card grid columns based on physiotherapist count so cards fill the TV cleanly
  const doctorGridClass = useMemo(() => {
    if (therapists.length <= 1) return "grid-cols-1 max-w-3xl mx-auto w-full";
    if (therapists.length === 2) return "grid-cols-1 lg:grid-cols-2";
    if (therapists.length === 3) return "grid-cols-1 lg:grid-cols-3";
    if (therapists.length === 4) return "grid-cols-1 md:grid-cols-2";
    return "grid-cols-1 md:grid-cols-2 xl:grid-cols-3";
  }, [therapists.length]);

  const tickerText = useMemo(() => {
    const clinic = data?.clinic;
    const items = [
      `${CLINIC_INFO.name} — ${CLINIC_INFO.tagline}`,
      `Google Rated ${CLINIC_INFO.googleRating.toFixed(1)} ★ (${CLINIC_INFO.googleReviewCount} Reviews)`,
      `Services: ${CLINIC_INFO.services.join(", ")}`,
      `Location: ${CLINIC_INFO.shortAddress}`,
      `For Appointments Call: ${CLINIC_INFO.phone}`,
      clinic ? `Hours: ${clinic.openingTime} – ${clinic.closingTime} (${CLINIC_INFO.opensLabel})` : CLINIC_INFO.opensLabel,
      `Posture Tip: Take a 1-minute stretch break every 45 minutes`,
    ];
    return items.join("   •   ");
  }, [data?.clinic]);

  return (
    <div
      onClick={enableAudioOnFirstInteraction}
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#061224] text-slate-100 select-none font-sans"
    >
      {/* Subtle branded ambient glow */}
      <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-[#c9a14a]/10 blur-[120px]" />
      <div className="pointer-events-none absolute -left-32 bottom-0 h-96 w-96 rounded-full bg-[#245089]/18 blur-[120px]" />

      {/* ── AUTO-CYCLE PROGRESS HAIRLINE ── */}
      {autoCycle && (
        <div
          key={viewMode}
          className="absolute inset-x-0 top-0 z-40 h-[3px] origin-left bg-gradient-to-r from-[#c9a14a] via-[#e5c67f] to-[#c9a14a]"
          style={{ animation: `tvShrink ${AUTO_ROTATE_MS}ms linear forwards` }}
        />
      )}

      {/* ── TOP HEADER ── */}
      <header className="relative z-10 flex h-[74px] shrink-0 items-center justify-between gap-4 border-b border-[#1c3358] bg-[#08172e]/95 px-6 backdrop-blur-md">
        {/* Brand */}
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-[8px] border border-[#e5c67f]/50 bg-white shadow-lg">
            <Image
              src="/brand/movement-hub-logo.jpg"
              alt="Movement Hub"
              fill
              className="object-contain p-0.5"
              priority
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-xl font-extrabold tracking-tight text-white xl:text-2xl">
                Movement Hub
              </h1>
              <span className="hidden rounded-[5px] border border-[#e5c67f]/35 bg-[#c9a14a]/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#e5c67f] sm:inline-block">
                LIVE DISPLAY
              </span>
              {data?.clinic.isClinicOpen === false && (
                <span className="rounded-[5px] border border-rose-500/40 bg-rose-950/70 px-2 py-0.5 text-[10px] font-bold tracking-wider text-rose-300">
                  CLOSED
                </span>
              )}
            </div>
            <p className="truncate text-xs font-medium text-slate-300/75">
              {CLINIC_INFO.tagline} · ★ {CLINIC_INFO.googleRating.toFixed(1)} ({CLINIC_INFO.googleReviewCount})
            </p>
          </div>
        </div>

        {/* View Mode Switcher */}
        <div className="hidden items-center gap-1 rounded-[8px] border border-[#1c3358] bg-[#050f20] p-1 md:flex">
          <button
            type="button"
            onClick={() => changeViewMode("doctors")}
            className={clsx(
              "flex cursor-pointer items-center gap-2 rounded-[6px] px-3.5 py-1.5 text-xs font-bold transition",
              viewMode === "doctors"
                ? "bg-emerald-600 text-white shadow-md"
                : "text-slate-300/80 hover:bg-[#0d2140] hover:text-white",
            )}
          >
            <Stethoscope size={14} />
            <span>Doctors &amp; Slots</span>
            {summary?.freeNowCount !== undefined && (
              <span
                className={clsx(
                  "rounded-[4px] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums",
                  viewMode === "doctors"
                    ? "bg-emerald-950/80 text-emerald-200"
                    : "bg-[#11274a] text-emerald-300",
                )}
              >
                {summary.freeNowCount} Free
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => changeViewMode("split")}
            className={clsx(
              "flex cursor-pointer items-center gap-2 rounded-[6px] px-3.5 py-1.5 text-xs font-bold transition",
              viewMode === "split"
                ? "bg-[#1d457c] text-white shadow-md"
                : "text-slate-300/80 hover:bg-[#0d2140] hover:text-white",
            )}
          >
            <Layers size={14} />
            <span>Split</span>
          </button>

          <button
            type="button"
            onClick={() => changeViewMode("queue")}
            className={clsx(
              "flex cursor-pointer items-center gap-2 rounded-[6px] px-3.5 py-1.5 text-xs font-bold transition",
              viewMode === "queue"
                ? "bg-[#c9a14a] text-[#071a33] shadow-md"
                : "text-slate-300/80 hover:bg-[#0d2140] hover:text-white",
            )}
          >
            <Clock size={14} />
            <span>Queue</span>
            {data?.nowInSession?.length ? (
              <span
                className={clsx(
                  "rounded-[4px] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums",
                  viewMode === "queue"
                    ? "bg-[#071a33]/20 text-[#071a33]"
                    : "bg-[#11274a] text-[#e5c67f]",
                )}
              >
                {data.nowInSession.length}
              </span>
            ) : null}
          </button>
        </div>

        {/* Clock & TV Controls */}
        <div className="flex shrink-0 items-center gap-4">
          <div className="text-right">
            <div className="font-mono text-2xl font-extrabold leading-none tracking-wide text-white tabular-nums xl:text-3xl">
              {clock || "--:--:--"}
            </div>
            <div className="mt-1 text-[11px] font-medium text-[#e5c67f]/85">{dateStr}</div>
          </div>

          <div className="flex items-center gap-1.5 border-l border-[#1c3358] pl-4">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleAutoCycle();
              }}
              title="Auto-rotate views every 25s (key: A)"
              className={clsx(
                "flex cursor-pointer items-center gap-1 rounded-[6px] border px-2.5 py-1.5 text-[11px] font-bold transition",
                autoCycle
                  ? "border-[#e5c67f]/50 bg-[#c9a14a]/20 text-[#e5c67f]"
                  : "border-[#1c3358] bg-[#0b1d38] text-slate-300 hover:text-white",
              )}
            >
              {autoCycle ? <Pause size={13} /> : <Play size={13} />}
              <span className="hidden lg:inline">Auto</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                cycleSoundMode();
              }}
              title="Cycle sound: Voice + Chime / Chime / Muted (key: M)"
              className={clsx(
                "flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-2.5 py-1.5 text-[11px] font-bold transition",
                soundMode === "off"
                  ? "animate-pulse border-amber-500/50 bg-amber-950/60 text-amber-200"
                  : "border-emerald-500/50 bg-emerald-950/80 text-emerald-300",
              )}
            >
              {soundMode === "off" ? <VolumeX size={14} /> : <Volume2 size={14} />}
              <span className="hidden lg:inline">
                {soundMode === "voice" ? "Voice + Chime" : soundMode === "chime" ? "Chime On" : "Enable Sound"}
              </span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFullscreen();
              }}
              className="cursor-pointer rounded-[6px] border border-[#1c3358] bg-[#0b1d38] p-1.5 text-slate-300 transition hover:text-white"
              title="Toggle Fullscreen (key: F)"
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </div>
        </div>
      </header>

      {/* ── OFFLINE WARNING BANNER ── */}
      {isError && (
        <div className="relative z-20 flex items-center justify-center gap-2 border-b border-amber-500/40 bg-amber-950/90 px-4 py-1.5 text-xs font-semibold text-amber-200">
          <WifiOff size={14} />
          <span>Connection interrupted — showing last synced clinic board. Retrying automatically…</span>
        </div>
      )}

      {/* ── CALL-OUT FLASH OVERLAY (Crisp clinic design + countdown bar) ── */}
      {callout && (
        <div
          key={callout.key}
          className="tv-call-in absolute inset-x-8 top-24 z-50 overflow-hidden rounded-[12px] border-2 border-[#e5c67f] bg-gradient-to-r from-[#071a33] via-[#0f2c56] to-[#071a33] shadow-[0_24px_80px_rgba(0,0,0,0.65)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 px-8 py-6">
            <div className="flex items-center gap-5">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[10px] bg-[#c9a14a] text-[#071a33] shadow-lg">
                <Bell size={34} strokeWidth={2.5} />
              </div>
              <div>
                <div className="flex items-center gap-2 text-xs font-black tracking-[0.18em] text-[#e5c67f] uppercase">
                  <span className="h-2.5 w-2.5 animate-ping rounded-full bg-emerald-400" />
                  Now Calling · {callout.roomOrBay}
                </div>
                <div className="mt-1 text-3xl font-black tracking-tight text-white xl:text-5xl">
                  {callout.patientName}{" "}
                  <span className="mx-2 font-normal text-[#e5c67f]">→</span>{" "}
                  <span className="text-[#f7e7ba]">{callout.therapistName}</span>
                </div>
              </div>
            </div>
            <div className="rounded-[8px] border border-[#e5c67f]/50 bg-[#c9a14a]/20 px-6 py-3 text-center">
              <div className="text-[11px] font-bold tracking-widest text-[#e5c67f] uppercase">Please Proceed</div>
              <div className="text-2xl font-black text-white">{callout.roomOrBay}</div>
            </div>
          </div>
          <div
            className="h-1.5 w-full origin-left bg-gradient-to-r from-[#c9a14a] via-[#f7e7ba] to-[#c9a14a]"
            style={{ animation: `tvShrink ${CALLOUT_MS}ms linear forwards` }}
          />
        </div>
      )}

      {/* ── LIVE SUMMARY KPI BAR ── */}
      <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#1c3358]/80 bg-[#0a1c38]/90 px-6 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-4 lg:gap-6">
          <KpiChip
            icon={<Stethoscope size={15} className="text-sky-300" />}
            label="On Duty"
            value={`${summary?.onDutyCount ?? therapists.filter((t) => !t.isOnLeave).length} / ${summary?.totalPhysios ?? therapists.length}`}
            tone="text-white"
          />
          <Divider />
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            <span className="text-slate-300/80">Free Now:</span>
            <span className="text-sm font-extrabold text-emerald-300 tabular-nums">
              {summary?.freeNowCount ?? 0} Ready
            </span>
          </div>
          <Divider />
          <KpiChip
            dot="bg-blue-400"
            label="In Session"
            value={String(summary?.inSessionCount ?? 0)}
            tone="text-blue-200"
          />
          <Divider />
          <KpiChip
            dot="bg-amber-400"
            label="Waiting"
            value={String(summary?.checkedInCount ?? 0)}
            tone="text-amber-200"
          />
          <Divider />
          <KpiChip
            icon={<CalendarDays size={15} className="text-[#e5c67f]" />}
            label="Open Slots Today"
            value={String(summary?.totalFreeSlots ?? 0)}
            tone="text-[#f7e7ba]"
          />
          {summary?.completedToday ? (
            <>
              <Divider />
              <KpiChip
                icon={<CheckCircle2 size={14} className="text-emerald-400" />}
                label="Seen Today"
                value={String(summary.completedToday)}
                tone="text-emerald-200"
              />
            </>
          ) : null}
        </div>

        <div className="flex items-center gap-3 text-[11px] font-medium text-slate-300/80">
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <Phone size={12} className="text-[#e5c67f]" />
            {data?.clinic.phone ?? CLINIC_INFO.phone}
          </span>
          <span
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-[5px] px-2 py-0.5 font-mono text-[10px] font-bold",
              isError ? "bg-amber-950/70 text-amber-300" : "bg-emerald-950/70 text-emerald-300",
            )}
          >
            {isError ? <WifiOff size={11} /> : <Wifi size={11} />}
            {isError ? "RETRYING" : isLoading ? "SYNCING" : `LIVE · ${secondsAgo}s`}
          </span>
        </div>
      </div>

      {/* ── MAIN CONTENT AREA ── */}
      <main className="relative z-10 grid flex-1 min-h-0 grid-cols-12 gap-5 overflow-hidden px-6 py-4">
        {/* VIEW 1: DOCTORS & ALL DAILY SLOTS (Zero truncation, Zero scroll cutoff) */}
        {viewMode === "doctors" && (
          <section className="col-span-12 flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
            {isLoading ? (
              <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="rounded-[12px] border border-[#1c3358] bg-[#0a1c38]/80 p-5 animate-pulse" />
                ))}
              </div>
            ) : therapists.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-[12px] border border-dashed border-[#1c3358] bg-[#0a1c38]/70 text-slate-400">
                <div className="text-center">
                  <Stethoscope className="mx-auto mb-3 text-slate-500" size={44} />
                  <p className="text-lg font-bold text-white">No active physiotherapists configured</p>
                  <p className="mt-1 text-xs text-slate-400">Add staff in the Movement Hub web portal.</p>
                </div>
              </div>
            ) : (
              <div className={clsx("grid flex-1 items-stretch gap-4", doctorGridClass)}>
                {therapists.map((physio) => (
                  <DoctorSlotCard key={physio.id} physio={physio} compact={false} />
                ))}
              </div>
            )}
          </section>
        )}

        {/* VIEW 2: SPLIT VIEW (Doctors Left + Now/Next & Real QR Right) */}
        {viewMode === "split" && (
          <>
            <section className="col-span-12 flex min-h-0 flex-col gap-3 overflow-y-auto pr-1 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[#1c3358] pb-2">
                <div className="flex items-center gap-2">
                  <Stethoscope className="text-emerald-400" size={18} />
                  <h2 className="text-sm font-extrabold tracking-wider text-white uppercase">
                    Physiotherapists &amp; Today&apos;s Slots
                  </h2>
                </div>
                <span className="font-mono text-xs font-bold text-emerald-300">
                  {summary?.freeNowCount ?? 0} Free Now
                </span>
              </div>
              <div className="space-y-3">
                {therapists.map((physio) => (
                  <DoctorSlotCard key={physio.id} physio={physio} compact />
                ))}
              </div>
            </section>

            <section className="col-span-12 flex min-h-0 flex-col gap-3.5 overflow-hidden lg:col-span-5">
              {/* Now in Session */}
              <div className="rounded-[12px] border border-[#1c3358] bg-[#0a1c38]/95 p-4 shadow-xl">
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 animate-ping rounded-full bg-emerald-400" />
                    <h3 className="text-xs font-extrabold tracking-wider text-white uppercase">Now in Session</h3>
                  </div>
                  <span className="rounded-[4px] bg-emerald-950/80 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
                    {data?.nowInSession.length ?? 0} Active
                  </span>
                </div>
                <div className="space-y-2">
                  {data?.nowInSession.length ? (
                    data.nowInSession.slice(0, 4).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-[8px] border border-emerald-500/30 bg-[#0d2545] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-white">{item.patientName}</div>
                          <div className="truncate text-xs text-[#e5c67f]">{item.therapistName}</div>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="rounded-[5px] bg-emerald-950 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
                            {item.roomOrBay}
                          </span>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-400">{item.time}</div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-3 text-center text-xs text-slate-400">No active sessions right now</div>
                  )}
                </div>
              </div>

              {/* Next Up */}
              <div className="flex flex-1 min-h-0 flex-col rounded-[12px] border border-[#1c3358] bg-[#0a1c38]/95 p-4 shadow-xl">
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-white uppercase">
                    <Clock size={14} className="text-[#e5c67f]" />
                    Next Up
                  </h3>
                  <span className="font-mono text-[11px] text-slate-400">{data?.nextUp.length ?? 0} in queue</span>
                </div>
                <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
                  {data?.nextUp.length ? (
                    data.nextUp.slice(0, 6).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-[7px] border border-[#162d52] bg-[#0d2240] px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono font-extrabold text-[#e5c67f]">{item.queueNo}.</span>
                          <span className="truncate font-bold text-white">{item.patientName}</span>
                          <span className="text-slate-400">→</span>
                          <span className="truncate text-slate-300">{item.therapistName}</span>
                          {item.status === "CHECKED_IN" && (
                            <span className="shrink-0 rounded-[4px] bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-300">
                              HERE
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-mono font-bold text-white tabular-nums">{item.time}</span>
                      </div>
                    ))
                  ) : (
                    <div className="py-5 text-center text-xs text-slate-400">Queue is clear — walk-ins welcome</div>
                  )}
                </div>
              </div>

              {/* Compact Real QR Strip */}
              {qrInfo?.url && (
                <div className="flex items-center gap-3.5 rounded-[12px] border border-[#e5c67f]/35 bg-gradient-to-r from-[#0b1f3c] to-[#112a4f] p-3">
                  <div className="shrink-0 rounded-[8px] bg-white p-1.5 shadow">
                    <TvQr value={qrInfo.url} size={64} alt={qrInfo.label} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] font-extrabold tracking-widest text-[#e5c67f] uppercase">
                      Scan with your phone
                    </div>
                    <div className="truncate text-sm font-bold text-white">{qrInfo.label}</div>
                    <div className="text-[11px] text-slate-300/80">Help others find Movement Hub!</div>
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {/* VIEW 3: QUEUE BOARD + ROTATING ANNOUNCEMENT & REAL QR SLIDE */}
        {viewMode === "queue" && (
          <>
            <section className="col-span-12 flex min-h-0 flex-col gap-4 lg:col-span-8">
              {/* NOW IN SESSION */}
              <div className="rounded-[12px] border border-[#1c3358] bg-[#0a1c38]/95 p-5 shadow-xl">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="h-3 w-3 animate-ping rounded-full bg-emerald-400" />
                    <h2 className="text-base font-black tracking-wider text-white uppercase">Now in Session</h2>
                  </div>
                  <span className="rounded-[5px] bg-emerald-950/80 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-300">
                    {data?.nowInSession.length ?? 0} Active
                  </span>
                </div>
                {data?.nowInSession.length ? (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {data.nowInSession.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-[10px] border border-emerald-500/35 bg-gradient-to-br from-[#0e2747] to-[#0a1e38] p-4 shadow"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-2xl font-extrabold text-white">{item.patientName}</div>
                          <div className="mt-0.5 truncate text-sm font-semibold text-[#e5c67f]">
                            {item.therapistName}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="rounded-[6px] border border-emerald-500/40 bg-emerald-950 px-3 py-1 text-xs font-extrabold text-emerald-300">
                            {item.roomOrBay}
                          </span>
                          <div className="mt-1 font-mono text-xs text-slate-300/80">
                            {item.time}
                            {item.endsAt ? ` – ${item.endsAt}` : ""}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-[10px] border border-dashed border-[#1c3358] py-8 text-center text-sm text-slate-400">
                    No active sessions right now — physiotherapists may be ready for walk-ins.
                  </div>
                )}
              </div>

              {/* NEXT UP */}
              <div className="flex flex-1 min-h-0 flex-col rounded-[12px] border border-[#1c3358] bg-[#0a1c38]/95 p-5 shadow-xl">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-black tracking-wider text-white uppercase">
                    <Clock size={18} className="text-[#e5c67f]" />
                    Next Up
                  </h2>
                  <span className="font-mono text-xs text-slate-300/80">{data?.nextUp.length ?? 0} in queue</span>
                </div>
                <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                  {data?.nextUp.length ? (
                    data.nextUp.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-[8px] border border-[#162d52] bg-[#0d2240] px-4 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[#c9a14a]/20 font-mono text-sm font-black text-[#e5c67f]">
                            {item.queueNo}
                          </span>
                          <span className="truncate text-lg font-bold text-white">{item.patientName}</span>
                          <span className="text-[#e5c67f]">→</span>
                          <span className="truncate text-base text-slate-300">{item.therapistName}</span>
                          {item.status === "CHECKED_IN" && (
                            <span className="shrink-0 rounded-[4px] border border-amber-500/40 bg-amber-500/20 px-2 py-0.5 text-[10px] font-extrabold text-amber-300">
                              CHECKED IN
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-base font-extrabold text-white tabular-nums">
                          {item.time}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="py-10 text-center text-sm text-slate-400">
                      Queue is currently clear. Ask reception for an immediate slot!
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Right Panel: Rotating Announcement + Real Scannable QR */}
            <aside className="col-span-12 flex flex-col justify-between overflow-hidden rounded-[12px] border border-[#e5c67f]/35 bg-gradient-to-b from-[#0b1f3c] via-[#091a33] to-[#071428] p-6 shadow-xl lg:col-span-4">
              {currentSlide && (
                <div className="flex h-full flex-col justify-between">
                  <div>
                    <span className="inline-block rounded-[5px] border border-[#e5c67f]/40 bg-[#c9a14a]/15 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.14em] text-[#e5c67f] uppercase">
                      {currentSlide.tag}
                    </span>
                    <h3 className="mt-4 text-3xl font-extrabold leading-tight text-white">
                      {currentSlide.title}
                    </h3>
                    <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-slate-200/90">
                      {currentSlide.body}
                    </p>
                    {currentSlide.subtitle && (
                      <p className="mt-3 text-xs font-semibold text-[#e5c67f]">{currentSlide.subtitle}</p>
                    )}
                  </div>

                  {currentSlide.qrUrl && (
                    <div className="mt-5 flex flex-col items-center rounded-[12px] bg-white p-4 text-[#0c2344] shadow-2xl">
                      <TvQr value={currentSlide.qrUrl} size={172} alt={currentSlide.qrLabel ?? "Scan QR"} />
                      <span className="mt-2.5 text-center text-xs font-extrabold tracking-wide uppercase">
                        {currentSlide.qrLabel ?? "Scan with Phone Camera"}
                      </span>
                    </div>
                  )}

                  {/* Slide dots */}
                  {data?.slides && data.slides.length > 1 && (
                    <div className="mt-4 flex items-center justify-center gap-1.5">
                      {data.slides.map((sl, idx) => (
                        <button
                          key={sl.id}
                          type="button"
                          onClick={() => setSlideIndex(idx)}
                          aria-label={`Show slide ${idx + 1}`}
                          className={clsx(
                            "h-1.5 cursor-pointer rounded-full transition-all",
                            idx === slideIndex % data.slides.length
                              ? "w-7 bg-[#e5c67f]"
                              : "w-1.5 bg-slate-600 hover:bg-slate-400",
                          )}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </aside>
          </>
        )}
      </main>

      {/* ── BOTTOM TICKER BAR ── */}
      <footer className="relative z-10 flex h-9 shrink-0 items-center justify-between gap-4 border-t border-[#1c3358] bg-[#050f20] px-4 text-xs">
        <span className="shrink-0 rounded-[4px] bg-[#c9a14a] px-2 py-0.5 text-[10px] font-black tracking-wider text-[#071a33] uppercase">
          Movement Hub
        </span>
        <div className="relative flex-1 overflow-hidden">
          <div className="tv-marquee gap-10 whitespace-nowrap font-medium text-slate-300">
            <span>{tickerText}</span>
            <span aria-hidden>{tickerText}</span>
          </div>
        </div>
        <span className="hidden shrink-0 font-mono text-[10px] text-slate-500 xl:inline">
          1-3 Views · A Auto · M Sound · F Fullscreen
        </span>
      </footer>
    </div>
  );
}

/* ── Reusable TV Sub-Components ── */

function Divider() {
  return <div className="hidden h-4 w-px bg-[#1c3358] sm:block" />;
}

function KpiChip({
  icon,
  dot,
  label,
  value,
  tone,
}: {
  icon?: React.ReactNode;
  dot?: string;
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {icon}
      {dot && <span className={clsx("h-2.5 w-2.5 rounded-full", dot)} />}
      <span className="text-slate-300/80">{label}:</span>
      <span className={clsx("text-sm font-extrabold tabular-nums", tone)}>{value}</span>
    </div>
  );
}

function DoctorSlotCard({ physio, compact }: { physio: TherapistItem; compact: boolean }) {
  const slots = physio.allSlots ?? [];
  const percent = physio.utilizationPercent ?? 0;

  return (
    <div
      className={clsx(
        "relative flex flex-col overflow-hidden rounded-[12px] border shadow-xl transition-all",
        compact ? "p-3.5" : "p-5",
        physio.isFreeNow
          ? "border-emerald-500/55 bg-gradient-to-b from-[#0b2638] to-[#08192e]"
          : physio.isOnLeave
          ? "border-[#1c3358]/60 bg-[#081427]/80 opacity-75"
          : "border-[#1c3358] bg-gradient-to-b from-[#0c2040] to-[#091830]",
      )}
    >
      {/* Top accent bar */}
      <span
        aria-hidden
        className="absolute inset-x-0 top-0 h-[3px]"
        style={{
          background: physio.isOnLeave ? "#475569" : physio.isFreeNow ? "#10b981" : physio.colorTag || "#3b82f6",
        }}
      />

      {/* Header */}
      <div className={clsx("flex items-start justify-between gap-3 border-b border-[#1c3358]/80", compact ? "pb-2.5" : "pb-3.5")}>
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={clsx(
              "flex shrink-0 items-center justify-center rounded-[10px] font-black text-white shadow-md",
              compact ? "h-10 w-10 text-base" : "h-14 w-14 text-2xl",
            )}
            style={{ backgroundColor: physio.isOnLeave ? "#334155" : physio.colorTag || "#173b69" }}
          >
            {physio.name.replace(/^(Dr\.?|Dr\s+)/i, "").trim().charAt(0) || "P"}
          </div>
          <div className="min-w-0">
            <h2 className={clsx("truncate font-extrabold tracking-tight text-white", compact ? "text-base" : "text-xl xl:text-2xl")}>
              {physio.name}
            </h2>
            <p className="truncate text-xs font-medium text-slate-300/80">
              {physio.qualification}
              {physio.experienceYears > 0 ? ` · ${physio.experienceYears}+ yrs exp` : ""}
            </p>
          </div>
        </div>

        {/* Status Pill */}
        {physio.isOnLeave ? (
          <span className="shrink-0 rounded-[6px] border border-slate-600/60 bg-slate-800/80 px-2.5 py-1 text-[11px] font-extrabold text-slate-300">
            ON LEAVE
          </span>
        ) : physio.isFreeNow ? (
          <span className="flex shrink-0 items-center gap-1.5 rounded-[6px] border border-emerald-400/60 bg-emerald-950/90 px-3 py-1 text-[11px] font-black text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.22)]">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            FREE NOW
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5 rounded-[6px] border border-blue-400/50 bg-blue-950/90 px-3 py-1 text-[11px] font-extrabold text-blue-200">
            <span className="h-2 w-2 rounded-full bg-blue-400" />
            IN SESSION
          </span>
        )}
      </div>

      {/* Specializations (full view) */}
      {!compact && physio.specializations?.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {physio.specializations.map((spec) => (
            <span
              key={spec}
              className="rounded-[5px] border border-[#233d68] bg-[#102546] px-2 py-0.5 text-[11px] font-semibold text-slate-200"
            >
              {spec}
            </span>
          ))}
        </div>
      )}

      {/* Current status + Next Free Slot highlight */}
      <div className={clsx("flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#1a3154] bg-[#061326]/90 px-3 text-xs", compact ? "mt-2.5 py-1.5" : "mt-3 py-2.5")}>
        {physio.isFreeNow ? (
          <span className="flex items-center gap-1.5 font-bold text-emerald-300">
            <CheckCircle2 size={14} />
            Ready for walk-in
          </span>
        ) : physio.currentSession ? (
          <span className="text-slate-200">
            In <strong className="text-[#e5c67f]">{physio.currentSession.roomOrBay}</strong> · Free ~{physio.currentSession.endsAt}
          </span>
        ) : physio.isOnLeave ? (
          <span className="text-slate-400">Not taking appointments today</span>
        ) : (
          <span className="text-slate-300">On schedule today</span>
        )}

        {!physio.isOnLeave && physio.nextFreeSlot && (
          <span className="rounded-[5px] border border-[#e5c67f]/40 bg-[#c9a14a]/15 px-2 py-0.5 font-mono text-[11px] font-extrabold text-[#f7e7ba]">
            NEXT FREE: {physio.nextFreeSlot}
          </span>
        )}
      </div>

      {/* Capacity bar */}
      {!physio.isOnLeave && slots.length > 0 && (
        <div className="mt-2.5 flex items-center gap-2.5 text-[11px]">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#13294a]">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${percent}%`,
                background: percent >= 80 ? "#e5c67f" : "#10b981",
              }}
            />
          </div>
          <span className="shrink-0 font-mono text-[10px] font-bold text-slate-300 tabular-nums">
            {percent}% Booked
          </span>
        </div>
      )}

      {/* ALL SLOTS HEADER + LEGEND */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wider text-slate-200 uppercase">
          <Clock size={12} className="text-[#e5c67f]" />
          All Slots ({slots.length})
        </span>
        <div className="flex items-center gap-2.5 font-mono text-[10.5px] font-bold">
          <span className="flex items-center gap-1 text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            {physio.freeSlotsCount} Free
          </span>
          <span className="flex items-center gap-1 text-blue-300">
            <span className="h-2 w-2 rounded-full bg-blue-400" />
            {physio.bookedSlotsCount ?? 0} Booked
          </span>
          <span className="flex items-center gap-1 text-slate-400">
            <span className="h-2 w-2 rounded-full bg-slate-500" />
            {physio.blockedSlotsCount ?? 0} Blocked
          </span>
        </div>
      </div>

      {/* ALL SLOTS GRID — every slot shown clearly, zero "+7 more", zero clipped scrollbar */}
      {slots.length > 0 ? (
        <div
          className={clsx(
            "mt-2 grid gap-1.5",
            compact ? "grid-cols-4 sm:grid-cols-6 xl:grid-cols-8" : "grid-cols-4 sm:grid-cols-5 2xl:grid-cols-6",
          )}
        >
          {slots.map((slot) => {
            if (slot.status === "AVAILABLE") {
              return (
                <div
                  key={slot.id}
                  className={clsx(
                    "flex items-center justify-center gap-1 rounded-[6px] border py-1.5 font-mono font-bold tabular-nums",
                    compact ? "px-1.5 text-[11px]" : "px-2 text-xs xl:text-[13px]",
                    slot.isPast
                      ? "border-[#1a2e4d] bg-[#0a182e]/60 text-slate-500"
                      : "border-emerald-400/60 bg-emerald-950/90 text-emerald-200 shadow-sm",
                  )}
                >
                  <span className={clsx("h-1.5 w-1.5 shrink-0 rounded-full", slot.isPast ? "bg-slate-600" : "bg-emerald-400")} />
                  {slot.time}
                </div>
              );
            }
            if (slot.status === "BOOKED") {
              return (
                <div
                  key={slot.id}
                  className={clsx(
                    "flex items-center justify-center gap-1 rounded-[6px] border border-blue-500/35 bg-blue-950/45 py-1.5 font-mono font-medium text-blue-300/80 line-through decoration-blue-400/60 tabular-nums",
                    compact ? "px-1.5 text-[11px]" : "px-2 text-xs xl:text-[13px]",
                  )}
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400/80" />
                  {slot.time}
                </div>
              );
            }
            return (
              <div
                key={slot.id}
                className={clsx(
                  "flex items-center justify-center gap-1 rounded-[6px] border border-dashed border-slate-700 bg-slate-900/70 py-1.5 font-mono font-medium text-slate-500 line-through tabular-nums",
                  compact ? "px-1.5 text-[11px]" : "px-2 text-xs xl:text-[13px]",
                )}
              >
                {slot.time}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mt-2 rounded-[8px] border border-dashed border-[#1c3358] bg-[#061326]/60 py-5 text-center text-xs font-medium text-slate-400">
          {physio.isOnLeave ? "On leave today" : "No slots configured for today"}
        </div>
      )}
    </div>
  );
}
