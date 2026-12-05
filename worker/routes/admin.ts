import { z } from "zod";
import { Hono } from "hono";
import { AppEnv } from "../types";
import { type ApplicationStatus } from "../types/application";
import { adminAuth } from "../middleware/auth";
import { updateApplicationStatusSchema } from "../schemas/applicationSchema";
import {
  getAllApplications,
  getAdminApplicationById,
  updateApplicationStatus,
} from "../services/applicationService";
import {
  sendApplicationStatusWebhook,
} from "../services/webhookService";
import { parsePagination } from "../utils/pagination";
import { DocumentAccessError, requestSupportingDocumentAccess } from "../services/documentAccessService";

const admin = new Hono<AppEnv>();

const DOCUMENT_ACCESS_RETRY_SECONDS = 60;

// Prevent caching of document access responses
admin.use(
    "/applications/:id/documents/:documentId/access",
    async (c, next) => {
      c.header("Cache-Control", "no-store");

      await next();

      c.header("Cache-Control", "no-store");
    }
);

admin.use("/applications/*", adminAuth);
admin.use("/applications", adminAuth);

// Allowed status transitions
const allowedTransitions: Record<
    ApplicationStatus,
    ApplicationStatus[]
> = {
  submitted: ["under_review", "cancelled"],
  under_review: [
    "additional_information_required",
    "approved",
    "rejected",
    "cancelled",
  ],
  additional_information_required: ["under_review", "cancelled"],
  approved: [],
  rejected: [],
  cancelled: [],
};

// Validate administrative application listing filters
const applicationListQuerySchema = z.object({
  search: z.string().trim().max(150).optional(),

  programCode: z.enum([
    "BA",
    "BAT",
    "BPT",
    "BWE",
  ]).optional(),

  status: z.enum([
    "submitted",
    "under_review",
    "additional_information_required",
    "approved",
    "rejected",
    "cancelled",
  ]).optional(),
});

// Retrieve paginated application summaries
admin.get("/applications", async (c) => {
  const pagination = parsePagination(
      c.req.query("page"),
      c.req.query("limit")
  );

  const validation = applicationListQuerySchema.safeParse({
    search: c.req.query("search"),
    programCode: c.req.query("programCode"),
    status: c.req.query("status"),
  });

  if (!validation.success) {
    return c.json(
        {
          success: false,
          message: "Invalid application listing filters",
          errors: z.treeifyError(validation.error),
        },
        400
    );
  }

  try {
    const result = await getAllApplications(
        c.env.jkm_mock_db,
        pagination,
        validation.data
    );

    return c.json({
      success: true,
      data: result.applications,
      pagination: result.pagination,
      statistics: result.statistics,
    });
  } catch (error) {
    console.error("Failed to retrieve applications:", error);

    return c.json(
        {
          success: false,
          message: "Failed to retrieve applications",
        },
        500
    );
  }
});

// Retrieve an individual application
admin.get("/applications/:id", async (c) => {
  const applicationId = c.req.param("id");

  try {
    const application = await getAdminApplicationById(
        c.env.jkm_mock_db,
        applicationId
    );

    if (!application) {
      return c.json(
          {
            success: false,
            message: "Application not found",
          },
          404
      );
    }

    return c.json({
      success: true,
      data: application,
    });
  } catch (error) {
    console.error("Failed to retrieve application:", error);

    return c.json(
        {
          success: false,
          message: "Failed to retrieve application",
        },
        500
    );
  }
});

