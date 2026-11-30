import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

import {
    createBaApplicationPayload,
} from "./fixtures/ba.mjs";

import {
    createBatApplicationPayload,
} from "./fixtures/bat.mjs";

import {
    createBptCaregiverApplicationPayload,
} from "./fixtures/bpt.mjs";

import {
    createBweApplicationPayload,
} from "./fixtures/bwe.mjs";

import {
    apiRequest,
    requireApiKey,
    requireAdminApiKey,
    submitApplication,
    recoverApplication,
    getApplicationStatus,
    getAdminApplications,
    getAdminApplication,
    updateAdminApplicationStatus,
    assertSuccessResponse,
    assertErrorResponse,
    assertSubmissionResponse,
    assertRecoveryResponse,
    assertStatusResponse,
    assertSameApplication,
} from "./helpers.mjs";

const TEST_TIMEOUT_MS = 60000;

const APPLICATION_STATUSES = [
    "submitted",
    "under_review",
    "additional_information_required",
    "approved",
    "rejected",
    "cancelled",
];

const ALLOWED_TRANSITIONS = {
    submitted: [
        "under_review",
        "cancelled",
    ],
    under_review: [
        "additional_information_required",
        "approved",
        "rejected",
        "cancelled",
    ],
    additional_information_required: [
        "under_review",
        "cancelled",
    ],
    approved: [],
    rejected: [],
    cancelled: [],
};

const STATUS_PATHS = {
    submitted: [],
    under_review: [
        "under_review",
    ],
    additional_information_required: [
        "under_review",
        "additional_information_required",
    ],
    approved: [
        "under_review",
        "approved",
    ],
    rejected: [
        "under_review",
        "rejected",
    ],
    cancelled: [
        "cancelled",
    ],
};

requireApiKey();
requireAdminApiKey();

assert.notEqual(
    requireApiKey(),
    requireAdminApiKey(),
    "Client and admin API keys must be different"
);

async function createSubmittedApplication(
    createPayload = createBaApplicationPayload
) {
    const payload = createPayload();

    const response = await submitApplication(payload);

    const confirmation = assertSubmissionResponse(
        response,
        payload.programCode,
        201
    );

    assert.equal(confirmation.status, "submitted");

    return {
        payload,
        confirmation,
    };
}

async function assertCurrentApplicationStatus(
    application,
    expectedStatus
) {
    const { payload, confirmation } = application;

    const response = await getApplicationStatus(
        confirmation.id
    );

    const status = assertStatusResponse(
        response,
        confirmation.id,
        payload.programCode,
        expectedStatus
    );

    assert.equal(
        status.referenceNo,
        confirmation.referenceNo
    );

    return status;
}

async function transitionApplication(
    application,
    newStatus
) {
    const { payload, confirmation } = application;

    const previousStatus =
        await assertCurrentApplicationStatus(application);

    const response = await updateAdminApplicationStatus(
        confirmation.id,
        newStatus
    );

    const body = assertSuccessResponse(response, 200);

    assert.ok(body.data);

    assert.equal(
        body.data.id,
        confirmation.id
    );

    assert.equal(
        body.data.program_code,
        payload.programCode
    );

    assert.equal(
        body.data.status,
        newStatus
    );

    assert.equal(
        body.data.reference_no,
        confirmation.referenceNo
    );

    assert.equal(
        body.data.external_reference,
        payload.externalApplicationId
    );

    assert.equal(
        body.data.submitted_at,
        confirmation.submittedAt
    );

    const currentStatus =
        await assertCurrentApplicationStatus(
            application,
            newStatus
        );

    assert.equal(
        body.data.updated_at,
        currentStatus.updatedAt
    );

    assert.ok(
        Date.parse(currentStatus.updatedAt) >
        Date.parse(previousStatus.updatedAt),
        "Status update timestamps must strictly increase"
    );

    return body.data;
}

