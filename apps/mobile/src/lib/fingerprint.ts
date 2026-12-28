import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Fingerprint sign-in. Each account's PIN is kept in the phone's secure store under a key that only opens after a
 * fingerprint (or face) check, so the fingerprint unlocks the saved PIN and the app signs in with it as usual. Nothing
 * new on the server. If a PIN is changed or reset, its saved copy fails once and that account's fingerprint turns off.
 *
 * One phone keeps ONE account (the user's choice, 2026-12-26: a phone belongs to one person). Saving another account
 * replaces it. The sign-in screen shows whose fingerprint it is.
 * Keys: LIST_KEY (plain JSON list of saved accounts, last used first), pinKey(id) (fingerprint-locked PIN),
 * WANT_KEY (plain JSON per account: "no" = declined, don't ask again; "yes" = turned on in My account, save at the
 * next PIN sign-in).
 */
const LIST_KEY = "mh.fpAccounts";
const WANT_KEY = "mh.fpWant2";
const LEGACY = ["mh.fpUser", "mh.fpWant"]; // first test version: one account only
const MAX = 1;
const pinKey = (id: string) => `mh.fpPin.${id}`;
const LOCKED = { requireAuthentication: true } as const;

const isWeb = Platform.OS === "web";

export type SavedAccount = { id: string; name: string };
type Want = Record<string, "yes" | "no">;

/** The phone has a fingerprint (or face) sensor with at least one finger enrolled. */
export function fingerprintSupported(): boolean {
  if (isWeb) return false;
  try {
    return SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}

async function read<T>(key: string, fallback: T): Promise<T> {
  if (isWeb) return fallback;
  try {
    const raw = await SecureStore.getItemAsync(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function write(key: string, value: unknown): Promise<void> {
  if (isWeb) return;
  try {
    await SecureStore.setItemAsync(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

async function dropPin(id: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(pinKey(id), LOCKED);
  } catch {
    /* ignore */
  }
}

/** Accounts whose fingerprint sign-in is saved on this phone, last used first. */
export async function savedAccounts(): Promise<SavedAccount[]> {
  if (isWeb) return [];
  for (const k of LEGACY) await SecureStore.deleteItemAsync(k).catch(() => {});
  await SecureStore.deleteItemAsync("mh.fpPin", LOCKED).catch(() => {});
  const list = await read<SavedAccount[]>(LIST_KEY, []);
  return Array.isArray(list) ? list.filter((a) => a && typeof a.id === "string") : [];
}

/** The person's answer to "use fingerprint?": "yes" (turned on in My account), "no" (declined) or null (not asked). */
export async function wantOf(userId: string): Promise<"yes" | "no" | null> {
  const want = await read<Want>(WANT_KEY, {});
  return want[userId] ?? null;
}

async function setWant(userId: string, value: "yes" | "no" | null): Promise<void> {
  const want = await read<Want>(WANT_KEY, {});
  if (value) want[userId] = value;
  else delete want[userId];
  await write(WANT_KEY, want);
}

/** Saves this account's PIN behind a fingerprint check (the phone shows its prompt). False if cancelled or failed. */
export async function saveFingerprint(pin: string, user: SavedAccount): Promise<boolean> {
  if (isWeb) return false;
  try {
    await SecureStore.setItemAsync(pinKey(user.id), pin, {
      ...LOCKED,
      authenticationPrompt: "Touch the sensor to turn on fingerprint sign-in",
    });
  } catch {
    return false;
  }
  const others = (await savedAccounts()).filter((a) => a.id !== user.id);
  const kept = others.slice(0, MAX - 1);
  for (const a of others.slice(MAX - 1)) await dropPin(a.id); // the phone keeps the MAX most recent accounts
  await write(LIST_KEY, [{ id: user.id, name: user.name }, ...kept]);
  await setWant(user.id, null);
  return true;
}

/** Asks for the fingerprint and returns this account's saved PIN; null if cancelled, failed or nothing is saved. */
export async function fingerprintPin(account: SavedAccount): Promise<string | null> {
  if (isWeb) return null;
  try {
    const pin = await SecureStore.getItemAsync(pinKey(account.id), { ...LOCKED, authenticationPrompt: `Sign in as ${account.name}` });
    if (!pin) {
      await forgetFingerprint(account.id); // the saved PIN is gone: show the PIN pad
      return null;
    }
    const list = await savedAccounts();
    await write(LIST_KEY, [account, ...list.filter((a) => a.id !== account.id)]); // last used goes first
    return pin;
  } catch (e) {
    // A new finger added on the phone invalidates the key: forget it so the next PIN sign-in can save it again.
    if (/invalidated|not found|could not be decrypted/i.test(String(e))) await forgetFingerprint(account.id);
    return null;
  }
}

/** Turns fingerprint sign-in off for one account. `declined` also stops the "use fingerprint?" question for it. */
export async function forgetFingerprint(userId: string, declined = false): Promise<void> {
  if (isWeb) return;
  await dropPin(userId);
  await write(LIST_KEY, (await savedAccounts()).filter((a) => a.id !== userId));
  await setWant(userId, declined ? "no" : null);
}

/** The switch in My account: on = save the fingerprint at this person's next PIN sign-in; off = forget it. */
export async function wantFingerprint(userId: string, on: boolean): Promise<void> {
  if (on) await setWant(userId, "yes");
  else await forgetFingerprint(userId, true);
}
