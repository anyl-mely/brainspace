ALTER TABLE "documents"
  ADD COLUMN "processing_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "processing_started_at" TIMESTAMPTZ(3),
  ADD CONSTRAINT "document_attempts_nonnegative" CHECK ("processing_attempts" >= 0);

CREATE INDEX "documents_processing_idx"
  ON "documents" ("status", "processing_started_at", "created_at", "id");