async function createApplicationAtStatus(
    status,
    createPayload = createBaApplicationPayload
) {
    assert.ok(
        Object.hasOwn(STATUS_PATHS, status),
        `Unsupported test status: ${status}`
    );

    const application = await createSubmittedApplication(
        createPayload
    );

    for (const nextStatus of STATUS_PATHS[status]) {
        await transitionApplication(
            application,
            nextStatus
        );
    }

    await assertCurrentApplicationStatus(
        application,
        status
    );

    return application;
}

function assertConcurrentStatusUpdateResponses(responses) {
    const statuses = responses
        .map((response) => response.status)
        .sort((first, second) => first - second);

    assert.deepEqual(statuses, [200, 409]);

    const successfulResponse = responses.find(
        (response) => response.status === 200
    );

    const conflictingResponse = responses.find(
        (response) => response.status === 409
    );

    const body = assertSuccessResponse(
        successfulResponse,
        200
    );

    assertErrorResponse(
        conflictingResponse,
        409
    );

    assert.ok(body.data);

    return body.data;
}

describe("JKM Mock API - Admin Authentication", {
    timeout: TEST_TIMEOUT_MS,
    concurrency: false,
}, () => {
    it("should reject application listing without admin authentication", async () => {
        const response = await getAdminApplications({
            authenticated: false,
        });

        assertErrorResponse(response, 401);
    });

    it("should reject application listing with an invalid admin API key", async () => {
        const response = await getAdminApplications({
            apiKey: `invalid-admin-${randomUUID()}`,
        });

        assertErrorResponse(response, 401);
    });

    it("should reject application listing with an ordinary client API key", async () => {
        const response = await getAdminApplications({
            apiKey: requireApiKey(),
        });

        assertErrorResponse(response, 401);
    });

    it("should reject unauthenticated individual application retrieval", async () => {
        const application = await createSubmittedApplication();

        const response = await getAdminApplication(
            application.confirmation.id,
            {
                authenticated: false,
            }
        );

        assertErrorResponse(response, 401);
    });

    it("should reject individual application retrieval using a client API key", async () => {
        const application = await createSubmittedApplication();

        const response = await getAdminApplication(
            application.confirmation.id,
            {
                apiKey: requireApiKey(),
            }
        );

        assertErrorResponse(response, 401);
    });

    it("should reject unauthenticated application status updates", async () => {
        const application = await createSubmittedApplication();

        const response = await updateAdminApplicationStatus(
            application.confirmation.id,
            "under_review",
            {
                authenticated: false,
            }
        );

        assertErrorResponse(response, 401);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });

    it("should reject status updates using an invalid admin API key", async () => {
        const application = await createSubmittedApplication();

        const response = await updateAdminApplicationStatus(
            application.confirmation.id,
            "under_review",
            {
                apiKey: `invalid-admin-${randomUUID()}`,
            }
        );

        assertErrorResponse(response, 401);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });

    it("should reject status updates using an ordinary client API key", async () => {
        const application = await createSubmittedApplication();

        const response = await updateAdminApplicationStatus(
            application.confirmation.id,
            "under_review",
            {
                apiKey: requireApiKey(),
            }
        );

        assertErrorResponse(response, 401);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });
});

describe("JKM Mock API - Admin Application Retrieval", {
    timeout: TEST_TIMEOUT_MS,
    concurrency: false,
}, () => {
    it("should retrieve application summaries using admin authentication", async () => {
        const application = await createSubmittedApplication();

        const response = await getAdminApplications({
            query: {
                search: application.confirmation.referenceNo,
            },
        });

        const body = assertSuccessResponse(response, 200);

        assert.ok(
            Array.isArray(body.data),
            "Admin application list must be an array"
        );

        const retrievedApplication = body.data.find(
            (item) => item.id === application.confirmation.id
        );

        assert.ok(
            retrievedApplication,
            "Submitted application must appear in the admin list"
        );

        assert.equal(
            retrievedApplication.status,
            "submitted"
        );

        assert.equal(
            retrievedApplication.program_code,
            application.payload.programCode
        );

        assert.equal(
            retrievedApplication.reference_no,
            application.confirmation.referenceNo
        );

        assert.equal(
            retrievedApplication.external_reference,
            application.payload.externalApplicationId
        );

        assert.equal(
            Object.hasOwn(retrievedApplication, "application_data"),
            false
        );

        assert.ok(body.pagination);
        assert.ok(body.statistics);
    });

    it("should return 404 for a nonexistent application", async () => {
        const response = await getAdminApplication(
            randomUUID()
        );

        assertErrorResponse(response, 404);
    });
});

