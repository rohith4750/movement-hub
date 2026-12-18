/**
 * Firebase Cloud Messaging (HTTP v1) sender with no extra dependency: the service-account key signs a short-lived
 * Google OAuth token (RS256 via node:crypto), and messages are POSTed to fcm.googleapis.com.
 * Configure with FCM_SERVICE_ACCOUNT_JSON (the whole key file as one line). Unset = push is skipped, never an error.
 */
import crypto from "node:crypto";
import { env } from "../config/env";

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

let account: ServiceAccount | null | undefined;
function getAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  account = null;
  if (!env.FCM_SERVICE_ACCOUNT_JSON) return account;
  try {
    const parsed = JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON) as ServiceAccount;
    if (parsed.project_id && parsed.client_email && parsed.private_key) account = { ...parsed, private_key: parsed.private_key.replace(/\\n/g, "\n") };
  } catch {
    console.warn("[fcm] FCM_SERVICE_ACCOUNT_JSON is not valid JSON; push notifications are off");
  }
  return account;
}

export const fcmEnabled = () => getAccount() !== null;

let cached: { token: string; expiresAt: number } | null = null;
async function accessToken(a: ServiceAccount): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: a.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(unsigned), a.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  if (!res.ok) throw new Error(`Google token ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return cached.token;
}

export type PushResult = "sent" | "dead" | "failed";

/** Send one message to one device. "dead" means FCM says the token is gone and should be deleted. */
export async function sendPush(token: string, message: { title: string; body: string; route?: string }): Promise<PushResult> {
  const a = getAccount();
  if (!a) return "failed";
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken(a)}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: message.title, body: message.body },
        data: message.route ? { route: message.route } : undefined,
        android: { priority: "HIGH", notification: { channel_id: "default", sound: "default" } },
      },
    }),
  });
  if (res.ok) return "sent";
  const text = await res.text();
  if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(text)) return "dead";
  console.warn(`[fcm] send failed ${res.status}: ${text.slice(0, 200)}`);
  return "failed";
}
