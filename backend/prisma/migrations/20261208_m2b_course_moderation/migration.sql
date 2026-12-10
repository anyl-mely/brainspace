BEGIN;
CREATE TABLE "course_moderation_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor_id" UUID NOT NULL,
  "course_id" UUID NOT NULL,
  "course_title" VARCHAR(150) NOT NULL,
  "before_status" "CourseStatus" NOT NULL,
  "after_status" "CourseStatus" NOT NULL,
  "reason" VARCHAR(1000) NOT NULL,
  CONSTRAINT "course_moderation_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "course_moderation_transition_check" CHECK (
    "before_status" = 'PENDING' AND "after_status" IN ('PUBLISHED', 'REJECTED')
    AND length(btrim("reason")) > 0
  )
);
CREATE INDEX "course_moderation_time_idx" ON "course_moderation_logs"("created_at", "id");
CREATE INDEX "course_moderation_course_idx" ON "course_moderation_logs"("course_id", "created_at", "id");
COMMIT;
