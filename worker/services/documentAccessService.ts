import { z } from "zod";
import type { AppEnv } from "../types";
import type { DbAdminApplication } from "../types/application";
import {
  createApplicationSchema,
} from "../schemas/applicationSchema";

const DOCUMENT_ACCESS_TIMEOUT_MS = 10000; // 10 seconds
const DOCUMENT_ACCESS_SECRET_HEADER = "X-Document-Access-Secret";
const DOCUMENT_ACCESS_RETRY_SECONDS = 60;

const documentAccessResultSchema = z.object({
  documentId: z.uuid(),
  originalFilename: z.string().trim().min(1).max(255),
  mimeType: z.enum([
    "application/pdf",
    "image/jpeg",
    "image/png",
  ]),
  signedUrl: z.url(),
  expiresIn: z.number().int().positive().max(300),
});

const documentAccessResponseSchema = z.object({
  success: z.literal(true),
  data: documentAccessResultSchema,
});

export type DocumentAccessResult = z.infer<
    typeof documentAccessResultSchema
>;

type DocumentAccessErrorStatus =
    404 | 422 | 429 | 502 | 503 | 504;

export class DocumentAccessError extends Error {
  public readonly status: DocumentAccessErrorStatus;
  public readonly retryAfterSeconds?: number;

  constructor(
      status: DocumentAccessErrorStatus,
      message: string,
      retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "DocumentAccessError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// Validate the retry duration
function getRetryAfterSeconds(
    response: Response
): number {
  const value = response.headers.get("Retry-After")?.trim();

  if (!value || !/^\d+$/.test(value)) {
    return DOCUMENT_ACCESS_RETRY_SECONDS;
  }

  const seconds = Number(value);

  if (
      !Number.isSafeInteger(seconds) ||
      seconds <= 0
  ) {
    return DOCUMENT_ACCESS_RETRY_SECONDS;
  }

  return seconds;
}

// Verify that the document belongs to the submitted application
function verifySupportingDocument(
    application: DbAdminApplication,
    documentId: string
): void {
  if (!application.application_data) {
    throw new DocumentAccessError(
        404,
        "Supporting document not found"
    );
  }

  let applicationData: unknown;

  try {
    applicationData = JSON.parse(application.application_data);
  } catch {
    throw new DocumentAccessError(
        502,
        "Unable to read application data"
    );
  }

  // Validate the stored application against its programme schema
  const validation = createApplicationSchema.safeParse({
    externalApplicationId: application.external_reference,
    applicantName: application.applicant_name,
    applicantIdentificationNo:
        application.applicant_identification_no ?? undefined,
    programCode: application.program_code,
    applicationData,
  });

  if (!validation.success) {
    throw new DocumentAccessError(
        502,
        "Invalid stored application data"
    );
  }

  const document =
      validation.data.applicationData.supportingDocuments?.find(
          (item) => item.documentId === documentId
      );

  if (!document) {
    throw new DocumentAccessError(
        404,
        "Supporting document not found"
    );
  }
}

// Request temporary document access from BantuanKu
export async function requestSupportingDocumentAccess(
    env: AppEnv["Bindings"],
    application: DbAdminApplication,
    documentId: string
): Promise<DocumentAccessResult> {
  verifySupportingDocument(application, documentId);

  const accessUrl = env.DOCUMENT_ACCESS_URL?.trim();
  const accessSecret = env.DOCUMENT_ACCESS_SECRET;

  if (!accessUrl || !accessSecret) {
    throw new DocumentAccessError(
        503,
        "Document access is not configured"
    );
  }

  let endpoint: URL;

  try {
    endpoint = new URL(accessUrl);

    if (
        endpoint.protocol !== "https:" ||
        endpoint.username ||
        endpoint.password
    ) {
      throw new Error("Invalid document access endpoint");
    }
  } catch {
    throw new DocumentAccessError(
        503,
        "Invalid document access configuration"
    );
  }

  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, DOCUMENT_ACCESS_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [DOCUMENT_ACCESS_SECRET_HEADER]: accessSecret,
      },
      body: JSON.stringify({
        provider: "jkm",
        externalApplicationId: application.external_reference,
        providerApplicationId: application.id,
        documentId,
      }),
      signal: controller.signal,
      redirect: "manual",
    });

    // Handle unsuccessful document access requests
    if (!response.ok) {
      if (response.status === 404) {
        throw new DocumentAccessError(
            404,
            "Supporting document is unavailable"
        );
      }

      if (response.status === 422) {
        throw new DocumentAccessError(
            422,
            "Unsupported document type"
        );
      }

      if (response.status === 429) {
        throw new DocumentAccessError(
            429,
            "Too many document access requests. Please try again later.",
            getRetryAfterSeconds(response)
        );
      }

      if (response.status === 503) {
        throw new DocumentAccessError(
            503,
            "Document access is temporarily unavailable",
            getRetryAfterSeconds(response)
        );
      }

      throw new DocumentAccessError(
          502,
          "Unable to obtain supporting document access"
      );
    }

    // Validate the document access response
    const body: unknown = await response.json();

    const validation = documentAccessResponseSchema.safeParse(
        body
    );

    if (!validation.success) {
      throw new DocumentAccessError(
          502,
          "Invalid document access response"
      );
    }

    const result = validation.data.data;

    if (result.documentId !== documentId) {
      throw new DocumentAccessError(
          502,
          "Invalid document access response"
      );
    }

    // Validate the signed storage URL
    const signedUrl = new URL(result.signedUrl);

    if (
        signedUrl.protocol !== "https:" ||
        signedUrl.origin !== endpoint.origin ||
        signedUrl.username ||
        signedUrl.password ||
        !signedUrl.pathname.startsWith(
            "/storage/v1/object/sign/user-documents/"
        ) ||
        !signedUrl.searchParams.get("token")
    ) {
      throw new DocumentAccessError(
          502,
          "Invalid supporting document URL"
      );
    }

    return result;

  } catch (error) {
    if (error instanceof DocumentAccessError) {
      throw error;
    }

    if (controller.signal.aborted) {
      throw new DocumentAccessError(
          504,
          "Document access request timed out"
      );
    }

    throw new DocumentAccessError(
        502,
        "Unable to obtain supporting document access"
    );

  } finally {
    clearTimeout(timeout);
  }
}
