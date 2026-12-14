CREATE TYPE "CourseContentEventType" AS ENUM ('LESSON_MOVED');

-- Historical identifiers deliberately have no cascading relations.
CREATE TABLE "course_content_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "event_type" "CourseContentEventType" NOT NULL,
  "actor_id" UUID NOT NULL,
  "course_id" UUID NOT NULL,
  "lesson_id" UUID NOT NULL,
  "source_chapter_id" UUID NOT NULL,
  "destination_chapter_id" UUID NOT NULL,
  "source_index" INTEGER NOT NULL,
  "destination_index" INTEGER NOT NULL,
  "request_id" UUID,
  CONSTRAINT "course_content_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "course_content_chapters" CHECK (source_chapter_id <> destination_chapter_id),
  CONSTRAINT "course_content_indices" CHECK (source_index BETWEEN 0 AND 199 AND destination_index BETWEEN 0 AND 199)
);

CREATE INDEX "course_content_time_idx" ON "course_content_events"("created_at", "id");
CREATE INDEX "course_content_course_idx" ON "course_content_events"("course_id", "created_at", "id");
CREATE INDEX "course_content_lesson_idx" ON "course_content_events"("lesson_id", "created_at", "id");
CREATE INDEX "course_content_actor_idx" ON "course_content_events"("actor_id", "created_at", "id");