describe("JKM Mock API - Valid Admin Status Transitions", {
    timeout: TEST_TIMEOUT_MS,
    concurrency: false,
}, () => {
    for (const [currentStatus, nextStatuses] of Object.entries(
        ALLOWED_TRANSITIONS
    )) {
        for (const nextStatus of nextStatuses) {
            it(`should allow ${currentStatus} -> ${nextStatus}`, async () => {
                const application = await createApplicationAtStatus(
                    currentStatus
                );

                await transitionApplication(
                    application,
                    nextStatus
                );

                const response = await getAdminApplication(
                    application.confirmation.id
                );

                const body = assertSuccessResponse(response, 200);

                assert.equal(
                    body.data.status,
                    nextStatus
                );
            });
        }
    }
});

describe("JKM Mock API - Invalid Admin Status Transitions", {
    timeout: TEST_TIMEOUT_MS,
    concurrency: false,
}, () => {
    for (const currentStatus of APPLICATION_STATUSES) {
        const invalidStatuses = APPLICATION_STATUSES.filter(
            (status) =>
                !ALLOWED_TRANSITIONS[currentStatus].includes(status)
        );

        for (const nextStatus of invalidStatuses) {
            it(`should reject ${currentStatus} -> ${nextStatus}`, async () => {
                const application = await createApplicationAtStatus(
                    currentStatus
                );

                const response = await updateAdminApplicationStatus(
                    application.confirmation.id,
                    nextStatus
                );

                assertErrorResponse(response, 409);

                await assertCurrentApplicationStatus(
                    application,
                    currentStatus
                );
            });
        }
    }
});

describe("JKM Mock API - Admin Status Validation", {
    timeout: TEST_TIMEOUT_MS,
    concurrency: false,
}, () => {
    it("should reject an unsupported application status", async () => {
        const application = await createSubmittedApplication();

        const response = await updateAdminApplicationStatus(
            application.confirmation.id,
            "invalid_status"
        );

        const body = assertErrorResponse(response, 400);

        assert.ok(body.errors !== undefined);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });

    it("should reject a missing application status", async () => {
        const application = await createSubmittedApplication();

        const response = await apiRequest(
            `/admin/applications/${encodeURIComponent(
                application.confirmation.id
            )}/status`,
            {
                method: "PATCH",
                admin: true,
                body: {},
            }
        );

        assertErrorResponse(response, 400);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });

    it("should reject a null application status", async () => {
        const application = await createSubmittedApplication();

        const response = await updateAdminApplicationStatus(
            application.confirmation.id,
            null
        );

        assertErrorResponse(response, 400);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });

    it("should reject a numeric application status", async () => {
        const application = await createSubmittedApplication();

        const response = await updateAdminApplicationStatus(
            application.confirmation.id,
            123
        );

        assertErrorResponse(response, 400);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });

    it("should reject an empty application status", async () => {
        const application = await createSubmittedApplication();

        const response = await updateAdminApplicationStatus(
            application.confirmation.id,
            ""
        );

        assertErrorResponse(response, 400);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });

    it("should reject malformed JSON in a status update", async () => {
        const application = await createSubmittedApplication();

        const response = await fetch(
            `http://localhost:8787/api/v1/admin/applications/${
                encodeURIComponent(application.confirmation.id)
            }/status`,
            {
                method: "PATCH",
                headers: {
                    Authorization: `Bearer ${requireAdminApiKey()}`,
                    "Content-Type": "application/json",
                },
                body: '{"status":',
                signal: AbortSignal.timeout(15000),
                redirect: "error",
            }
        );

        assert.equal(response.status, 400);

        const body = await response.json();

        assert.equal(body.success, false);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });

    it("should return 404 when updating a nonexistent application", async () => {
        const response = await updateAdminApplicationStatus(
            randomUUID(),
            "under_review"
        );

        assertErrorResponse(response, 404);
    });

    it("should reject unknown status update fields", async () => {
        const application = await createSubmittedApplication();

        const response = await apiRequest(
            `/admin/applications/${encodeURIComponent(
                application.confirmation.id
            )}/status`,
            {
                method: "PATCH",
                admin: true,
                body: {
                    status: "under_review",
                    unknownField: true,
                },
            }
        );

        const body = assertErrorResponse(response, 400);

        assert.equal(
            body.message,
            "Invalid application status"
        );

        assert.ok(body.errors !== undefined);

        await assertCurrentApplicationStatus(
            application,
            "submitted"
        );
    });
});

