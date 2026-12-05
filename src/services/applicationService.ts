import type {
  Application,
  ApplicationDetails,
  ApplicationStatus,
  ApplicationSummary,
  ApplicationListQuery,
  ApplicationListResult,
  ApplicationPagination,
  ApplicationStatistics,
  DocumentAccessResult,
} from "../types/applications";

const API_BASE_URL = "/api/v1/admin";

type ApiResponse<T> = {
  success: boolean;
  data?: T;
  message?: string;
  pagination?: ApplicationPagination;
  statistics?: ApplicationStatistics;
};

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function apiRequestResponse<T>(
    endpoint: string,
    options: RequestInit = {}
): Promise<ApiResponse<T> & { data: T }> {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  const result: ApiResponse<T> = await response.json();

  if (!response.ok || !result.success || result.data === undefined) {
    throw new ApiError(
        result.message || "API request failed",
        response.status
    );
  }

  return {
    ...result,
    data: result.data,
  };
}

async function apiRequest<T>(
    endpoint: string,
    options: RequestInit = {}
): Promise<T> {
  const result = await apiRequestResponse<T>(
      endpoint,
      options
  );

  return result.data;
}

// Retrieve paginated JKM application summaries
export async function getApplications(
    query: ApplicationListQuery = {},
    signal?: AbortSignal
): Promise<ApplicationListResult> {
  const parameters = new URLSearchParams();

  if (query.page !== undefined) {
    parameters.set("page", String(query.page));
  }

  if (query.limit !== undefined) {
    parameters.set("limit", String(query.limit));
  }

  const search = query.search?.trim();

  if (search) {
    parameters.set("search", search);
  }

  if (query.programCode) {
    parameters.set(
        "programCode",
        query.programCode
    );
  }

  if (query.status) {
    parameters.set("status", query.status);
  }

  const queryString = parameters.toString();

  const endpoint = queryString
      ? `/applications?${queryString}`
      : "/applications";

  const result =
      await apiRequestResponse<ApplicationSummary[]>(
          endpoint,
          { signal }
      );

  if (
      !Array.isArray(result.data) ||
      !result.pagination ||
      !result.statistics
  ) {
    throw new ApiError(
        "Invalid application listing response",
        502
    );
  }

  return {
    applications: result.data,
    pagination: result.pagination,
    statistics: result.statistics,
  };
}

// Retrieve an individual JKM application
export async function getApplicationDetails(
    applicationId: string,
    signal?: AbortSignal
): Promise<ApplicationDetails> {
  return apiRequest<ApplicationDetails>(
      `/applications/${encodeURIComponent(applicationId)}`,
      { signal }
  );
}

// Update JKM application status
export async function updateApplicationStatus(
    applicationId: string,
    newStatus: ApplicationStatus
): Promise<Application> {
  return apiRequest<Application>(
      `/applications/${encodeURIComponent(applicationId)}/status`,
      {
        method: "PATCH",
        body: JSON.stringify({
          status: newStatus,
        }),
      }
  );
}

// Request temporary access to a supporting document
export async function getSupportingDocumentAccess(
    applicationId: string,
    documentId: string,
    signal?: AbortSignal
): Promise<DocumentAccessResult> {
  return apiRequest<DocumentAccessResult>(
      `/applications/${encodeURIComponent(applicationId)}/documents/${encodeURIComponent(documentId)}/access`,
      {
        method: "POST",
        cache: "no-store",
        signal,
      }
  );
}
