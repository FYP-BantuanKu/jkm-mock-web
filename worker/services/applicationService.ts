import { D1Database } from "@cloudflare/workers-types";
import {
  type CreateApplicationPayload,
  type DbApplication,
  type DbAdminApplication,
  type DbAdminApplicationSummary,
  type JkmApplicationStatus,
  type AdminApplicationFilters,
  type AdminApplicationStatistics,
  type AdminApplicationListResult,
} from "../types/application";
import type { Pagination } from "../utils/pagination";

// Normalize database timestamps to ISO 8601 UTC
export function normalizeApplicationTimestamp(
    value: string
): string {
  const timestamp = value.trim();

  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(timestamp)
      ? `${timestamp.replace(" ", "T")}Z`
      : timestamp;

  const date = new Date(normalized);

  if (!Number.isFinite(date.getTime())) {
    throw new Error("Invalid application timestamp");
  }

  return date.toISOString();
}

// Retrieve an application using its external application ID
export async function getApplicationByExternalId(
    db: D1Database,
    clientId: string,
    externalApplicationId: string
): Promise<DbApplication | null> {
  return db
      .prepare(`
          SELECT *
          FROM jkm_applications
          WHERE source_system = ?
            AND external_reference = ?
      `)
      .bind(clientId, externalApplicationId)
      .first<DbApplication>();
}

// Retrieve an application using its internal ID
export async function getApplicationById(
    db: D1Database,
    clientId: string,
    applicationId: string
): Promise<DbApplication | null> {
  return db
      .prepare(`
          SELECT *
          FROM jkm_applications
          WHERE source_system = ?
            AND id = ?
      `)
      .bind(clientId, applicationId)
      .first<DbApplication>();
}

// Retrieve an active JKM program by code
export async function getProgramByCode(
    db: D1Database,
    programCode: string
): Promise<{ id: string; code: string } | null> {
  return db
      .prepare(`
          SELECT id, code
          FROM jkm_programs
          WHERE code = ?
            AND is_active = 1
      `)
      .bind(programCode)
      .first<{ id: string; code: string }>();
}

// Retrieve a JKM program regardless of its active status
export async function getProgramById(
    db: D1Database,
    programId: string
): Promise<{ id: string; code: string } | null> {
  return db
      .prepare(`
          SELECT id, code
          FROM jkm_programs
          WHERE id = ?
      `)
      .bind(programId)
      .first<{ id: string; code: string }>();
}

// Create a new JKM application
export async function createApplication(
    db: D1Database,
    clientId: string,
    data: CreateApplicationPayload
): Promise<DbApplication> {
  const program = await getProgramByCode(
      db,
      data.programCode
  );

  if (!program) {
    throw new Error("JKM program not found or inactive");
  }

  const id = crypto.randomUUID();
  const year = new Date().getUTCFullYear();

  const referenceNo = `JKM-${data.programCode}-${year}-${crypto
      .randomUUID()
      .replace(/-/g, "")
      .slice(0, 12)
      .toUpperCase()}`;

  const applicationData = JSON.stringify(
      data.applicationData
  );

  const historyId = crypto.randomUUID();
  const timestamp = new Date().toISOString();

  await db.batch([
    db.prepare(`
      INSERT INTO jkm_applications (
        id,
        program_id,
        external_reference,
        source_system,
        reference_no,
        applicant_name,
        applicant_identification_no,
        application_data,
        status,
        submitted_at,
        updated_at
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (
        SELECT 1
        FROM jkm_programs
        WHERE id = ?
          AND is_active = 1
      )
      ON CONFLICT (source_system, external_reference)
      DO NOTHING
    `).bind(
        id,
        program.id,
        data.externalApplicationId,
        clientId,
        referenceNo,
        data.applicantName,
        data.applicantIdentificationNo ?? null,
        applicationData,
        "submitted",
        timestamp,
        timestamp,
        program.id
    ),

    db.prepare(`
      INSERT INTO jkm_application_status_history (
        id,
        application_id,
        previous_status,
        new_status,
        changed_by,
        remarks,
        changed_at
      )
      SELECT ?, id, ?, ?, ?, ?, ?
      FROM jkm_applications
      WHERE id = ?
        AND source_system = ?
    `).bind(
        historyId,
        null,
        "submitted",
        clientId,
        "Application submitted",
        timestamp,
        id,
        clientId
    ),
  ]);

  // Retrieve the application created by this request
  const application = await getApplicationById(
      db,
      clientId,
      id
  );

  if (application) {
    return application;
  }

  // Another request may have created the same application
  const existing = await getApplicationByExternalId(
      db,
      clientId,
      data.externalApplicationId
  );

  if (existing) {
    return existing;
  }

  throw new Error("Failed to create or retrieve application");
}