describe("JKM Mock API - Application Status Synchronization", {
    timeout: TEST_TIMEOUT_MS,
    concurrency: false,
}, () => {
    const lifecycleScenarios = [
        {
            programCode: "BA",
            createPayload: createBaApplicationPayload,
            statuses: [
                "under_review",
                "approved",
            ],
        },
        {
            programCode: "BAT",
            createPayload: createBatApplicationPayload,
            statuses: [
                "under_review",
                "additional_information_required",
                "under_review",
                "approved",
            ],
        },
        {
            programCode: "BPT",
            createPayload: createBptCaregiverApplicationPayload,
            statuses: [
                "under_review",
                "rejected",
            ],
        },
        {
            programCode: "BWE",
            createPayload: createBweApplicationPayload,
            statuses: [
                "under_review",
                "cancelled",
            ],
        },
    ];

    for (const scenario of lifecycleScenarios) {
        it(`should synchronize the ${scenario.programCode} application lifecycle`, async () => {
            const application = await createSubmittedApplication(
                scenario.createPayload
            );

            const { payload, confirmation } = application;

            let previousUpdatedAt = confirmation.submittedAt;

            for (const nextStatus of scenario.statuses) {
                await transitionApplication(
                    application,
                    nextStatus
                );

                const status = await assertCurrentApplicationStatus(
                    application,
                    nextStatus
                );

                assert.ok(
                    Date.parse(status.updatedAt) >
                    Date.parse(previousUpdatedAt),
                    "Status update timestamps must strictly increase"
                );

                const recoveryResponse = await recoverApplication(
                    payload.externalApplicationId
                );

                const recovered = assertRecoveryResponse(
                    recoveryResponse,
                    scenario.programCode,
                    payload.externalApplicationId
                );

                assertSameApplication(
                    confirmation,
                    recovered
                );

                assert.equal(
                    recovered.status,
                    nextStatus
                );

                assert.equal(
                    recovered.updatedAt,
                    status.updatedAt
                );

                previousUpdatedAt = status.updatedAt;
            }
        });
    }

    it("should preserve the updated status when an application is resubmitted", async () => {
        const application = await createApplicationAtStatus(
            "approved"
        );

        const { payload, confirmation } = application;

        const response = await submitApplication(payload);

        const duplicate = assertSubmissionResponse(
            response,
            payload.programCode,
            200
        );

        assertSameApplication(
            confirmation,
            duplicate
        );

        assert.equal(
            duplicate.status,
            "approved"
        );

        await assertCurrentApplicationStatus(
            application,
            "approved"
        );
    });

    it("should preserve the original submission timestamp after status updates", async () => {
        const application = await createApplicationAtStatus(
            "under_review"
        );

        const { payload, confirmation } = application;

        await transitionApplication(
            application,
            "additional_information_required"
        );

        await transitionApplication(
            application,
            "under_review"
        );

        await transitionApplication(
            application,
            "approved"
        );

        const response = await recoverApplication(
            payload.externalApplicationId
        );

        const recovered = assertRecoveryResponse(
            response,
            payload.programCode,
            payload.externalApplicationId
        );

        assertSameApplication(
            confirmation,
            recovered
        );

        assert.equal(
            recovered.status,
            "approved"
        );
    });
});


