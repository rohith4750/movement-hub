/**
 * Form validation, the same way on every screen.
 *
 * A form builds a plain `errors` object (field -> message, or undefined when the field is fine) from its current
 * values, then hands it to `useValidation`. Fields mark themselves `required` (red asterisk) and show `err(key)`:
 *  - a field's message appears once the person has left it (`mark(key)` on blur) or has pressed the submit button;
 *  - messages the server sent back for a field (a duplicate mobile number, say) are passed as `server` and show too;
 *  - the submit button stays enabled and calls `attempt(save)`: with problems it shows every message instead of
 *    leaving a greyed-out button the person cannot explain.
 *
 *   const errors = { phone: phoneProblem(f.phone), city: f.line1 ? need(f.city, "City") : undefined };
 *   const v = useValidation(errors, fieldErrors(save.error));
 *   <Field label="Mobile number" required error={v.err("phone")}><Input invalid={!!v.err("phone")} onBlur={() => v.mark("phone")} /></Field>
 *   <FormProblem show={v.showSummary} />
 *   <Button title="Save" onPress={() => v.attempt(() => save.mutate())} />
 */
import { useState } from "react";

type Errors = Record<string, string | undefined>;

/** A text field that must not be empty (or only spaces). */
export const need = (value: string | null | undefined, what: string) => (value && value.trim() ? undefined : `${what} is required`);

/** A choice (select, patient, physio) that must have been made. */
export const choose = (value: string | null | undefined, what: string) => (value ? undefined : `Choose ${what}`);

/** Required text of at least `n` characters, matching the API's own minimum. */
export const minLen = (value: string, n: number, what: string) => {
  const t = value.trim();
  if (!t) return `${what} is required`;
  return t.length < n ? `${what} must be at least ${n} characters` : undefined;
};

/** Required mobile number: at least 10 digits once spaces and dashes are ignored. */
export const phoneProblem = (value: string, what = "Mobile number") => {
  const digits = value.replace(/\D/g, "");
  if (!digits) return `${what} is required`;
  return digits.length < 10 ? "Enter a valid 10-digit mobile number" : undefined;
};

/** Optional mobile number: only checked when something was typed. */
export const optionalPhoneProblem = (value: string) => (value.trim() ? phoneProblem(value) : undefined);

/** Optional email: only checked when something was typed. */
export const emailProblem = (value: string) => (value.trim() && !/^\S+@\S+\.\S+$/.test(value.trim()) ? "Enter a valid email address" : undefined);

/** Required email. */
export const requiredEmailProblem = (value: string) => need(value, "Email") ?? emailProblem(value);

/** Required 6-digit pincode. */
export const pincodeProblem = (value: string) => {
  const t = value.trim();
  if (!t) return "Pincode is required";
  return /^\d{6}$/.test(t) ? undefined : "Pincode must be 6 digits";
};

/** A whole number between `min` and `max` typed as text (empty counts as missing). */
export const wholeBetween = (value: string, min: number, max: number, what: string) => {
  const t = value.trim();
  if (!t) return `${what} is required`;
  const n = Number(t);
  return Number.isInteger(n) && n >= min && n <= max ? undefined : `${what} must be a whole number from ${min} to ${max}`;
};

/** A money or decimal amount typed as text: required, not negative (`min` 0) or above zero (`min` 0.01). */
export const amountProblem = (value: string, what: string, min = 0) => {
  const t = value.trim();
  if (!t) return `${what} is required`;
  const n = Number(t);
  if (!Number.isFinite(n)) return `${what} must be a number`;
  return n < min ? (min > 0 ? `${what} must be more than 0` : `${what} cannot be negative`) : undefined;
};

/** Both PIN boxes of a new-PIN form: 6 digits, and the confirmation must match. (Weak-PIN rules stay in admin-pin.) */
export const pinPairProblems = (pin: string, confirm: string): { pin?: string; confirm?: string } => ({
  pin: /^\d{6}$/.test(pin) ? undefined : pin ? "PIN must be exactly 6 digits" : "PIN is required",
  confirm: confirm ? (confirm === pin ? undefined : "The two PINs do not match") : "Confirm the PIN",
});

export function useValidation(errors: Errors, server?: Errors) {
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  // Precomputed, not read as `server?.[k]` inside the closure below: the React Compiler can turn an optional chain
  // inside a callback into an unguarded access.
  const fromServer: Errors = server ?? {};

  const mark = (key: string) => setTouched((t) => (t[key] ? t : { ...t, [key]: true }));
  /** The message to show under a field: its own check once touched or submitted, else what the server said. */
  const err = (key: string) => (submitted || touched[key] ? errors[key] : undefined) ?? fromServer[key];
  const invalid = Object.keys(errors).some((k) => !!errors[k]);

  return {
    err,
    mark,
    invalid,
    submitted,
    /** Forget which fields were touched and any failed attempt (a form that changes shape, like a step the person goes back to). */
    reset: () => {
      setSubmitted(false);
      setTouched({});
    },
    /** True after a failed attempt: show <FormProblem /> above the button. */
    showSummary: submitted && invalid,
    /** The submit button's handler: shows every problem, and only runs `go` when there are none. */
    attempt: (go: () => void) => {
      setSubmitted(true);
      if (!invalid) go();
    },
  };
}
