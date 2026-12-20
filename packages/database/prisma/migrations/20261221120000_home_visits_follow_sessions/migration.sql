-- Data only (no schema change). A home visit now follows its therapy session: starting the session checks the visit
-- in, completing it finishes the visit (therapy-session.routes.ts, followSession). Bring visits run before this in line,
-- so the Home visits list stops offering "Check in" for a visit whose session is already done. No GPS is added.

-- Session completed: the home visit is completed.
UPDATE "HomeVisit" AS hv
SET "status" = 'COMPLETED',
    "checkInAt" = COALESCE(hv."checkInAt", ts."startedAt", ts."completedAt"),
    "checkOutAt" = COALESCE(hv."checkOutAt", ts."completedAt"),
    "updatedAt" = CURRENT_TIMESTAMP
FROM "TherapySession" AS ts
WHERE ts."appointmentId" = hv."appointmentId"
  AND ts."status" = 'COMPLETED'
  AND hv."status" IN ('SCHEDULED', 'EN_ROUTE', 'CHECKED_IN');

-- Session in progress: the home visit is checked in.
UPDATE "HomeVisit" AS hv
SET "status" = 'CHECKED_IN',
    "checkInAt" = COALESCE(hv."checkInAt", ts."startedAt"),
    "updatedAt" = CURRENT_TIMESTAMP
FROM "TherapySession" AS ts
WHERE ts."appointmentId" = hv."appointmentId"
  AND ts."status" = 'IN_PROGRESS'
  AND hv."status" IN ('SCHEDULED', 'EN_ROUTE');
