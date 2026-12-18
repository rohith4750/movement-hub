/**
 * Emergency reset of a staff member's mobile-app PIN, for when nobody can sign in to do it from More → Staff.
 * Writes the same fields the app does (bcrypt hash + secret-keyed lookup) and clears any lockout.
 *
 * Needs the SAME secrets as the server you are fixing (copy them from Vercel → Settings → Environment Variables):
 *   DATABASE_URL        the production database
 *   PIN_LOOKUP_SECRET   or PIN sign-in will not find the user
 *   JWT_REFRESH_SECRET  optional, only used to check that no one else already uses the new PIN under an old key
 *
 * Usage (PowerShell, from apps/web):
 *   $env:DATABASE_URL="..."; $env:PIN_LOOKUP_SECRET="..."
 *   node scripts/reset-pin.mjs                      # shows which database it is talking to and lists admins (no changes)
 *   $env:NEW_PIN="481729"; $env:CONFIRM_DB_HOST="<host it printed>"; node scripts/reset-pin.mjs +919876543210
 *   ... node scripts/reset-pin.mjs --create "Clinic Admin" 9876543210 ADMIN      # new admin account with NEW_PIN
 *   Remove-Item Env:NEW_PIN, Env:CONFIRM_DB_HOST, Env:DATABASE_URL, Env:PIN_LOOKUP_SECRET   # afterwards
 *
 * Careful: Prisma also reads packages/database/.env (the LOCAL database) when DATABASE_URL is not set in the terminal,
 * so the script always prints the database host and will not write until CONFIRM_DB_HOST matches it.
 *
 * The PIN is read from NEW_PIN (not a command-line argument) so it doesn't end up in the shell history.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

// Read after the imports: Prisma's import may have filled DATABASE_URL from a .env file.
const { DATABASE_URL, PIN_LOOKUP_SECRET, JWT_REFRESH_SECRET, NEW_PIN, CONFIRM_DB_HOST } = process.env;
// Modes: (no args) list admins · <phone> reset that PIN · --create "<name>" <phone> [ADMIN|SUPER_ADMIN] new admin with NEW_PIN
const creating = process.argv[2] === "--create";
const createName = creating ? (process.argv[3] ?? "").trim() : "";
const createRole = creating ? (process.argv[5] ?? "ADMIN").toUpperCase() : "";
/** Same shape the API stores: +<country><number>; a bare 10-digit Indian mobile gets +91. */
const normalizePhone = (v) => {
  const t = (v ?? "").trim();
  const digits = t.replace(/\D/g, "");
  if (!digits) return "";
  if (t.startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return `+${digits}`;
};
const phoneArg = normalizePhone(creating ? process.argv[4] : process.argv[2]);

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

if (!DATABASE_URL) fail("Set DATABASE_URL to the database you want to change.");
let dbHost = "";
try {
  dbHost = new URL(DATABASE_URL).hostname;
} catch {
  fail("DATABASE_URL is not a valid URL.");
}
console.log(`Database: ${dbHost}${dbHost === "localhost" || dbHost === "127.0.0.1" ? "  (LOCAL — not the live site)" : ""}`);

// Same weak-PIN rule as the API (apps/web/src/server/lib/pin.ts).
function isWeak(pin) {
  if (/^(\d)\1+$/.test(pin)) return true;
  const d = pin.split("").map(Number);
  if (d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10) || d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10)) return true;
  if (/^(\d\d)\1\1$/.test(pin) || /^(\d\d\d)\1$/.test(pin)) return true;
  return ["112233", "102030", "147258", "159753", "123321", "696969"].includes(pin);
}
const hmac = (key, pin) => crypto.createHmac("sha256", `${key}:mobile-pin`).update(pin).digest("hex");

const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });

