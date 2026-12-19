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

const published = run("eas", ["update", "--channel", "production", "--platform", "android", ...process.argv.slice(2)]);
if (published !== 0) process.exit(published);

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
