UPDATE "applications"
SET
  "status" = 'in_progress',
  "status_changed_at" = COALESCE(
    (
      SELECT "public_submission_sessions"."created_at"
      FROM "public_submission_sessions"
      WHERE "public_submission_sessions"."converted_application_id" = "applications"."id"
        AND "public_submission_sessions"."source_type" = 'evergreen_online_form'
        AND "public_submission_sessions"."status" <> 'submitted'
      ORDER BY "public_submission_sessions"."created_at" ASC
      LIMIT 1
    ),
    "applications"."created_at"
  )
WHERE "applications"."status" = 'draft'
  AND EXISTS (
    SELECT 1
    FROM "public_submission_sessions"
    WHERE "public_submission_sessions"."converted_application_id" = "applications"."id"
      AND "public_submission_sessions"."source_type" = 'evergreen_online_form'
      AND "public_submission_sessions"."status" <> 'submitted'
  );--> statement-breakpoint
UPDATE "applications"
SET "status_changed_at" = CASE
  WHEN "applications"."status" = 'submitted' THEN COALESCE(
    (
      SELECT "public_submission_sessions"."submitted_at"
      FROM "public_submission_sessions"
      WHERE "public_submission_sessions"."converted_application_id" = "applications"."id"
        AND "public_submission_sessions"."submitted_at" IS NOT NULL
      ORDER BY "public_submission_sessions"."submitted_at" ASC
      LIMIT 1
    ),
    "applications"."updated_at",
    "applications"."created_at"
  )
  WHEN "applications"."status" = 'draft' THEN "applications"."created_at"
  WHEN "applications"."status" = 'in_progress' THEN COALESCE(
    (
      SELECT "public_submission_sessions"."created_at"
      FROM "public_submission_sessions"
      WHERE "public_submission_sessions"."converted_application_id" = "applications"."id"
      ORDER BY "public_submission_sessions"."created_at" ASC
      LIMIT 1
    ),
    "applications"."created_at"
  )
  WHEN "applications"."status" = 'in_review' THEN COALESCE(
    "applications"."updated_at",
    "applications"."created_at"
  )
  ELSE COALESCE("applications"."updated_at", "applications"."created_at")
END;
