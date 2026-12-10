BEGIN;
ALTER TABLE "course_moderation_logs"
  ADD COLUMN "actor_role" "UserRole" NOT NULL DEFAULT 'ADMIN';
ALTER TABLE "course_moderation_logs"
  ALTER COLUMN "actor_role" DROP DEFAULT;
ALTER TABLE "course_moderation_logs"
  DROP CONSTRAINT "course_moderation_transition_check";
ALTER TABLE "course_moderation_logs"
  ADD CONSTRAINT "course_moderation_transition_check" CHECK (
    "before_status" <> "after_status"
    AND (
      ("before_status" = 'PENDING' AND "after_status" IN ('PUBLISHED', 'REJECTED', 'ARCHIVED')) OR
      ("before_status" = 'PUBLISHED' AND "after_status" = 'ARCHIVED') OR
      ("before_status" = 'ARCHIVED' AND "after_status" = 'DRAFT')
    )
    AND "actor_role" IN ('ADMIN', 'INSTRUCTOR')
    AND length(btrim("reason")) > 0
  );
CREATE INDEX "course_moderation_actor_role_idx"
  ON "course_moderation_logs"("actor_role", "created_at", "id");
COMMIT;
