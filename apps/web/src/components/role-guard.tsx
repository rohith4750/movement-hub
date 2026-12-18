"use client";

import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/auth-store";
import { label } from "@/lib/format";
import { can, homeForRole, PERMISSIONS, type Permission } from "@/lib/permissions";

/**
 * Page-level permission guard. Prevents users from seeing broken 403 API states
 * if they navigate directly to a URL outside their role.
 */
export function RoleGuard({
  permission,
  anyOf,
  children,
}: {
  permission?: Permission;
  anyOf?: Permission[];
  children: React.ReactNode;
}) {
  const user = useAuth((s) => s.user);
  if (!user) return null;

  const allowed =
    (permission ? can(user, permission) : true) &&
    (anyOf && anyOf.length > 0 ? anyOf.some((p) => can(user, p)) : true);

  if (allowed) return <>{children}</>;

  const requiredLabels = [
    ...(permission ? PERMISSIONS[permission] : []),
    ...(anyOf ? anyOf.flatMap((p) => PERMISSIONS[p]) : []),
  ];
  const uniqueRoles = [...new Set(requiredLabels)].map((r) => label(r)).join(", ");

  return (
    <div className="mx-auto my-12 max-w-md animate-fade-in">
      <div className="card flex flex-col items-center p-8 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-200">
          <ShieldAlert size={28} />
        </div>
        <h2 className="text-lg font-bold text-navy-900">Access restricted</h2>
        <p className="mt-2 text-sm text-muted">
          Your role (<b className="text-navy-800">{label(user.role)}</b>) does not have permission to open this page.
        </p>
        {uniqueRoles && (
          <p className="mt-2 rounded-xl bg-navy-50 px-3 py-1.5 text-xs text-navy-700">
            Allowed for: <b>{uniqueRoles}</b>
          </p>
        )}
        <Link href={homeForRole(user.role)} className="btn-primary mt-6">
          Go to my home page
        </Link>
      </div>
    </div>
  );
}