// Retrieve paginated JKM application summaries for the admin dashboard
export async function getAllApplications(
    db: D1Database,
    pagination: Pagination,
    filters: AdminApplicationFilters = {}
): Promise<AdminApplicationListResult> {
  const conditions: string[] = [];
  const parameters: string[] = [];

  const search = filters.search?.trim().toLowerCase();

  // Search by reference number, applicant name or identification number
  if (search) {
    conditions.push(`
      (
        instr(lower(coalesce(a.reference_no, '')), ?) > 0
        OR instr(lower(a.applicant_name), ?) > 0
        OR instr(lower(coalesce(a.applicant_identification_no, '')), ?) > 0
      )
    `);

    parameters.push(search, search, search);
  }

  // Filter applications by programme
  if (filters.programCode) {
    conditions.push("p.code = ?");
    parameters.push(filters.programCode);
  }

  // Filter applications by status
  if (filters.status) {
    conditions.push("a.status = ?");
    parameters.push(filters.status);
  }

  const whereClause =
      conditions.length > 0
          ? `WHERE ${conditions.join(" AND ")}`
          : "";

  // Retrieve the total number of matching applications
  const countStatement = db.prepare(`
    SELECT count(*) AS total
    FROM jkm_applications a
    JOIN jkm_programs p ON a.program_id = p.id
    ${whereClause}
  `).bind(...parameters);

  // Retrieve overall dashboard statistics
  const statisticsStatement = db.prepare(`
    SELECT
      count(*) AS total,
      count(CASE WHEN a.status = 'submitted' THEN 1 END)
        AS submitted,
      count(CASE WHEN a.status = 'under_review' THEN 1 END)
        AS underReview,
      count(CASE WHEN a.status = 'approved' THEN 1 END)
        AS approved
    FROM jkm_applications a
    JOIN jkm_programs p ON a.program_id = p.id
  `);

  const results = await db.batch([
    countStatement,
    statisticsStatement,
  ]);

  const countResult = results[0].results[0] as
      | { total: number }
      | undefined;

  const statisticsResult = results[1].results[0] as
      | AdminApplicationStatistics
      | undefined;

  const total = countResult?.total ?? 0;

  const statistics: AdminApplicationStatistics =
      statisticsResult ?? {
        total: 0,
        submitted: 0,
        underReview: 0,
        approved: 0,
      };

  // Keep the requested page within the available page range
  const totalPages = Math.max(
      1,
      Math.ceil(total / pagination.limit)
  );

  const page = Math.min(
      pagination.page,
      totalPages
  );

  const offset =
      (page - 1) * pagination.limit;

  // Retrieve lightweight application summaries
  const result = await db
      .prepare(`
        SELECT
          a.id,
          a.program_id,
          a.external_reference,
          a.source_system,
          a.reference_no,
          a.applicant_name,
          a.applicant_identification_no,
          a.status,
          a.submitted_at,
          a.updated_at,
          p.code AS program_code
        FROM jkm_applications a
        JOIN jkm_programs p ON a.program_id = p.id
        ${whereClause}
        ORDER BY julianday(a.submitted_at) DESC, a.id DESC
        LIMIT ? OFFSET ?
      `)
      .bind(
          ...parameters,
          pagination.limit,
          offset
      )
      .all<DbAdminApplicationSummary>();

  return {
    applications: result.results,
    pagination: {
      page,
      limit: pagination.limit,
      total,
      totalPages,
    },
    statistics,
  };
}

// Retrieve an application by its internal ID (admin access)
export async function getAdminApplicationById(
    db: D1Database,
    applicationId: string
): Promise<DbAdminApplication | null> {
  return db
      .prepare(`
          SELECT
              a.*,
              p.code AS program_code
          FROM jkm_applications a
                   JOIN jkm_programs p ON a.program_id = p.id
          WHERE a.id = ?
      `)
      .bind(applicationId)
      .first<DbAdminApplication>();
}

// Update an application's processing status
export async function updateApplicationStatus(
    db: D1Database,
    applicationId: string,
    expectedStatus: JkmApplicationStatus,
    status: JkmApplicationStatus,
    expectedUpdatedAt: string
): Promise<DbAdminApplication | null> {
  // Prevent unnecessary status updates
  if (expectedStatus === status) {
    return null;
  }

  // Ensure each status change has a strictly newer timestamp
  const previousTimestamp = Date.parse(
      normalizeApplicationTimestamp(expectedUpdatedAt)
  );

  const timestamp = new Date(
      Math.max(
          Date.now(),
          previousTimestamp + 1
      )
  ).toISOString();

  const historyId = crypto.randomUUID();

  const results = await db.batch([
    // Record the current status only if the application still matches the previously retrieved record
    db.prepare(`
      INSERT INTO jkm_application_status_history (
        id,
        application_id,
        previous_status,
        new_status,
        changed_by,
        remarks,
        changed_at
      )
      SELECT
        ?,
        id,
        status,
        ?,
        ?,
        ?,
        ?
      FROM jkm_applications
      WHERE id = ?
        AND status = ?
        AND updated_at = ?
    `).bind(
        historyId,
        status,
        "admin",
        null,
        timestamp,
        applicationId,
        expectedStatus,
        expectedUpdatedAt
    ),

    // Update only if the application has not changed since its status transition was validated
    db.prepare(`
      UPDATE jkm_applications
      SET status = ?,
          updated_at = ?
      WHERE id = ?
        AND status = ?
        AND updated_at = ?
    `).bind(
        status,
        timestamp,
        applicationId,
        expectedStatus,
        expectedUpdatedAt
    ),

    // Retrieve the updated application within the same batch
    db.prepare(`
      SELECT
          a.*,
          p.code AS program_code
      FROM jkm_applications a
      JOIN jkm_programs p ON a.program_id = p.id
      WHERE a.id = ?
    `).bind(applicationId),
  ]);

  const updateResult = results[1];

  // The application may have changed before the update
  if (updateResult.meta.changes !== 1) {
    return null;
  }

  const updatedApplication =
      results[2].results[0] as DbAdminApplication | undefined;

  if (!updatedApplication) {
    throw new Error("Failed to retrieve updated application");
  }

  return updatedApplication;
}
