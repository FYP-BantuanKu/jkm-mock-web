import type { CreateApplicationInput } from "../schemas/applicationSchema";

export type JkmApplicationStatus =
    | "submitted"
    | "under_review"
    | "additional_information_required"
    | "approved"
    | "rejected"
    | "cancelled";

export type CreateApplicationRequest = CreateApplicationInput;

export interface JkmApplication {
  id: string;
  sourceSystem: string;
  externalApplicationId: string;
  referenceNo: string;
  programCode: string;
  applicantName: string;
  applicantIdentificationNo: string | null;
  applicationData: Record<string, unknown>;
  status: JkmApplicationStatus;
  submittedAt: string;
  updatedAt: string;
}

export interface CreateApplicationResponse {
  id: string;
  referenceNo: string;
  programCode: string;
  status: JkmApplicationStatus;
  submittedAt: string;
}

export interface ApplicationStatusResponse {
  id: string;
  referenceNo: string;
  programCode: string;
  status: JkmApplicationStatus;
  updatedAt: string;
}

export interface ApplicationRecoveryResponse
    extends CreateApplicationResponse {
  externalApplicationId: string;
  updatedAt: string;
}

export interface DbApplication {
  id: string;
  program_id: string;
  external_reference: string;
  source_system: string;
  reference_no: string | null;
  applicant_name: string;
  applicant_identification_no: string | null;
  application_data: string;
  status: JkmApplicationStatus;
  submitted_at: string;
  updated_at: string;
}

// Application record with programme information for admin access
export interface DbAdminApplication extends DbApplication {
  program_code: string;
}

// Lightweight application record for the admin dashboard
export type DbAdminApplicationSummary = Omit<
    DbAdminApplication,
    "application_data"
>;

// Supported programme filters
export type AdminApplicationProgramCode =
    | "BA"
    | "BAT"
    | "BPT"
    | "BWE";

// Application listing filters
export interface AdminApplicationFilters {
  search?: string;
  programCode?: AdminApplicationProgramCode;
  status?: JkmApplicationStatus;
}

// Application pagination metadata
export interface AdminApplicationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

// Overall application statistics
export interface AdminApplicationStatistics {
  total: number;
  submitted: number;
  underReview: number;
  approved: number;
}

// Paginated administrative application listing
export interface AdminApplicationListResult {
  applications: DbAdminApplicationSummary[];
  pagination: AdminApplicationPagination;
  statistics: AdminApplicationStatistics;
}

export type CreateApplicationPayload = CreateApplicationRequest;
export type CreateApplicationResult = DbApplication;
export type ApplicationStatus = JkmApplicationStatus;
