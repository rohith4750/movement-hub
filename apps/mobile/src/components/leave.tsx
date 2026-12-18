import { router } from "expo-router";
import { ListRow } from "@/components/form";
import { useLeaveRequests, type LeaveItem, type LeaveStatus } from "@/lib/queries";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_CODES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

/** "4 Jan" from "2027-01-04". */
export function dayMonth(d: string) {
  return `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
}

/** "4 – 6 Jan", "30 Jan – 2 Feb", "11 Jan · afternoon", "4 Jan". */
export function leaveDates(l: Pick<LeaveItem, "startDate" | "endDate" | "halfDay">) {
  if (l.halfDay) return `${dayMonth(l.startDate)} · ${l.halfDay === "AM" ? "morning" : "afternoon"}`;
  if (l.startDate === l.endDate) return dayMonth(l.startDate);
  if (l.startDate.slice(0, 7) === l.endDate.slice(0, 7)) return `${Number(l.startDate.slice(8, 10))} – ${dayMonth(l.endDate)}`;
  return `${dayMonth(l.startDate)} – ${dayMonth(l.endDate)}`;
}

/** "½ day", "1 day", "2.5 days". */
export function daysText(n: number) {
  if (n === 0.5) return "½ day";
  return `${n} day${n === 1 ? "" : "s"}`;
}

/** Badge colour key (theme statusColors) and words for each leave status. */
export const LEAVE_BADGE: Record<LeaveStatus, { key: string; text: string }> = {
  PENDING: { key: "PENDING", text: "Waiting" },
  APPROVED: { key: "COMPLETED", text: "Approved" },
  REJECTED: { key: "CANCELLED", text: "Not approved" },
  CANCELLED: { key: "DRAFT", text: "Withdrawn" },
};

/** Working days from `from` to `to` (inclusive), same rule as the API: no schedule at all = every day counts. */
export function countWorkingDays(from: string, to: string, workingDays: string[], halfDay: boolean) {
  const works = (d: string) => !workingDays.length || workingDays.includes(DAY_CODES[new Date(`${d}T12:00:00Z`).getUTCDay()]);
  if (halfDay) return works(from) ? 0.5 : 0;
  let n = 0;
  for (let t = Date.parse(`${from}T12:00:00Z`), end = Date.parse(`${to}T12:00:00Z`); t <= end; t += 86_400_000) {
    if (works(new Date(t).toISOString().slice(0, 10))) n++;
  }
  return n;
}

/** Admin home: shown only while leave requests are waiting. */
export function LeaveRequestsRow() {
  const q = useLeaveRequests();
  const n = q.data ? q.data.length : 0;
  if (!n) return null;
  return <ListRow icon="airplane-outline" title="Leave requests" subtitle={`${n} waiting for you`} onPress={() => router.push("/leave")} />;
}
