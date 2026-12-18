/**
 * Applies pending Prisma migrations before `next build`, on Vercel PRODUCTION deploys only.
 * Preview deploys and local builds skip it, so they never change the production database.
 * Force it elsewhere with MIGRATE_ON_BUILD=true.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const schema = path.resolve(here, "../../../packages/database/prisma/schema.prisma");
const isProd = process.env.VERCEL_ENV === "production";
const forced = process.env.MIGRATE_ON_BUILD === "true";

if (!isProd && !forced) {
  console.log(`[migrate] Skipped (VERCEL_ENV=${process.env.VERCEL_ENV ?? "local"}). Runs on production deploys only.`);
  process.exit(0);
}
if (!process.env.DATABASE_URL) {
  console.warn("[migrate] DATABASE_URL is not set — skipping migrations. Add it in Vercel → Settings → Environment Variables.");
  process.exit(0);
}

/**
 * Migrations need a direct connection, not Neon's pooler (PgBouncer): `migrate deploy` holds a session advisory lock,
 * which a pooled connection can't keep reliably, so the build timed out waiting for it. Use DIRECT_URL if set, else
 * the same Neon URL without "-pooler" in the host. The app itself keeps using the pooled DATABASE_URL.
 */
function directUrl(url) {
  if (process.env.DIRECT_URL) return process.env.DIRECT_URL;
  try {
    const u = new URL(url);
    if (u.hostname.includes("-pooler.")) u.hostname = u.hostname.replace("-pooler.", ".");
    u.searchParams.delete("pgbouncer");
    return u.toString();
  } catch {
    return url;
  }
}
const migrateUrl = directUrl(process.env.DATABASE_URL);
console.log(`[migrate] Applying pending migrations on ${new URL(migrateUrl).hostname}…`);
// Most deploys have nothing to apply. `migrate status` needs no lock, so check first and skip `deploy` (which takes one).
const status = spawnSync("npx", ["prisma", "migrate", "status", "--schema", schema], {
  encoding: "utf8",
  shell: process.platform === "win32",
  env: { ...process.env, DATABASE_URL: migrateUrl },
});
if (status.status === 0 && /up to date/i.test(status.stdout ?? "")) {
  console.log("[migrate] Database is up to date — nothing to apply.");
  process.exit(0);
}

const run = () =>
  spawnSync("npx", ["prisma", "migrate", "deploy", "--schema", schema], {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, DATABASE_URL: migrateUrl },
  });
let r = run();
if (r.status !== 0) {
  // A brief lock wait (e.g. two deploys at once) usually clears; try once more before failing the build.
  console.warn("[migrate] First attempt failed — retrying in 15 s…");
  await new Promise((done) => setTimeout(done, 15_000));
  r = run();
}
if (r.status !== 0) {
  console.error("[migrate] Migration failed — stopping the build so the new code doesn't go live against an old database.");
  process.exit(r.status ?? 1);
}
