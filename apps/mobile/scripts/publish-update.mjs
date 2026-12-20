#!/usr/bin/env node
/**
 * Publish an over-the-air update to the staff phones (EAS Update, channel "production"), then, when a Sentry token is
 * available, upload the update's source maps so crash reports from it show real file names and lines.
 *
 *   npm run update -- --message "What changed"
 *
 * The Sentry token and slugs come from the environment or from .env.local (git-ignored):
 *   SENTRY_AUTH_TOKEN=…  SENTRY_ORG=…  SENTRY_PROJECT=…
 * Without a token the update is still published; only the source-map upload is skipped.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";

/** cmd.exe joins arguments with spaces, so quote any argument that has spaces or quotes (e.g. the message). */
const quote = (a) => (process.platform === "win32" && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
const run = (cmd, args, env = process.env) =>
  spawnSync(cmd, args.map(quote), { stdio: "inherit", shell: process.platform === "win32", env }).status ?? 1;

// The API address must be in the bundle. With --environment, EAS ignores .env, and the EAS "production" environment
// has no variables, so the app fell back to the dev address (10.0.2.2) and no phone could connect (2026-12-21).
// Read it from .env and pass it explicitly; refuse to publish without it.
const dotenv = {};
if (fs.existsSync(".env")) {
  for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(EXPO_PUBLIC_[A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m) dotenv[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const publishEnv = { ...process.env, ...dotenv, ...(process.env.EXPO_PUBLIC_API_URL ? { EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL } : {}) };
if (!/^https:\/\//.test(publishEnv.EXPO_PUBLIC_API_URL ?? "")) {
  console.error("[update] EXPO_PUBLIC_API_URL is missing or not https (set it in apps/mobile/.env). Not publishing.");
  process.exit(1);
}
console.log(`[update] API: ${publishEnv.EXPO_PUBLIC_API_URL}`);

const published = run("eas", ["update", "--channel", "production", "--platform", "android", ...process.argv.slice(2)], publishEnv);
if (published !== 0) process.exit(published);

// Last check: the bundle that was just published must contain the production API address.
const jsDir = "dist/_expo/static/js/android";
const bundle = fs.existsSync(jsDir) ? fs.readdirSync(jsDir).map((f) => fs.readFileSync(`${jsDir}/${f}`, "latin1")).join("") : "";
if (!bundle.includes(publishEnv.EXPO_PUBLIC_API_URL)) {
  console.error(`[update] WARNING: the published bundle does not contain ${publishEnv.EXPO_PUBLIC_API_URL}. Phones may not connect: republish now.`);
  process.exit(1);
}

const fromFile = {};
if (fs.existsSync(".env.local")) {
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(SENTRY_[A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m) fromFile[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const env = { ...fromFile, ...process.env };
if (!env.SENTRY_AUTH_TOKEN) {
  console.log("[update] Published. No SENTRY_AUTH_TOKEN, so source maps were not uploaded to Sentry.");
  process.exit(0);
}
process.exit(run("npx", ["sentry-expo-upload-sourcemaps", "dist"], env));
