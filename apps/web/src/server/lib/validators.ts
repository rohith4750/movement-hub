import { z } from "zod";

/**
 * Normalise a phone number to E.164 (+91XXXXXXXXXX). Any 10 digits are accepted — the first digit
 * is not restricted — and get the +91 prefix.
 * Accepts: "9876543210", "1234567890", "09876543210", "919876543210", "+91 98765 43210",
 * "+91-98765-43210", "(+91) 98765 43210", "0091 9876543210", international "+44 20 7946 0958".
 */
export function normalizePhone(input: string): string {
  let p = input.trim().replace(/[\s\-().]/g, "");
  if (p.startsWith("00")) p = `+${p.slice(2)}`;
  if (/^\d{10}$/.test(p)) return `+91${p}`; // any 10 digits
  if (/^0\d{10}$/.test(p)) return `+91${p.slice(1)}`; // leading 0
  if (/^91\d{10}$/.test(p)) return `+${p}`; // 91 without +
  return p;
}

export const PHONE_MESSAGE = "Enter a 10-digit mobile number, e.g. 9876543210 or +91 98765 43210";

export const phoneSchema = z
  .string({ required_error: "Phone number is required" })
  .trim()
  .min(1, "Phone number is required")
  .transform(normalizePhone)
  .pipe(z.string().regex(/^\+[1-9]\d{9,14}$/, PHONE_MESSAGE));

/** True when a login identifier looks like a phone number rather than an email. */
export const looksLikePhone = (s: string) => !s.includes("@") && /^[+\d\s\-().]{10,}$/.test(s.trim());

/** A visit's length in minutes, chosen when booking: 15 minutes to 4 hours, in steps of 15. */
export const visitMinutes = z.number().int().min(15).max(240).multipleOf(15).optional();

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm");
/**
 * A visit booked by its clinic time, From → To, picked on a clock. The server makes the physio's slot for exactly that
 * time (the physio doesn't have to open free time first). 15 minutes to 4 hours, between 6:00 AM and 9:00 PM.
 */
export const visitTime = z
  .object({ therapistId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), from: clock, to: clock })
  .refine((t) => t.from < t.to, { message: "To must be after From", path: ["to"] })
  .refine((t) => t.from >= "06:00" && t.to <= "21:00", { message: "Visits must be between 6:00 AM and 9:00 PM", path: ["from"] })
  .refine((t) => { const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3)); const d = m(t.to) - m(t.from); return d >= 15 && d <= 240; }, { message: "A visit is 15 minutes to 4 hours", path: ["to"] });
export type VisitTime = z.infer<typeof visitTime>;
