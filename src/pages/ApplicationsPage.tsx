import { useEffect, useState } from "react";
import ApplicationTable from "../components/ui/ApplicationTable";
import StatCard from "../components/ui/StatCard";
import ApplicationDetailsPage from "./ApplicationDetailsPage";

import {
  ApiError,
  getApplications,
  getApplicationDetails,
  updateApplicationStatus,
} from "../services/applicationService";

import type {
  Application,
  ApplicationSummary,
  ApplicationStatus,
  ApplicationPagination,
  ApplicationStatistics,
  ProgramCode,
} from "../types/applications";

type ApplicationsPageProps = {
  onSessionExpired: () => void;
};

const ITEMS_PER_PAGE = 10;
const SEARCH_DEBOUNCE_MS = 300;

export default function ApplicationsPage({
    onSessionExpired
}: ApplicationsPageProps) {
  const [applications, setApplications] =
      useState<ApplicationSummary[]>([]);

  const [pagination, setPagination] =
      useState<ApplicationPagination>({
        page: 1,
        limit: ITEMS_PER_PAGE,
        total: 0,
        totalPages: 1,
      });

  const [statistics, setStatistics] =
      useState<ApplicationStatistics>({
        total: 0,
        submitted: 0,
        underReview: 0,
        approved: 0,
      });

  const [currentPage, setCurrentPage] = useState(1);
  const [isLoadingApplications, setIsLoadingApplications] = useState(true);
  const [applicationsError, setApplicationsError] = useState("");
  const [listingRefreshKey, setListingRefreshKey] = useState(0);

  const [
    selectedApplicationId,
    setSelectedApplicationId
  ] = useState<string | null>(null);

  const [selectedApplication, setSelectedApplication] =
      useState<Application | null>(null);

  const [isLoadingDetails, setIsLoadingDetails] =
      useState(false);

  const [detailsError, setDetailsError] =
      useState("");

  const [detailsRefreshKey, setDetailsRefreshKey] =
      useState(0);

  const [searchQuery, setSearchQuery] =
      useState("");

  const [debouncedSearchQuery, setDebouncedSearchQuery] =
      useState("");

  const [programFilter, setProgramFilter] =
      useState<ProgramCode | "all">("all");

  const [statusFilter, setStatusFilter] =
      useState<ApplicationStatus | "all">("all");

  // Delay search requests until the administrator stops typing.
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery.trim());
      setCurrentPage(1);
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeout);
    };
  }, [searchQuery]);

  // Retrieve paginated application summaries.
  useEffect(() => {
    // Do not load the overview while reviewing an application.
    if (selectedApplicationId !== null) {
      return;
    }

    // Wait for the current search input to settle.
    if (searchQuery.trim() !== debouncedSearchQuery) {
      return;
    }

    const controller = new AbortController();

    const loadApplications = async () => {
      setIsLoadingApplications(true);
      setApplicationsError("");

      try {
        const result = await getApplications(
            {
              page: currentPage,
              limit: ITEMS_PER_PAGE,
              search: debouncedSearchQuery,
              programCode:
                  programFilter === "all"
                      ? undefined
                      : programFilter,
              status:
                  statusFilter === "all"
                      ? undefined
                      : statusFilter,
            },
            controller.signal
        );

        if (controller.signal.aborted) {
          return;
        }

        setApplications(result.applications);
        setPagination(result.pagination);
        setStatistics(result.statistics);

        // The backend may adjust a page that is out of range
        if (result.pagination.page !== currentPage) {
          setCurrentPage(result.pagination.page);
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        if (
            error instanceof ApiError &&
            error.status === 401
        ) {
          onSessionExpired();
          return;
        }

        setApplicationsError(
            error instanceof Error
                ? error.message
                : "Failed to load applications"
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingApplications(false);
        }
      }
    };

    void loadApplications();

    return () => {
      controller.abort();
    };
  }, [
    currentPage,
    searchQuery,
    debouncedSearchQuery,
    programFilter,
    statusFilter,
    listingRefreshKey,
    selectedApplicationId,
    onSessionExpired,
  ]);

  // Retrieve the complete selected application
  useEffect(() => {
    if (!selectedApplicationId) {
      return;
    }

    const controller = new AbortController();

    const loadApplicationDetails = async () => {
      setIsLoadingDetails(true);
      setDetailsError("");

      try {
        const application = await getApplicationDetails(
            selectedApplicationId,
            controller.signal
        );

        if (!controller.signal.aborted) {
          setSelectedApplication(application);
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        if (
            error instanceof ApiError &&
            error.status === 401
        ) {
          onSessionExpired();
          return;
        }

        setDetailsError(
            error instanceof Error
                ? error.message
                : "Failed to load application details"
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingDetails(false);
        }
      }
    };

    void loadApplicationDetails();

    return () => {
      controller.abort();
    };
  }, [
    selectedApplicationId,
    detailsRefreshKey,
    onSessionExpired,
  ]);

  // Open the application details page
  const handleViewApplication = (
      application: ApplicationSummary
  ) => {
    setSelectedApplication(null);
    setDetailsError("");
    setIsLoadingDetails(true);
    setSelectedApplicationId(application.id);
  };

  // Return to the applications overview
  const handleBackToOverview = () => {
    setSelectedApplicationId(null);
    setSelectedApplication(null);
    setDetailsError("");
    setIsLoadingDetails(false);
    setIsLoadingApplications(true);
  };

  // Update application status through the backend API
  const handleUpdateApplicationStatus = async (
      applicationId: string,
      newStatus: ApplicationStatus
  ): Promise<void> => {
    try {
      const updatedApplication =
          await updateApplicationStatus(
              applicationId,
              newStatus
          );

      // Update the currently displayed complete application
      setSelectedApplication((previousApplication) =>
          previousApplication?.id === applicationId
              ? updatedApplication
              : previousApplication
      );

      // Refresh the overview and global statistics when returning
      setListingRefreshKey((previousKey) =>
          previousKey + 1
      );
    } catch (error) {
      if (
          error instanceof ApiError &&
          error.status === 401
      ) {
        onSessionExpired();
      }

      throw error;
    }
  };

  // Application statistics
  const totalApplications = statistics.total;
  const submittedCount = statistics.submitted;
  const reviewingCount = statistics.underReview;
  const approvedCount = statistics.approved;

  // Server-side pagination
  const totalFilteredApplications = pagination.total;
  const totalPages = pagination.totalPages;
  const activePage = pagination.page;

  const startIndex = (activePage - 1) * pagination.limit;
  const endIndex = startIndex + applications.length;
  const isSearchPending = searchQuery.trim() !== debouncedSearchQuery;
  const isListingPending = isLoadingApplications || isSearchPending;

  // Display a maximum of five consecutive page buttons
  const visiblePageCount = Math.min(5, totalPages);

  const firstVisiblePage = Math.max(
      1,
      Math.min(
          activePage - 2,
          totalPages - visiblePageCount + 1
      )
  );

  const visiblePages = Array.from(
      { length: visiblePageCount },
      (_, index) => firstVisiblePage + index
  );

  // Display application details instead of the overview
  if (selectedApplicationId) {
    if (isLoadingDetails) {
      return (
          <div className="app-message">
            <p>Loading application details...</p>

            <button
                type="button"
                onClick={handleBackToOverview}
            >
              Back to Applications
            </button>
          </div>
      );
    }

    if (detailsError || !selectedApplication) {
      return (
          <div className="app-message" role="alert">
            <p>
              {detailsError ||
                  "Application details are unavailable."}
            </p>

            <button
                type="button"
                onClick={() => {
                  setIsLoadingDetails(true);

                  setDetailsRefreshKey(
                      (previousKey) => previousKey + 1
                  );
                }}
            >
              Retry
            </button>

            <button
                type="button"
                onClick={handleBackToOverview}
            >
              Back to Applications
            </button>
          </div>
      );
    }

    return (
        <ApplicationDetailsPage
            key={selectedApplication.id}
            application={selectedApplication}
            onBack={handleBackToOverview}
            onUpdateStatus={handleUpdateApplicationStatus}
        />
    );
  }

  return (
      <div className="applications-page">
        <div className="applications-page__heading">
          <h1>Applications</h1>

          <p>
            View and manage submitted JKM applications.
          </p>
        </div>

        <div className="applications-page__stats">
          <StatCard
              label="Total Applications"
              value={totalApplications}
          />

          <StatCard
              label="Submitted"
              value={submittedCount}
              variant="submitted"
          />

          <StatCard
              label="Under Review"
              value={reviewingCount}
              variant="review"
          />

          <StatCard
              label="Approved"
              value={approvedCount}
              variant="approved"
          />
        </div>

        <div className="applications-page__content">
          <div className="applications-page__content-header">
            <div>
              <h2>All Applications</h2>

              <p>
                {isListingPending ? (
                    "Loading applications..."
                ) : applicationsError ? (
                    "Unable to retrieve applications."
                ) : (
                    <>
                      Showing{" "}
                      {applications.length === 0
                          ? 0
                          : startIndex + 1}
                      –
                      {applications.length === 0
                          ? 0
                          : endIndex}{" "}
                      of {totalFilteredApplications} applications
                    </>
                )}
              </p>
            </div>

            <div className="applications-page__filters">
              <input
                  type="search"
                  placeholder="Search reference or applicant..."
                  aria-label="Search applications"
                  maxLength={150}
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
                  }}
              />

              <select
                  className="applications-page__program-filter"
                  aria-label="Filter applications by programme"
                  value={programFilter}
                  onChange={(event) => {
                    setIsLoadingApplications(true);

                    setProgramFilter(
                        event.target.value as
                            | ProgramCode
                            | "all"
                    );

                    setCurrentPage(1);
                  }}
              >
                <option value="all">
                  All Programmes
                </option>

                <option value="BA">
                  BA
                </option>

                <option value="BAT">
                  BAT
                </option>

                <option value="BPT">
                  BPT
                </option>

                <option value="BWE">
                  BWE
                </option>
              </select>

              <select
                  aria-label="Filter applications by status"
                  value={statusFilter}
                  onChange={(event) => {
                    setIsLoadingApplications(true);

                    setStatusFilter(
                        event.target.value as
                            | ApplicationStatus
                            | "all"
                    );

                    setCurrentPage(1);
                  }}
              >
                <option value="all">
                  All Statuses
                </option>

                <option value="submitted">
                  Submitted
                </option>

                <option value="under_review">
                  Under Review
                </option>

                <option value="additional_information_required">
                  Additional Information Required
                </option>

                <option value="approved">
                  Approved
                </option>

                <option value="rejected">
                  Rejected
                </option>

                <option value="cancelled">
                  Cancelled
                </option>
              </select>
            </div>
          </div>

          {isListingPending ? (
              <div className="app-message">
                <p>Loading applications...</p>
              </div>
          ) : applicationsError ? (
              <div className="app-message" role="alert">
                <p>{applicationsError}</p>

                <button
                    type="button"
                    onClick={() => {
                      setIsLoadingApplications(true);

                      setListingRefreshKey(
                          (previousKey) => previousKey + 1
                      );
                    }}
                >
                  Retry
                </button>
              </div>
          ) : (
              <>
                <ApplicationTable
                    applications={applications}
                    onViewApplication={handleViewApplication}
                />

                {totalPages > 1 && (
                    <div className="applications-page__pagination">
                      <button
                          type="button"
                          disabled={activePage === 1}
                          onClick={() => {
                            setIsLoadingApplications(true);
                            setCurrentPage(activePage - 1);
                          }}
                      >
                        Previous
                      </button>

                      <div className="applications-page__page-numbers">
                        {firstVisiblePage > 1 && (
                            <>
                              <button
                                  type="button"
                                  aria-label="Go to first page"
                                  onClick={() => {
                                    setIsLoadingApplications(true);
                                    setCurrentPage(1);
                                  }}
                              >
                                1
                              </button>

                              {firstVisiblePage > 2 && (
                                  <span>…</span>
                              )}
                            </>
                        )}

                        {visiblePages.map((page) => (
                            <button
                                key={page}
                                type="button"
                                aria-label={`Go to page ${page}`}
                                aria-current={
                                  page === activePage
                                      ? "page"
                                      : undefined
                                }
                                className={
                                  page === activePage
                                      ? "applications-page__page--active"
                                      : ""
                                }
                                disabled={page === activePage}
                                onClick={() => {
                                  setIsLoadingApplications(true);
                                  setCurrentPage(page);
                                }}
                            >
                              {page}
                            </button>
                        ))}

                        {visiblePages[
                        visiblePages.length - 1
                            ] < totalPages && (
                            <>
                              {visiblePages[
                              visiblePages.length - 1
                                  ] < totalPages - 1 && (
                                  <span>…</span>
                              )}

                              <button
                                  type="button"
                                  aria-label="Go to last page"
                                  onClick={() => {
                                    setIsLoadingApplications(true);
                                    setCurrentPage(totalPages);
                                  }}
                              >
                                {totalPages}
                              </button>
                            </>
                        )}
                      </div>

                      <button
                          type="button"
                          disabled={activePage === totalPages}
                          onClick={() => {
                            setIsLoadingApplications(true);
                            setCurrentPage(activePage + 1);
                          }}
                      >
                        Next
                      </button>
                    </div>
                )}
              </>
          )}
        </div>
      </div>
  );
}
