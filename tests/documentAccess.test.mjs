import assert from "node:assert/strict";
import {
    describe,
    it,
    before,
} from "node:test";
import { randomUUID } from "node:crypto";

import {
    requireApiKey,
    getApiHealth,
    getDatabaseHealth,
    submitApplication,
    getAdminApplication,
    getSupportingDocumentAccess,
    loginAdmin,
    extractSessionCookie,
    logoutAdmin,
    assertSuccessResponse,
    assertErrorResponse,
    assertNonEmptyString,
    assertNoStore,
    assertRetryAfter,
} from "./helpers.mjs";

import {
    createSupportingDocument,
} from "./fixtures/common.mjs";

import {
    createBaApplicationData,
    createBaApplicationPayload,
} from "./fixtures/ba.mjs";

let applicationId;
let secondApplicationId;
let applicationWithoutDocumentsId;
let legacyApplicationId;

let document;
let secondDocument;

// Create an application in the local test database
async function createTestApplication(applicationData) {
    const payload = createBaApplicationPayload(applicationData);

    const response = await submitApplication(payload);

    const result = assertSuccessResponse(
        response,
        201
    );

    assertNonEmptyString(
        result.data.id,
        "Application ID"
    );

    assertNonEmptyString(
        result.data.referenceNo,
        "Reference number"
    );

    assert.equal(
        result.data.status,
        "submitted"
    );

    return result.data.id;
}

// Validate unsuccessful document access responses
function assertDocumentAccessFailure(
    response,
    expectedStatus
) {
    const result = assertErrorResponse(
        response,
        expectedStatus
    );

    assertNoStore(response);

    assert.equal(
        result.data,
        undefined,
        "Failed requests must not return document access data"
    );

    assert.equal(
        result.signedUrl,
        undefined,
        "Failed requests must not expose signed URLs"
    );

    return result;
}

