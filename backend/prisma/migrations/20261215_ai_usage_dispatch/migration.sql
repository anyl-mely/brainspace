-- Historical reservations have no proven dispatch time. Keep them NULL.
ALTER TABLE "ai_usage_logs" ADD COLUMN "dispatched_at" TIMESTAMPTZ(3);

CREATE INDEX "ai_usage_logs_user_id_operation_dispatched_at_idx"
  ON "ai_usage_logs" ("user_id", "operation", "dispatched_at");