try {
  if (!phoneArg) {
    const admins = await prisma.user.findMany({
      where: { role: { in: ["SUPER_ADMIN", "ADMIN"] }, deletedAt: null },
      select: { name: true, phone: true, role: true, isActive: true, pinHash: true },
      orderBy: { role: "asc" },
    });
    console.log("Admin accounts (nothing was changed):");
    for (const a of admins) console.log(`  ${a.role.padEnd(11)} ${a.phone.padEnd(14)} ${a.name}${a.isActive ? "" : "  (inactive)"}${a.pinHash ? "" : "  (no PIN yet)"}`);
    console.log(`\nTo reset one: $env:NEW_PIN="<6 digits>"; $env:CONFIRM_DB_HOST="${dbHost}"; node scripts/reset-pin.mjs <phone>`);
    process.exit(0);
  }

  if (CONFIRM_DB_HOST !== dbHost) fail(`Nothing changed. To write to ${dbHost}, set $env:CONFIRM_DB_HOST="${dbHost}" and run again.`);
  if (!PIN_LOOKUP_SECRET || PIN_LOOKUP_SECRET.length < 32) fail("Set PIN_LOOKUP_SECRET to the server's value (from Vercel), or PIN sign-in won't find the user.");
  if (!NEW_PIN) fail('Set the new PIN first: $env:NEW_PIN="<6 digits>"');
  if (!/^\d{6}$/.test(NEW_PIN)) fail("The PIN must be exactly 6 digits.");
  if (isWeak(NEW_PIN)) fail("That PIN is too easy to guess (repeated or sequential digits). Choose another.");

  let user;
  if (creating) {
    if (createName.length < 2) fail('Give the new admin a name: --create "Clinic Admin" <phone> [ADMIN|SUPER_ADMIN]');
    if (!["ADMIN", "SUPER_ADMIN"].includes(createRole)) fail("Role must be ADMIN or SUPER_ADMIN.");
    if (!/^\+[1-9]\d{9,14}$/.test(phoneArg)) fail("Give a valid mobile number, e.g. 9876543210.");
    const clash = await prisma.user.findFirst({ where: { phone: phoneArg }, select: { name: true, deletedAt: true } });
    if (clash) fail(`${phoneArg} already belongs to ${clash.name}${clash.deletedAt ? " (deleted)" : ""}. Use another number, or reset that account's PIN instead.`);
    // Same branch as the existing Super Admin (single-clinic setup), else the first branch.
    const owner = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN", deletedAt: null, branchId: { not: null } }, select: { branchId: true } });
    const branch = owner ? { id: owner.branchId } : await prisma.branch.findFirst({ select: { id: true } });
    user = { id: null, name: createName, role: createRole, branchId: branch ? branch.id : null };
  } else {
    user = await prisma.user.findFirst({ where: { phone: phoneArg, deletedAt: null }, select: { id: true, name: true, role: true, isActive: true } });
    if (!user) fail(`No staff account with phone ${phoneArg}. Run without a phone number to list admins.`);
    if (user.role === "PATIENT") fail("That account is a patient, not staff.");
  }

  const lookup = hmac(PIN_LOOKUP_SECRET, NEW_PIN);
  const candidates = [...new Set([lookup, ...(JWT_REFRESH_SECRET ? [hmac(JWT_REFRESH_SECRET, NEW_PIN)] : []), hmac("movement-hub-jwt-refresh-secret-32-chars-minimum-fallback", NEW_PIN)])];
  const taken = await prisma.user.findFirst({ where: { pinLookup: { in: candidates }, ...(user.id ? { id: { not: user.id } } : {}) }, select: { id: true } });
  if (taken) fail("Another staff member already uses this PIN. Choose a different one.");

  if (creating) {
    // PIN-only account (no web password); an admin can add one later from Staff.
    const made = await prisma.user.create({
      data: { name: user.name, role: user.role, phone: phoneArg, branchId: user.branchId, pinHash: await bcrypt.hash(NEW_PIN, 10), pinLookup: lookup, isActive: true },
      select: { id: true },
    });
    await prisma.auditLog.create({ data: { userId: made.id, action: "CREATE", entity: "User", entityId: made.id, after: { name: user.name, role: user.role, phone: phoneArg, by: "reset-pin script" } } });
    console.log(`✓ Created ${user.role} "${user.name}" (${phoneArg}) on ${dbHost}. Sign in on the phone with the new PIN, then remove NEW_PIN from this terminal.`);
    process.exit(0);
  }
  await prisma.user.update({ where: { id: user.id }, data: { pinHash: await bcrypt.hash(NEW_PIN, 10), pinLookup: lookup, isActive: true } });
  // A successful-login marker ends any "too many wrong PINs" lockout, same as an admin reset in the app.
  await prisma.auditLog.create({ data: { userId: user.id, action: "LOGIN", entity: "PIN_OK", entityId: user.id, after: { resetBy: "reset-pin script" } } });

  console.log(`✓ New PIN set for ${user.name} (${user.role}). Sign in on the phone with it, then remove NEW_PIN from this terminal.`);
} finally {
  await prisma.$disconnect();
}