describe("JKM Supporting Document Access API", () => {
    before(async () => {
        // Verify the isolated Worker and database
        assertSuccessResponse(
            await getApiHealth()
        );

        const databaseHealth = assertSuccessResponse(
            await getDatabaseHealth()
        );

        assert.equal(
            databaseHealth.data.connected,
            1
        );

        document = createSupportingDocument();

        secondDocument = createSupportingDocument({
            requirementType: "identity_document",
            documentType: "identity_document",
            originalFilename: "test-identity.pdf",
        });

        applicationId = await createTestApplication(
            createBaApplicationData({
                supportingDocuments: [document],
            })
        );

        secondApplicationId = await createTestApplication(
            createBaApplicationData({
                supportingDocuments: [secondDocument],
            })
        );

        applicationWithoutDocumentsId =
            await createTestApplication(
                createBaApplicationData({
                    supportingDocuments: [],
                })
            );

        const legacyApplicationData =
            createBaApplicationData();

        delete legacyApplicationData.supportingDocuments;

        legacyApplicationId =
            await createTestApplication(
                legacyApplicationData
            );
    });

    describe("Administrator Authentication", () => {
        it("should reject unauthenticated document access requests", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    document.documentId,
                    {
                        authenticated: false,
                    }
                );

            assertDocumentAccessFailure(
                response,
                401
            );
        });

        it("should reject invalid administrator API keys", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    document.documentId,
                    {
                        apiKey: "invalid-admin-key",
                    }
                );

            assertDocumentAccessFailure(
                response,
                401
            );
        });

        it("should reject applicant API keys", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    document.documentId,
                    {
                        apiKey: requireApiKey(),
                    }
                );

            assertDocumentAccessFailure(
                response,
                401
            );
        });

        it("should accept valid administrator API keys", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    document.documentId
                );

            const result =
                assertDocumentAccessFailure(
                    response,
                    503
                );

            assert.equal(
                result.message,
                "Document access is not configured"
            );
        });

        it("should accept valid administrator session cookies", async () => {
            const loginResponse =
                await loginAdmin();

            assertSuccessResponse(loginResponse);

            const cookie =
                extractSessionCookie(loginResponse);

            try {
                const response =
                    await getSupportingDocumentAccess(
                        applicationId,
                        document.documentId,
                        {
                            authenticated: false,
                            headers: {
                                Cookie: cookie,
                            },
                        }
                    );

                const result =
                    assertDocumentAccessFailure(
                        response,
                        503
                    );

                assert.equal(
                    result.message,
                    "Document access is not configured"
                );
            } finally {
                assertSuccessResponse(
                    await logoutAdmin(cookie)
                );
            }
        });

        it("should reject invalid administrator session cookies", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    document.documentId,
                    {
                        authenticated: false,
                        headers: {
                            Cookie:
                                "jkm_admin_session=invalid-session-token",
                        },
                    }
                );

            assertDocumentAccessFailure(
                response,
                401
            );
        });

        it("should reject administrator sessions after logout", async () => {
            const loginResponse =
                await loginAdmin();

            assertSuccessResponse(loginResponse);

            const cookie =
                extractSessionCookie(loginResponse);

            assertSuccessResponse(
                await logoutAdmin(cookie)
            );

            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    document.documentId,
                    {
                        authenticated: false,
                        headers: {
                            Cookie: cookie,
                        },
                    }
                );

            assertDocumentAccessFailure(
                response,
                401
            );
        });
    });

    describe("Request Validation", () => {
        it("should reject invalid application IDs", async () => {
            const response =
                await getSupportingDocumentAccess(
                    "invalid-application-id",
                    document.documentId
                );

            assertDocumentAccessFailure(
                response,
                400
            );
        });

        it("should reject invalid document IDs", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    "invalid-document-id"
                );

            assertDocumentAccessFailure(
                response,
                400
            );
        });

        it("should reject requests with both IDs invalid", async () => {
            const response =
                await getSupportingDocumentAccess(
                    "invalid-application-id",
                    "invalid-document-id"
                );

            assertDocumentAccessFailure(
                response,
                400
            );
        });

        it("should authenticate requests before validating IDs", async () => {
            const response =
                await getSupportingDocumentAccess(
                    "invalid-application-id",
                    "invalid-document-id",
                    {
                        authenticated: false,
                    }
                );

            assertDocumentAccessFailure(
                response,
                401
            );
        });
    });

    describe("Application and Document Associations", () => {
        it("should reject nonexistent applications", async () => {
            const response =
                await getSupportingDocumentAccess(
                    randomUUID(),
                    document.documentId
                );

            assertDocumentAccessFailure(
                response,
                404
            );
        });

        it("should reject nonexistent supporting documents", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    randomUUID()
                );

            assertDocumentAccessFailure(
                response,
                404
            );
        });

        it("should reject documents associated with another application", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    secondDocument.documentId
                );

            assertDocumentAccessFailure(
                response,
                404
            );
        });

        it("should reject cross-application document access in both directions", async () => {
            const response =
                await getSupportingDocumentAccess(
                    secondApplicationId,
                    document.documentId
                );

            assertDocumentAccessFailure(
                response,
                404
            );
        });

        it("should reject applications with no supporting documents", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationWithoutDocumentsId,
                    document.documentId
                );

            assertDocumentAccessFailure(
                response,
                404
            );
        });

        it("should reject legacy applications without document metadata", async () => {
            const response =
                await getSupportingDocumentAccess(
                    legacyApplicationId,
                    document.documentId
                );

            assertDocumentAccessFailure(
                response,
                404
            );
        });

        it("should accept documents associated with the correct application", async () => {
            const response =
                await getSupportingDocumentAccess(
                    secondApplicationId,
                    secondDocument.documentId
                );

            const result =
                assertDocumentAccessFailure(
                    response,
                    503
                );

            assert.equal(
                result.message,
                "Document access is not configured"
            );
        });
    });

    describe("Document Metadata Preservation", () => {
        it("should preserve submitted supporting document metadata", async () => {
            const response =
                await getAdminApplication(
                    applicationId
                );

            const result =
                assertSuccessResponse(response);

            const storedData =
                typeof result.data.application_data === "string"
                    ? JSON.parse(result.data.application_data)
                    : result.data.application_data;

            assert.deepEqual(
                storedData.supportingDocuments,
                [document]
            );
        });

        it("should not store signed URLs or storage paths in document metadata", async () => {
            const response =
                await getAdminApplication(
                    applicationId
                );

            const result =
                assertSuccessResponse(response);

            const storedData =
                typeof result.data.application_data === "string"
                    ? JSON.parse(result.data.application_data)
                    : result.data.application_data;

            const storedDocument =
                storedData.supportingDocuments[0];

            assert.equal(
                storedDocument.signedUrl,
                undefined
            );

            assert.equal(
                storedDocument.storagePath,
                undefined
            );

            assert.equal(
                storedDocument.token,
                undefined
            );

            assert.equal(
                storedDocument.documentAccessSecret,
                undefined
            );
        });
    });

    describe("Document Access Rate Limiting", () => {
        it("should enforce the Worker document access rate limit", async () => {
            const responses = [];

            // Use an isolated synthetic client IP
            const headers = {
                "CF-Connecting-IP":
                    `198.19.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 254) + 1}`,
            };

            // Request more than the configured limit
            for (let index = 0; index < 21; index++) {
                const response =
                    await getSupportingDocumentAccess(
                        applicationId,
                        document.documentId,
                        { headers }
                    );

                responses.push(response);
            }

            const limitedResponses =
                responses.filter(
                    (response) =>
                        response.status === 429
                );

            assert.equal(
                limitedResponses.length,
                1,
                "Expected exactly one rate-limited response"
            );

            assert.equal(
                responses.filter(
                    (response) => response.status === 503
                ).length,
                20
            );

            assert.equal(
                responses[20].status,
                429
            );

            for (const response of responses) {
                if (response.status === 429) {
                    assertDocumentAccessFailure(
                        response,
                        429
                    );

                    assertRetryAfter(
                        response,
                        60
                    );
                } else {
                    assertDocumentAccessFailure(
                        response,
                        503
                    );
                }
            }
        });

        it("should maintain authentication requirements after rate limiting", async () => {
            const response =
                await getSupportingDocumentAccess(
                    applicationId,
                    document.documentId,
                    {
                        authenticated: false,
                        headers: {
                            "CF-Connecting-IP":
                                "192.0.2.100",
                        },
                    }
                );

            assertDocumentAccessFailure(
                response,
                401
            );
        });
    });
});