// Update application status
admin.patch("/applications/:id/status", async (c) => {
  const applicationId = c.req.param("id");

  let body: unknown;

  try {
    body = await c.req.json();
  } catch {
    return c.json(
        {
          success: false,
          message: "Invalid JSON request body",
        },
        400
    );
  }

  const validation = updateApplicationStatusSchema.safeParse(body);

  if (!validation.success) {
    return c.json(
        {
          success: false,
          message: "Invalid application status",
          errors: z.treeifyError(validation.error),
        },
        400
    );
  }

  const newStatus = validation.data.status;

  try {
    const application = await getAdminApplicationById(
        c.env.jkm_mock_db,
        applicationId
    );

    if (!application) {
      return c.json(
          {
            success: false,
            message: "Application not found",
          },
          404
      );
    }

    const currentStatus = application.status;

    if (!allowedTransitions[currentStatus].includes(newStatus)) {
      return c.json(
          {
            success: false,
            message: `Cannot change status from ${currentStatus} to ${newStatus}`,
          },
          409
      );
    }

    // Update the application only if its current status and timestamp still match the previously retrieved record
    const updatedApplication = await updateApplicationStatus(
        c.env.jkm_mock_db,
        applicationId,
        currentStatus,
        newStatus,
        application.updated_at
    );

    // Handle concurrent or outdated status update requests
    if (!updatedApplication) {
      return c.json(
          {
            success: false,
            message: "Application status has changed. Please refresh and try again.",
          },
          409
      );
    }

    // Notify BantuanKu asynchronously after the successful application status and status history update
    c.executionCtx.waitUntil(
        sendApplicationStatusWebhook(
            c.env,
            updatedApplication
        )
    );

    return c.json({
      success: true,
      message: "Application status updated successfully",
      data: updatedApplication,
    });
  } catch (error) {
    console.error("Failed to update application status:", error);

    return c.json(
        {
          success: false,
          message: "Failed to update application status",
        },
        500
    );
  }
});

export default admin;

// Request temporary access to a supporting document
admin.post(
    "/applications/:id/documents/:documentId/access",
    async (c) => {
      const clientIp =
          c.req.header("CF-Connecting-IP") || "unknown";

      // Enforce the administrator document access rate limit
      try {
        const { success: allowed } =
            await c.env.JKM_DOCUMENT_ACCESS_RATE_LIMITER.limit({
              key: `document-access:${clientIp}`,
            });

        if (!allowed) {
          c.header(
              "Retry-After",
              String(DOCUMENT_ACCESS_RETRY_SECONDS)
          );

          return c.json(
              {
                success: false,
                message: "Too many document access requests. Please try again later.",
              },
              429
          );
        }
      } catch {
        console.error(
            "[JKM Document Access] Rate limiter unavailable"
        );

        c.header(
            "Retry-After",
            String(DOCUMENT_ACCESS_RETRY_SECONDS)
        );

        return c.json(
            {
              success: false,
              message: "Document access is temporarily unavailable. Please try again later.",
            },
            503
        );
      }

      const applicationId = c.req.param("id");
      const documentId = c.req.param("documentId");

      // Validate application and document identifiers
      const validation = z.object({
        applicationId: z.uuid(),
        documentId: z.uuid(),
      }).safeParse({
        applicationId,
        documentId,
      });

      if (!validation.success) {
        return c.json(
            {
              success: false,
              message: "Invalid application or document ID",
            },
            400
        );
      }

      try {
        const application = await getAdminApplicationById(
            c.env.jkm_mock_db,
            applicationId
        );

        if (!application) {
          return c.json(
              {
                success: false,
                message: "Application not found",
              },
              404
          );
        }

        const documentAccess =
            await requestSupportingDocumentAccess(
                c.env,
                application,
                documentId
            );

        return c.json({
          success: true,
          message: "Supporting document access granted",
          data: documentAccess,
        });

      } catch (error) {
        if (error instanceof DocumentAccessError) {
          if (error.retryAfterSeconds !== undefined) {
            c.header(
                "Retry-After",
                String(error.retryAfterSeconds)
            );
          }

          return c.json(
              {
                success: false,
                message: error.message,
              },
              error.status
          );
        }

        console.error(
            "[JKM Document Access] Unexpected request failure"
        );

        return c.json(
            {
              success: false,
              message: "Failed to obtain supporting document access",
            },
            500
        );
      }
    }
);