describe("JKM Mock API - Concurrent Admin Status Updates", {
    timeout: TEST_TIMEOUT_MS,
    concurrency: false,
}, () => {
    it("should allow only one concurrent conflicting terminal status update", async () => {
        const application = await createApplicationAtStatus(
            "under_review"
        );

        const { payload, confirmation } = application;

        const previousStatus =
            await assertCurrentApplicationStatus(
                application,
                "under_review"
            );

        const responses = await Promise.all([
            updateAdminApplicationStatus(
                confirmation.id,
                "approved"
            ),
            updateAdminApplicationStatus(
                confirmation.id,
                "rejected"
            ),
        ]);

        const updatedApplication =
            assertConcurrentStatusUpdateResponses(responses);

        assert.ok(
            ["approved", "rejected"].includes(
                updatedApplication.status
            )
        );

        assert.equal(
            updatedApplication.id,
            confirmation.id
        );

        assert.equal(
            updatedApplication.program_code,
            payload.programCode
        );

        assert.equal(
            updatedApplication.reference_no,
            confirmation.referenceNo
        );

        assert.equal(
            updatedApplication.external_reference,
            payload.externalApplicationId
        );

        assert.equal(
            updatedApplication.submitted_at,
            confirmation.submittedAt
        );

        const finalStatus =
            await assertCurrentApplicationStatus(
                application,
                updatedApplication.status
            );

        assert.equal(
            finalStatus.updatedAt,
            updatedApplication.updated_at
        );

        assert.ok(
            Date.parse(finalStatus.updatedAt) >
            Date.parse(previousStatus.updatedAt)
        );

        const recoveryResponse = await recoverApplication(
            payload.externalApplicationId
        );

        const recovered = assertRecoveryResponse(
            recoveryResponse,
            payload.programCode,
            payload.externalApplicationId
        );

        assertSameApplication(
            confirmation,
            recovered
        );

        assert.equal(
            recovered.status,
            finalStatus.status
        );

        assert.equal(
            recovered.updatedAt,
            finalStatus.updatedAt
        );
    });

    it("should allow only one concurrent identical status update", async () => {
        const application = await createSubmittedApplication();

        const { payload, confirmation } = application;

        const previousStatus =
            await assertCurrentApplicationStatus(
                application,
                "submitted"
            );

        const responses = await Promise.all([
            updateAdminApplicationStatus(
                confirmation.id,
                "under_review"
            ),
            updateAdminApplicationStatus(
                confirmation.id,
                "under_review"
            ),
        ]);

        const updatedApplication =
            assertConcurrentStatusUpdateResponses(responses);

        assert.equal(
            updatedApplication.id,
            confirmation.id
        );

        assert.equal(
            updatedApplication.program_code,
            payload.programCode
        );

        assert.equal(
            updatedApplication.status,
            "under_review"
        );

        assert.equal(
            updatedApplication.reference_no,
            confirmation.referenceNo
        );

        assert.equal(
            updatedApplication.external_reference,
            payload.externalApplicationId
        );

        assert.equal(
            updatedApplication.submitted_at,
            confirmation.submittedAt
        );

        const finalStatus =
            await assertCurrentApplicationStatus(
                application,
                "under_review"
            );

        assert.equal(
            finalStatus.updatedAt,
            updatedApplication.updated_at
        );

        assert.ok(
            Date.parse(finalStatus.updatedAt) >
            Date.parse(previousStatus.updatedAt)
        );
    });
});

