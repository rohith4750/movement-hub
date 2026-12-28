import { TIMEZONE_OFFSET_MINUTES } from "./config";

/**
 * Date formatting in clinic time (IST) without relying on Intl time-zone support,
 * so it behaves identically on every Android/iOS version and on the phone's own time zone.
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A Date whose UTC fields equal clinic local time. */
function clinic(v: string | Date) {
  const d = typeof v === "string" ? new Date(v) : v;
  return new Date(d.getTime() + TIMEZONE_OFFSET_MINUTES * 60_000);
}

export const date = (v?: string | Date | null) => {
  if (!v) return "—";
  const c = clinic(v);
  return `${String(c.getUTCDate()).padStart(2, "0")} ${MONTHS[c.getUTCMonth()]} ${c.getUTCFullYear()}`;
};

/** "4 Nov", or "4 Nov 2025" when it isn't this year: for tight list rows where the full date would be cut off. */
export const shortDate = (v?: string | Date | null) => {
  if (!v) return "—";
  const c = clinic(v);
  const base = `${c.getUTCDate()} ${MONTHS[c.getUTCMonth()]}`;
  const year = c.getUTCFullYear();
  return year === clinic(new Date()).getUTCFullYear() ? base : `${base} ${year}`;
};

export const time = (v?: string | Date | null) => {
  if (!v) return "—";
  const c = clinic(v);
  const h = c.getUTCHours();
  const m = String(c.getUTCMinutes()).padStart(2, "0");
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "AM" : "PM"}`;
};

export const dateTime = (v?: string | Date | null) => (v ? `${date(v)}, ${time(v)}` : "—");

/** Clinic-time HH:mm of an instant (matches the API's "usual time" values). */
export const hhmm = (v: string | Date) => clinic(v).toISOString().slice(11, 16);

/** Clinic-time YYYY-MM-DD of an instant. */
export const clinicDay = (v: string | Date) => clinic(v).toISOString().slice(0, 10);

/** Clinic-time hour (0–23) of an instant. */
export const clinicHour = (v: string | Date) => clinic(v).getUTCHours();

/** "14:30" → "2:30 PM". */
export const clock = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

export const weekday = (v: string | Date) => DAYS[clinic(v).getUTCDay()];

/** Today's clinic date as YYYY-MM-DD. */
export const today = () => clinic(new Date()).toISOString().slice(0, 10);

export const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/** Parts of a YYYY-MM-DD for date chips. */
export const dayParts = (d: string) => {
  const x = new Date(`${d}T12:00:00Z`);
  return { weekday: DAYS[x.getUTCDay()], day: x.getUTCDate(), month: MONTHS[x.getUTCMonth()] };
};

export const inr = (v: unknown) => {
  const n = Number(v ?? 0);
  const [int, dec] = Math.abs(n).toFixed(2).split(".");
  // Indian digit grouping: 12,34,567
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  const grouped = rest ? `${rest},${last3}` : last3;
  return `${n < 0 ? "-" : ""}₹${grouped}${dec === "00" ? "" : `.${dec}`}`;
};

export const fullName = (p?: { firstName?: string; lastName?: string | null } | null) => (p ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() : "—");

/** "IN_PROGRESS" → "In progress". The founders' role SUPER_ADMIN is called "MH Admin" in the app. */
export const label = (s?: string | null) => (s === "SUPER_ADMIN" ? "MH Admin" : s ? s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "—");

export const greeting = () => {
  const h = clinic(new Date()).getUTCHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

/** Friendly first name for greetings: skips titles ("Dr.") and leading initials ("M NAVEEN" → "Naveen", "A.Chandana" → "Chandana"). */
export const greetName = (name?: string | null) => {
  if (!name) return "";
  const parts = name.replace(/\./g, " ").trim().split(/\s+/).filter(Boolean);
  const picked = parts.find((p) => p.length > 1 && !/^(dr|mr|mrs|ms)$/i.test(p)) ?? parts[0] ?? "";
  return picked.charAt(0).toUpperCase() + picked.slice(1).toLowerCase();
};

/** Age in whole years from a date of birth (null if unknown). */
export const ageYears = (dob?: string | null) => ageFrom(dob);

/** Age in whole years from a date of birth, by calendar (null if unknown). */
export const ageFrom = (dob?: string | null): number | null => {
  if (!dob) return null;
  const t = today();
  const d = dob.slice(0, 10);
  let years = Number(t.slice(0, 4)) - Number(d.slice(0, 4));
  if (t.slice(5) < d.slice(5)) years -= 1;
  return years >= 0 ? years : null;
};

/** Approximate date of birth for an age typed in years: today's month/day, N years back. */
export const dobFromAge = (years: number) => {
  const t = today();
  const y = Number(t.slice(0, 4)) - years;
  const md = t.slice(5) === "02-29" ? "02-28" : t.slice(5);
  return `${String(y).padStart(4, "0")}-${md}`;
};

/** One line for an address. New addresses are a single free-text block, so city, state and pincode may be empty. */
export const addressLine = (a: { line1: string; line2?: string | null; landmark?: string | null; city?: string | null; pincode?: string | null }) =>
  [a.line1, a.line2, a.landmark ? `near ${a.landmark}` : null, [a.city, a.pincode].filter((x) => x?.trim()).join(" ")]
    .map((x) => x?.trim())
    .filter(Boolean)
    .join(", ");
