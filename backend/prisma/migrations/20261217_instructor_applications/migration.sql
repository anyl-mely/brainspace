BEGIN;
-- CreateEnum
CREATE TYPE "InstructorApplicationStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "InstructorEvidenceStatus" AS ENUM ('UPLOADING', 'AVAILABLE', 'DELETING', 'DELETED');

-- CreateEnum
CREATE TYPE "InstructorEvidenceType" AS ENUM ('CERTIFICATE', 'DEGREE', 'OTHER');

-- CreateTable
CREATE TABLE "instructor_applications" (
    "id" UUID NOT NULL,
    "applicant_id" UUID NOT NULL,
    "status" "InstructorApplicationStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "applicant_name" VARCHAR(100) NOT NULL,
    "education" VARCHAR(500) NOT NULL,
    "institution" VARCHAR(200) NOT NULL DEFAULT '',
    "expertise" VARCHAR(300) NOT NULL,
    "experience" VARCHAR(2000) NOT NULL DEFAULT '',
    "motivation" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "consent_at" TIMESTAMPTZ(3),
    "consent_version" VARCHAR(20),
    "withdrawn_at" TIMESTAMPTZ(3),
    "reviewed_at" TIMESTAMPTZ(3),
    "reviewer_id" UUID,
    "review_reason" VARCHAR(1000),
    "approved_audit_log_id" UUID,

    CONSTRAINT "instructor_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instructor_application_evidence" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "object_key" TEXT NOT NULL,
    "mime_type" VARCHAR(20) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64),
    "evidence_type" "InstructorEvidenceType" NOT NULL,
    "status" "InstructorEvidenceStatus" NOT NULL DEFAULT 'UPLOADING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cleanup_after" TIMESTAMPTZ(3),
    "uncertain" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "instructor_application_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "instructor_applications_approved_audit_log_id_key" ON "instructor_applications"("approved_audit_log_id");

-- CreateIndex
CREATE INDEX "ia_history_idx" ON "instructor_applications"("applicant_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "ia_queue_idx" ON "instructor_applications"("status", "submitted_at", "id");

-- CreateIndex
CREATE INDEX "ia_stale_idx" ON "instructor_applications"("status", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "instructor_application_evidence_object_key_key" ON "instructor_application_evidence"("object_key");

-- CreateIndex
CREATE INDEX "ia_files_idx" ON "instructor_application_evidence"("application_id", "status");

-- CreateIndex
CREATE INDEX "ia_cleanup_idx" ON "instructor_application_evidence"("cleanup_after", "id");

-- AddForeignKey
ALTER TABLE "instructor_applications" ADD CONSTRAINT "instructor_applications_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructor_applications" ADD CONSTRAINT "instructor_applications_approved_audit_log_id_fkey" FOREIGN KEY ("approved_audit_log_id") REFERENCES "admin_audit_logs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructor_application_evidence" ADD CONSTRAINT "instructor_application_evidence_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "instructor_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "ia_one_open" ON "instructor_applications" ("applicant_id")
  WHERE "status" IN ('DRAFT', 'PENDING');

ALTER TABLE "instructor_applications"
  ADD CONSTRAINT ia_fields CHECK (
    version > 0 AND btrim(applicant_name) <> '' AND btrim(education) <> ''
    AND btrim(expertise) <> '' AND btrim(motivation) <> ''
  ),
  ADD CONSTRAINT ia_submission CHECK (
    (submitted_at IS NULL AND consent_at IS NULL AND consent_version IS NULL AND status IN ('DRAFT','WITHDRAWN'))
    OR (submitted_at IS NOT NULL AND consent_at IS NOT NULL AND consent_at = submitted_at
       AND consent_version IS NOT NULL AND consent_version <> '' AND status <> 'DRAFT')
  ),
  ADD CONSTRAINT ia_withdrawal CHECK ((status = 'WITHDRAWN') = (withdrawn_at IS NOT NULL)),
  ADD CONSTRAINT ia_review CHECK (
    (status IN ('APPROVED','REJECTED') AND reviewed_at IS NOT NULL AND reviewer_id IS NOT NULL
     AND reviewer_id <> applicant_id AND review_reason IS NOT NULL AND btrim(review_reason) <> ''
     AND reviewed_at >= submitted_at)
    OR (status NOT IN ('APPROVED','REJECTED') AND reviewed_at IS NULL AND reviewer_id IS NULL AND review_reason IS NULL)
  ),
  ADD CONSTRAINT ia_audit CHECK ((status = 'APPROVED') = (approved_audit_log_id IS NOT NULL));

ALTER TABLE "instructor_application_evidence"
  ADD CONSTRAINT ia_valid_object CHECK (
    object_key = 'instructor-evidence/' || application_id::text || '/' || id::text
    AND size_bytes BETWEEN 1 AND 5242880 AND mime_type IN ('application/pdf','image/png','image/jpeg')
  ),
  ADD CONSTRAINT ia_lifecycle CHECK (
    ((status = 'DELETED') = (sha256 IS NULL)) AND (sha256 IS NULL OR sha256 ~ '^[a-f0-9]{64}$')
    AND ((status IN ('UPLOADING','DELETING') OR uncertain) = (cleanup_after IS NOT NULL))
    AND (NOT uncertain OR status IN ('DELETING','DELETED'))
  );
COMMIT;
