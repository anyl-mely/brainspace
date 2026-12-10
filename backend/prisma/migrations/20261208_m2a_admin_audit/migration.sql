BEGIN;
CREATE TYPE "AdminAuditAction" AS ENUM ('ROLE_CHANGED', 'STATUS_CHANGED', 'ROLE_AND_STATUS_CHANGED');
CREATE TABLE "admin_audit_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor_id" UUID NOT NULL,
  "target_id" UUID NOT NULL,
  "action" "AdminAuditAction" NOT NULL,
  "before_role" "UserRole" NOT NULL,
  "after_role" "UserRole" NOT NULL,
  "before_status" "UserStatus" NOT NULL,
  "after_status" "UserStatus" NOT NULL,
  CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admin_audit_transition_check" CHECK (
    ("action" = 'ROLE_CHANGED' AND "before_role" <> "after_role" AND "before_status" = "after_status") OR
    ("action" = 'STATUS_CHANGED' AND "before_role" = "after_role" AND "before_status" <> "after_status") OR
    ("action" = 'ROLE_AND_STATUS_CHANGED' AND "before_role" <> "after_role" AND "before_status" <> "after_status")
  )
);
CREATE INDEX "admin_audit_time_idx" ON "admin_audit_logs"("created_at", "id");
CREATE INDEX "admin_audit_actor_idx" ON "admin_audit_logs"("actor_id", "created_at", "id");
CREATE INDEX "admin_audit_target_idx" ON "admin_audit_logs"("target_id", "created_at", "id");
CREATE INDEX "admin_audit_action_idx" ON "admin_audit_logs"("action", "created_at", "id");
COMMIT;