describe("JKM Mock API - Admin Application Pagination", {
    timeout: TEST_TIMEOUT_MS,
    concurrency: false,
}, () => {
    async function retrieveApplications(query = {}) {
        const response = await getAdminApplications({
            query,
        });

        const body = assertSuccessResponse(response, 200);

        assert.ok(Array.isArray(body.data));
        assert.ok(body.pagination);
        assert.ok(body.statistics);

        assert.ok(
            Number.isSafeInteger(body.pagination.page)
        );

        assert.ok(
            Number.isSafeInteger(body.pagination.limit)
        );

        assert.ok(
            Number.isSafeInteger(body.pagination.total)
        );

        assert.ok(
            Number.isSafeInteger(body.pagination.totalPages)
        );

        assert.ok(body.pagination.page >= 1);
        assert.ok(body.pagination.limit >= 1);
        assert.ok(body.pagination.limit <= 20);
        assert.ok(body.pagination.total >= 0);
        assert.ok(body.pagination.totalPages >= 1);

        assert.equal(
            body.pagination.totalPages,
            Math.max(
                1,
                Math.ceil(
                    body.pagination.total /
                    body.pagination.limit
                )
            )
        );

        assert.ok(
            body.pagination.page <=
            body.pagination.totalPages
        );

        assert.ok(
            body.data.length <= body.pagination.limit
        );

        const expectedLength = Math.min(
            body.pagination.limit,
            Math.max(
                0,
                body.pagination.total -
                (
                    (body.pagination.page - 1) *
                    body.pagination.limit
                )
            )
        );

        assert.equal(
            body.data.length,
            expectedLength
        );

        return body;
    }

    it("should return default pagination metadata", async () => {
        const body = await retrieveApplications();

        assert.equal(body.pagination.page, 1);
        assert.equal(body.pagination.limit, 10);

        assert.equal(
            body.pagination.total,
            body.statistics.total
        );
    });

    it("should support a custom page size", async () => {
        const body = await retrieveApplications({
            page: 1,
            limit: 5,
        });

        assert.equal(body.pagination.page, 1);
        assert.equal(body.pagination.limit, 5);
        assert.ok(body.data.length <= 5);
    });

    it("should cap the maximum page size at 20", async () => {
        const body = await retrieveApplications({
            page: 1,
            limit: 1000,
        });

        assert.equal(body.pagination.limit, 20);
        assert.ok(body.data.length <= 20);
    });

    const invalidPaginationScenarios = [
        ["zero", 0, 0],
        ["negative", -1, -5],
        ["fractional", 1.5, 2.5],
        ["nonnumeric", "invalid", "invalid"],
        ["unsafe integer", "9007199254740992", "9007199254740992"],
    ];

    for (const [label, page, limit] of invalidPaginationScenarios) {
        it(`should use safe defaults for ${label} pagination`, async () => {
            const body = await retrieveApplications({
                page,
                limit,
            });

            assert.equal(body.pagination.page, 1);
            assert.equal(body.pagination.limit, 10);
        });
    }

    it("should retrieve consecutive pages without duplicate applications", async () => {
        for (let index = 0; index < 3; index++) {
            await createSubmittedApplication();
        }

        const firstPage = await retrieveApplications({
            page: 1,
            limit: 2,
        });

        const secondPage = await retrieveApplications({
            page: 2,
            limit: 2,
        });

        assert.equal(firstPage.pagination.page, 1);
        assert.equal(secondPage.pagination.page, 2);

        assert.equal(
            firstPage.pagination.total,
            secondPage.pagination.total
        );

        assert.equal(firstPage.data.length, 2);
        assert.ok(secondPage.data.length > 0);

        const firstPageIds = new Set(
            firstPage.data.map((item) => item.id)
        );

        for (const application of secondPage.data) {
            assert.equal(
                firstPageIds.has(application.id),
                false,
                "Consecutive pages must not contain duplicate applications"
            );
        }
    });

    it("should clamp an out-of-range page to the last page", async () => {
        const body = await retrieveApplications({
            page: 1000000,
            limit: 10,
        });

        assert.equal(
            body.pagination.page,
            body.pagination.totalPages
        );
    });

    it("should search by application reference number", async () => {
        const application = await createSubmittedApplication();

        const body = await retrieveApplications({
            search: application.confirmation.referenceNo,
        });

        assert.ok(
            body.data.some(
                (item) =>
                    item.id === application.confirmation.id
            )
        );

        for (const item of body.data) {
            assert.ok(
                item.reference_no.toLowerCase().includes(
                    application.confirmation.referenceNo.toLowerCase()
                ) ||
                item.applicant_name.toLowerCase().includes(
                    application.confirmation.referenceNo.toLowerCase()
                ) ||
                (item.applicant_identification_no ?? "")
                    .toLowerCase()
                    .includes(
                        application.confirmation.referenceNo.toLowerCase()
                    )
            );
        }
    });

    it("should search applicant names case-insensitively", async () => {
        const application = await createSubmittedApplication();

        const search =
            application.payload.applicantName.toUpperCase();

        const body = await retrieveApplications({
            search,
            limit: 20,
        });

        assert.ok(body.pagination.total > 0);

        for (const item of body.data) {
            assert.ok(
                item.applicant_name.toLowerCase().includes(
                    search.toLowerCase()
                ) ||
                item.reference_no.toLowerCase().includes(
                    search.toLowerCase()
                ) ||
                (item.applicant_identification_no ?? "")
                    .toLowerCase()
                    .includes(search.toLowerCase())
            );
        }
    });

    it("should search by applicant identification number", async () => {
        const application = await createSubmittedApplication();

        const search =
            application.payload.applicantIdentificationNo;

        assert.ok(search);

        const body = await retrieveApplications({
            search,
            limit: 20,
        });

        assert.ok(body.pagination.total > 0);

        for (const item of body.data) {
            assert.ok(
                (item.applicant_identification_no ?? "")
                    .includes(search) ||
                item.applicant_name.includes(search) ||
                item.reference_no.includes(search)
            );
        }
    });

    it("should trim whitespace from search input", async () => {
        const application = await createSubmittedApplication();

        const referenceNo =
            application.confirmation.referenceNo;

        const normal = await retrieveApplications({
            search: referenceNo,
        });

        const padded = await retrieveApplications({
            search: `  ${referenceNo}  `,
        });

        assert.deepEqual(normal.data, padded.data);
        assert.deepEqual(
            normal.pagination,
            padded.pagination
        );
    });

    it("should treat SQL wildcard characters as literal search input", async () => {
        for (const search of ["%", "_"]) {
            const body = await retrieveApplications({
                search,
            });

            for (const item of body.data) {
                assert.ok(
                    [
                        item.reference_no,
                        item.applicant_name,
                        item.applicant_identification_no,
                    ].some(
                        (value) =>
                            typeof value === "string" &&
                            value.includes(search)
                    )
                );
            }
        }
    });

    const programmeScenarios = [
        ["BA", createBaApplicationPayload],
        ["BAT", createBatApplicationPayload],
        ["BPT", createBptCaregiverApplicationPayload],
        ["BWE", createBweApplicationPayload],
    ];

    for (const [programCode, createPayload] of programmeScenarios) {
        it(`should filter applications by ${programCode}`, async () => {
            await createSubmittedApplication(createPayload);

            const body = await retrieveApplications({
                programCode,
            });

            assert.ok(body.pagination.total > 0);
            assert.ok(body.data.length > 0);

            for (const item of body.data) {
                assert.equal(
                    item.program_code,
                    programCode
                );
            }
        });
    }

    for (const status of APPLICATION_STATUSES) {
        it(`should filter applications by ${status} status`, async () => {
            const body = await retrieveApplications({
                status,
            });

            for (const item of body.data) {
                assert.equal(item.status, status);
            }
        });
    }

    it("should combine search, programme and status filters", async () => {
        const application = await createSubmittedApplication(
            createBweApplicationPayload
        );

        const body = await retrieveApplications({
            search: application.confirmation.referenceNo,
            programCode: "BWE",
            status: "submitted",
        });

        assert.ok(
            body.data.some(
                (item) =>
                    item.id === application.confirmation.id
            )
        );

        for (const item of body.data) {
            assert.equal(item.program_code, "BWE");
            assert.equal(item.status, "submitted");
        }
    });

    it("should return no results for conflicting filters", async () => {
        const application = await createSubmittedApplication(
            createBweApplicationPayload
        );

        const body = await retrieveApplications({
            search: application.confirmation.referenceNo,
            programCode: "BWE",
            status: "approved",
        });

        assert.deepEqual(body.data, []);
        assert.equal(body.pagination.total, 0);
    });

    it("should return valid pagination metadata for empty results", async () => {
        const body = await retrieveApplications({
            search: randomUUID(),
            page: 10,
            limit: 5,
        });

        assert.deepEqual(body.data, []);
        assert.equal(body.pagination.total, 0);
        assert.equal(body.pagination.page, 1);
        assert.equal(body.pagination.limit, 5);
        assert.equal(body.pagination.totalPages, 1);
    });

    it("should reject an unsupported programme filter", async () => {
        const response = await getAdminApplications({
            query: {
                programCode: "INVALID",
            },
        });

        assert.equal(response.status, 400);
        assert.equal(response.data.success, false);
    });

    it("should reject an unsupported status filter", async () => {
        const response = await getAdminApplications({
            query: {
                status: "INVALID",
            },
        });

        assert.equal(response.status, 400);
        assert.equal(response.data.success, false);
    });

    it("should reject search input exceeding 150 characters", async () => {
        const response = await getAdminApplications({
            query: {
                search: "a".repeat(151),
            },
        });

        assert.equal(response.status, 400);
        assert.equal(response.data.success, false);
    });

    it("should preserve global statistics when filtering applications", async () => {
        const unfiltered = await retrieveApplications();

        const filtered = await retrieveApplications({
            programCode: "BWE",
            status: "submitted",
        });

        const empty = await retrieveApplications({
            search: randomUUID(),
        });

        assert.deepEqual(
            filtered.statistics,
            unfiltered.statistics
        );

        assert.deepEqual(
            empty.statistics,
            unfiltered.statistics
        );

        assert.equal(
            unfiltered.statistics.total,
            unfiltered.pagination.total
        );

        for (const key of [
            "total",
            "submitted",
            "underReview",
            "approved",
        ]) {
            assert.ok(
                Number.isSafeInteger(
                    unfiltered.statistics[key]
                )
            );

            assert.ok(
                unfiltered.statistics[key] >= 0
            );
        }

        assert.ok(
            unfiltered.statistics.submitted +
            unfiltered.statistics.underReview +
            unfiltered.statistics.approved <=
            unfiltered.statistics.total
        );
    });

    it("should exclude application_data from listing summaries", async () => {
        const application = await createSubmittedApplication(
            createBweApplicationPayload
        );

        const body = await retrieveApplications({
            search: application.confirmation.referenceNo,
        });

        assert.ok(body.data.length > 0);

        for (const item of body.data) {
            assert.equal(
                Object.hasOwn(item, "application_data"),
                false
            );

            assert.ok(item.id);
            assert.ok(item.reference_no);
            assert.ok(item.program_code);
            assert.ok(item.status);
            assert.ok(item.submitted_at);
        }
    });

    it("should retain complete application_data in individual application details", async () => {
        const application = await createSubmittedApplication(
            createBweApplicationPayload
        );

        const listing = await retrieveApplications({
            search: application.confirmation.referenceNo,
        });

        const summary = listing.data.find(
            (item) =>
                item.id === application.confirmation.id
        );

        assert.ok(summary);

        assert.equal(
            Object.hasOwn(summary, "application_data"),
            false
        );

        const response = await getAdminApplication(
            summary.id
        );

        const body = assertSuccessResponse(response, 200);

        assert.equal(body.data.id, summary.id);

        assert.equal(
            body.data.reference_no,
            summary.reference_no
        );

        assert.equal(
            body.data.program_code,
            summary.program_code
        );

        assert.ok(
            Object.hasOwn(body.data, "application_data")
        );

        const applicationData =
            typeof body.data.application_data === "string"
                ? JSON.parse(body.data.application_data)
                : body.data.application_data;

        assert.deepEqual(
            applicationData,
            application.payload.applicationData
        );
    });
});
