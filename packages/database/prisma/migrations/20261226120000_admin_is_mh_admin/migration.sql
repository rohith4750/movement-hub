-- Data only (no schema change). The clinic wants an Admin to have all access, exactly like an MH Admin (SUPER_ADMIN).
-- New Admin accounts can't be created any more (only MH Admins and physios), so turning the existing ones into MH
-- Admins makes every check in the app and the API treat them the same. They see the change at their next sign-in.
UPDATE "User" SET "role" = 'SUPER_ADMIN', "updatedAt" = NOW() WHERE "role" = 'ADMIN';
