import assert from "node:assert/strict";
import {
    describe,
    it,
    before,
    after,
    afterEach,
    mock,
} from "node:test";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";

import {
    createSupportingDocument,
} from "./fixtures/common.mjs";

import {
    createBaApplicationData,
} from "./fixtures/ba.mjs";

import {
    TEST_DOCUMENT_ACCESS_URL,
    TEST_DOCUMENT_ACCESS_SECRET,
    createStoredJkmApplication,
    createDocumentAccessEnv,
    createDocumentAccessResponse,
} from "./fixtures/documentAccess.mjs";

let vite;
let requestSupportingDocumentAccess;
let DocumentAccessError;

// Create an application with an associated document
function createTestContext() {
    const document = createSupportingDocument();

    const applicationData = createBaApplicationData({
        supportingDocuments: [document],
    });

    const application =
        createStoredJkmApplication(applicationData);

    const env = createDocumentAccessEnv();

    return {
        document,
        applicationData,
        application,
        env,
    };
}

// Mock an upstream JSON response
function mockUpstreamResponse(
    body,
    status = 200,
    headers = {}
) {
    return mock.method(
        globalThis,
        "fetch",
        async () =>
            new Response(JSON.stringify(body), {
                status,
                headers: {
                    "Content-Type": "application/json",
                    ...headers,
                },
            })
    );
}

// Validate document access errors
async function assertDocumentAccessError(
    operation,
    expectedStatus,
    expectedRetryAfter
) {
    await assert.rejects(operation, (error) => {
        assert.ok(error instanceof DocumentAccessError);

        assert.equal(
            error.status,
            expectedStatus
        );

        assert.ok(error.message.trim().length > 0);

        assert.equal(
            error.retryAfterSeconds,
            expectedRetryAfter
        );

        return true;
    });
}

describe("JKM Supporting Document Access Service", () => {
    before(async () => {
        vite = await createServer({
            configFile: false,
            server: {
                middlewareMode: true,
                watch: null,
                hmr: false,
            },
            appType: "custom",
        });

        const service = await vite.ssrLoadModule(
            "/worker/services/documentAccessService.ts"
        );

        requestSupportingDocumentAccess =
            service.requestSupportingDocumentAccess;

        DocumentAccessError =
            service.DocumentAccessError;
    });

    afterEach(() => {
        mock.restoreAll();
    });

    after(async () => {
        if (vite) {
            await vite.close();
        }
    });

    describe("Document Association Validation", () => {
        it("should reject applications without stored application data", async () => {
            const { application, document, env } =
                createTestContext();

            application.application_data = null;

            const fetchMock = mockUpstreamResponse({});

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                ),
                404
            );

            assert.equal(fetchMock.mock.callCount(), 0);
        });

        it("should reject malformed stored application JSON", async () => {
            const { application, document, env } =
                createTestContext();

            application.application_data = "{invalid-json";

            const fetchMock = mockUpstreamResponse({});

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                ),
                502
            );

            assert.equal(fetchMock.mock.callCount(), 0);
        });

        it("should reject invalid stored application structures", async () => {
            const {
                application,
                applicationData,
                document,
                env,
            } = createTestContext();

            applicationData.schemaVersion = 999;

            application.application_data =
                JSON.stringify(applicationData);

            const fetchMock = mockUpstreamResponse({});

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                ),
                502
            );

            assert.equal(fetchMock.mock.callCount(), 0);
        });

        it("should reject applications without supporting document metadata", async () => {
            const {
                application,
                applicationData,
                document,
                env,
            } = createTestContext();

            delete applicationData.supportingDocuments;

            application.application_data =
                JSON.stringify(applicationData);

            const fetchMock = mockUpstreamResponse({});

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                ),
                404
            );

            assert.equal(fetchMock.mock.callCount(), 0);
        });

        it("should reject applications with an empty document list", async () => {
            const {
                application,
                applicationData,
                document,
                env,
            } = createTestContext();

            applicationData.supportingDocuments = [];

            application.application_data =
                JSON.stringify(applicationData);

            const fetchMock = mockUpstreamResponse({});

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                ),
                404
            );

            assert.equal(fetchMock.mock.callCount(), 0);
        });

        it("should reject documents not associated with the application", async () => {
            const { application, env } =
                createTestContext();

            const fetchMock = mockUpstreamResponse({});

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    randomUUID()
                ),
                404
            );

            assert.equal(fetchMock.mock.callCount(), 0);
        });
    });

    describe("Document Access Configuration", () => {
        const invalidConfigurations = [
            {
                name: "missing endpoint",
                overrides: {
                    DOCUMENT_ACCESS_URL: undefined,
                },
            },
            {
                name: "empty endpoint",
                overrides: {
                    DOCUMENT_ACCESS_URL: "",
                },
            },
            {
                name: "whitespace endpoint",
                overrides: {
                    DOCUMENT_ACCESS_URL: "   ",
                },
            },
            {
                name: "missing secret",
                overrides: {
                    DOCUMENT_ACCESS_SECRET: undefined,
                },
            },
            {
                name: "empty secret",
                overrides: {
                    DOCUMENT_ACCESS_SECRET: "",
                },
            },
            {
                name: "malformed endpoint",
                overrides: {
                    DOCUMENT_ACCESS_URL: "invalid-url",
                },
            },
            {
                name: "insecure HTTP endpoint",
                overrides: {
                    DOCUMENT_ACCESS_URL:
                        "http://bantuanku.example.test/access",
                },
            },
            {
                name: "endpoint containing credentials",
                overrides: {
                    DOCUMENT_ACCESS_URL:
                        "https://user:password@bantuanku.example.test/access",
                },
            },
        ];

        for (const {
            name,
            overrides,
        } of invalidConfigurations) {
            it(`should reject configuration with ${name}`, async () => {
                const { application, document } =
                    createTestContext();

                const env =
                    createDocumentAccessEnv(overrides);

                const fetchMock =
                    mockUpstreamResponse({});

                await assertDocumentAccessError(
                    () => requestSupportingDocumentAccess(
                        env,
                        application,
                        document.documentId
                    ),
                    503
                );

                assert.equal(
                    fetchMock.mock.callCount(),
                    0
                );
            });
        }
    });

    describe("Successful Document Access", () => {
        it("should return a validated document access result", async () => {
            const { application, document, env } =
                createTestContext();

            const upstreamResponse =
                createDocumentAccessResponse(document);

            const fetchMock =
                mockUpstreamResponse(upstreamResponse);

            const result =
                await requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                );

            assert.deepEqual(
                result,
                upstreamResponse.data
            );

            assert.equal(fetchMock.mock.callCount(), 1);
        });

        it("should send the correct provider authentication and request payload", async () => {
            const { application, document, env } =
                createTestContext();

            const fetchMock = mockUpstreamResponse(
                createDocumentAccessResponse(document)
            );

            await requestSupportingDocumentAccess(
                env,
                application,
                document.documentId
            );

            assert.equal(fetchMock.mock.callCount(), 1);

            const [url, options] =
                fetchMock.mock.calls[0].arguments;

            assert.equal(
                url,
                TEST_DOCUMENT_ACCESS_URL
            );

            assert.equal(options.method, "POST");

            const headers = new Headers(options.headers);

            assert.equal(
                headers.get("Content-Type"),
                "application/json"
            );

            assert.equal(
                headers.get("X-Document-Access-Secret"),
                TEST_DOCUMENT_ACCESS_SECRET
            );

            assert.deepEqual(
                JSON.parse(options.body),
                {
                    provider: "jkm",
                    externalApplicationId:
                    application.external_reference,
                    providerApplicationId: application.id,
                    documentId: document.documentId,
                }
            );

            assert.equal(options.redirect, "manual");

            assert.ok(
                options.signal instanceof AbortSignal
            );
        });

        const supportedTypes = [
            {
                mimeType: "application/pdf",
                extension: "pdf",
            },
            {
                mimeType: "image/jpeg",
                extension: "jpg",
            },
            {
                mimeType: "image/png",
                extension: "png",
            },
        ];

        for (const {
            mimeType,
            extension,
        } of supportedTypes) {
            it(`should accept ${mimeType} documents`, async () => {
                const document = createSupportingDocument({
                    mimeType,
                    originalFilename:
                        `test-document.${extension}`,
                });

                const applicationData =
                    createBaApplicationData({
                        supportingDocuments: [document],
                    });

                const application =
                    createStoredJkmApplication(
                        applicationData
                    );

                const env = createDocumentAccessEnv();

                const upstreamResponse =
                    createDocumentAccessResponse(document);

                const signedUrl = new URL(
                    upstreamResponse.data.signedUrl
                );

                signedUrl.pathname =
                    signedUrl.pathname.replace(
                        /\.pdf$/,
                        `.${extension}`
                    );

                upstreamResponse.data.signedUrl =
                    signedUrl.toString();

                mockUpstreamResponse(upstreamResponse);

                const result =
                    await requestSupportingDocumentAccess(
                        env,
                        application,
                        document.documentId
                    );

                assert.equal(result.mimeType, mimeType);

                assert.equal(
                    result.originalFilename,
                    document.originalFilename
                );

                assert.equal(
                    result.signedUrl,
                    upstreamResponse.data.signedUrl
                );
            });
        }

        it("should request fresh access for repeated document requests", async () => {
            const { application, document, env } =
                createTestContext();

            const firstResponse =
                createDocumentAccessResponse(document);

            const secondResponse =
                createDocumentAccessResponse(document);

            const secondUrl = new URL(
                secondResponse.data.signedUrl
            );

            secondUrl.searchParams.set(
                "token",
                "second-synthetic-token"
            );

            secondResponse.data.signedUrl =
                secondUrl.toString();

            let requestCount = 0;

            const fetchMock = mock.method(
                globalThis,
                "fetch",
                async () => {
                    requestCount += 1;

                    return Response.json(
                        requestCount === 1
                            ? firstResponse
                            : secondResponse
                    );
                }
            );

            const first =
                await requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                );

            const second =
                await requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                );

            assert.equal(fetchMock.mock.callCount(), 2);

            assert.notEqual(
                first.signedUrl,
                second.signedUrl
            );
        });
    });

    describe("Upstream Error Handling", () => {
        const upstreamErrors = [
            {
                upstreamStatus: 404,
                expectedStatus: 404,
            },
            {
                upstreamStatus: 422,
                expectedStatus: 422,
            },
            {
                upstreamStatus: 400,
                expectedStatus: 502,
            },
            {
                upstreamStatus: 401,
                expectedStatus: 502,
            },
            {
                upstreamStatus: 403,
                expectedStatus: 502,
            },
            {
                upstreamStatus: 500,
                expectedStatus: 502,
            },
            {
                upstreamStatus: 502,
                expectedStatus: 502,
            },
            {
                upstreamStatus: 302,
                expectedStatus: 502,
            },
        ];

        for (const {
            upstreamStatus,
            expectedStatus,
        } of upstreamErrors) {
            it(`should map upstream HTTP ${upstreamStatus} to HTTP ${expectedStatus}`, async () => {
                const { application, document, env } =
                    createTestContext();

                mockUpstreamResponse(
                    {
                        success: false,
                        message: "Synthetic upstream error",
                    },
                    upstreamStatus
                );

                await assertDocumentAccessError(
                    () => requestSupportingDocumentAccess(
                        env,
                        application,
                        document.documentId
                    ),
                    expectedStatus
                );
            });
        }

        it("should handle network failures", async () => {
            const { application, document, env } =
                createTestContext();

            mock.method(
                globalThis,
                "fetch",
                async () => {
                    throw new TypeError("Network failure");
                }
            );

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                ),
                502
            );
        });

        it("should reject non-JSON upstream responses", async () => {
            const { application, document, env } =
                createTestContext();

            mock.method(
                globalThis,
                "fetch",
                async () =>
                    new Response("Invalid JSON", {
                        status: 200,
                    })
            );

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                ),
                502
            );
        });

        it("should abort timed-out upstream requests", async () => {
            const { application, document, env } =
                createTestContext();

            const originalSetTimeout =
                globalThis.setTimeout;

            // Shorten only the document access timeout
            mock.method(
                globalThis,
                "setTimeout",
                (callback, delay, ...args) =>
                    originalSetTimeout(
                        callback,
                        delay === 10000 ? 10 : delay,
                        ...args
                    )
            );

            mock.method(
                globalThis,
                "fetch",
                async (_url, options) =>
                    new Promise((resolve, reject) => {
                        const signal = options.signal;

                        if (signal.aborted) {
                            reject(signal.reason);
                            return;
                        }

                        signal.addEventListener(
                            "abort",
                            () => reject(signal.reason),
                            { once: true }
                        );
                    })
            );

            await assertDocumentAccessError(
                () => requestSupportingDocumentAccess(
                    env,
                    application,
                    document.documentId
                ),
                504
            );
        });
    });

    describe("Upstream Rate Limiting", () => {
        for (const status of [429, 503]) {
            it(`should preserve HTTP ${status} and Retry-After`, async () => {
                const { application, document, env } =
                    createTestContext();

                mockUpstreamResponse(
                    { success: false },
                    status,
                    {
                        "Retry-After": "25",
                    }
                );

                await assertDocumentAccessError(
                    () => requestSupportingDocumentAccess(
                        env,
                        application,
                        document.documentId
                    ),
                    status,
                    25
                );
            });
        }

        const invalidRetryHeaders = [
            {
                name: "missing",
                value: undefined,
            },
            {
                name: "empty",
                value: "",
            },
            {
                name: "zero",
                value: "0",
            },
            {
                name: "negative",
                value: "-10",
            },
            {
                name: "fractional",
                value: "2.5",
            },
            {
                name: "nonnumeric",
                value: "invalid",
            },
            {
                name: "HTTP date",
                value: "Wed, 21 Oct 2026 07:28:00 GMT",
            },
            {
                name: "unsafe integer",
                value: "9007199254740992",
            },
        ];

        for (const status of [429, 503]) {
            for (const {
                name,
                value,
            } of invalidRetryHeaders) {
                it(`should use the default retry duration for HTTP ${status} with ${name} Retry-After`, async () => {
                    const {
                        application,
                        document,
                        env,
                    } = createTestContext();

                    const headers =
                        value === undefined
                            ? {}
                            : { "Retry-After": value };

                    mockUpstreamResponse(
                        { success: false },
                        status,
                        headers
                    );

                    await assertDocumentAccessError(
                        () => requestSupportingDocumentAccess(
                            env,
                            application,
                            document.documentId
                        ),
                        status,
                        60
                    );
                });
            }
        }
    });

    describe("Upstream Response Validation", () => {
        const invalidResponses = [
            {
                name: "unsuccessful response envelope",
                modify: (response) => {
                    response.success = false;
                },
            },
            {
                name: "missing response data",
                modify: (response) => {
                    delete response.data;
                },
            },
            {
                name: "invalid document ID",
                modify: (response) => {
                    response.data.documentId = "invalid";
                },
            },
            {
                name: "mismatched document ID",
                modify: (response) => {
                    response.data.documentId = randomUUID();
                },
            },
            {
                name: "empty filename",
                modify: (response) => {
                    response.data.originalFilename = "";
                },
            },
            {
                name: "unsupported MIME type",
                modify: (response) => {
                    response.data.mimeType = "text/html";
                },
            },
            {
                name: "missing signed URL",
                modify: (response) => {
                    delete response.data.signedUrl;
                },
            },
            {
                name: "malformed signed URL",
                modify: (response) => {
                    response.data.signedUrl = "invalid-url";
                },
            },
            {
                name: "missing expiry duration",
                modify: (response) => {
                    delete response.data.expiresIn;
                },
            },
            {
                name: "zero expiry duration",
                modify: (response) => {
                    response.data.expiresIn = 0;
                },
            },
            {
                name: "negative expiry duration",
                modify: (response) => {
                    response.data.expiresIn = -1;
                },
            },
            {
                name: "fractional expiry duration",
                modify: (response) => {
                    response.data.expiresIn = 1.5;
                },
            },
            {
                name: "excessive expiry duration",
                modify: (response) => {
                    response.data.expiresIn = 301;
                },
            },
        ];

        for (const {
            name,
            modify,
        } of invalidResponses) {
            it(`should reject ${name}`, async () => {
                const { application, document, env } =
                    createTestContext();

                const response =
                    createDocumentAccessResponse(document);

                modify(response);

                mockUpstreamResponse(response);

                await assertDocumentAccessError(
                    () => requestSupportingDocumentAccess(
                        env,
                        application,
                        document.documentId
                    ),
                    502
                );
            });
        }
    });

    describe("Signed URL Security Validation", () => {
        const invalidUrls = [
            {
                name: "insecure HTTP URL",
                modify: (url) => {
                    url.protocol = "http:";
                },
            },
            {
                name: "untrusted hostname",
                modify: (url) => {
                    url.hostname = "untrusted.example.test";
                },
            },
            {
                name: "different port",
                modify: (url) => {
                    url.port = "8443";
                },
            },
            {
                name: "embedded credentials",
                modify: (url) => {
                    url.username = "user";
                    url.password = "password";
                },
            },
            {
                name: "incorrect storage bucket",
                modify: (url) => {
                    url.pathname = url.pathname.replace(
                        "/user-documents/",
                        "/other-documents/"
                    );
                },
            },
            {
                name: "public storage URL",
                modify: (url) => {
                    url.pathname = url.pathname.replace(
                        "/object/sign/",
                        "/object/public/"
                    );
                },
            },
            {
                name: "missing access token",
                modify: (url) => {
                    url.searchParams.delete("token");
                },
            },
            {
                name: "empty access token",
                modify: (url) => {
                    url.searchParams.set("token", "");
                },
            },
        ];

        for (const {
            name,
            modify,
        } of invalidUrls) {
            it(`should reject ${name}`, async () => {
                const { application, document, env } =
                    createTestContext();

                const response =
                    createDocumentAccessResponse(document);

                const signedUrl = new URL(
                    response.data.signedUrl
                );

                modify(signedUrl);

                response.data.signedUrl =
                    signedUrl.toString();

                mockUpstreamResponse(response);

                await assertDocumentAccessError(
                    () => requestSupportingDocumentAccess(
                        env,
                        application,
                        document.documentId
                    ),
                    502
                );
            });
        }
    });

    describe("JKM Program-Specific Document Access", () => {
        describe("JKM Supporting Document Access Service", () => {
            before(async () => {
                // Existing Vite setup
            });

            afterEach(() => {
                mock.restoreAll();
            });

            after(async () => {
                if (vite) {
                    await vite.close();
                }
            });

            // Existing 70 tests

            describe("JKM Programme-Specific Document Access", () => {
                // Existing pathways and nine tests
            });
        });

        const pathways = [
            ["BA", "standard", "./fixtures/ba.mjs",
                "createBaApplicationData"],

            ["BAT", "applicant", "./fixtures/bat.mjs",
                "createBatApplicationData"],

            ["BAT", "dependent", "./fixtures/bat.mjs",
                "createBatDependentApplicationData"],

            ["BPT", "caregiver", "./fixtures/bpt.mjs",
                "createBptCaregiverApplicationData"],

            ["BPT", "non-bedridden", "./fixtures/bpt.mjs",
                "createBptNonBedriddenApplicationData"],

            ["BPT", "bedridden", "./fixtures/bpt.mjs",
                "createBptBedriddenApplicationData"],

            ["BPT", "non-Malaysian caregiver", "./fixtures/bpt.mjs",
                "createBptNonMalaysianCaregiverApplicationData"],

            ["BWE", "standard", "./fixtures/bwe.mjs",
                "createBweApplicationData"],

            ["BWE", "special consideration", "./fixtures/bwe.mjs",
                "createBweSpecialConsiderationApplicationData"],
        ];

        for (const [
            programCode,
            pathway,
            fixturePath,
            factoryName,
        ] of pathways) {
            it(`should support ${programCode} ${pathway} applications`, async () => {
                const fixtures = await import(fixturePath);

                const document = createSupportingDocument();

                const applicationData = fixtures[factoryName]({
                    supportingDocuments: [document],
                });

                const application = createStoredJkmApplication(
                    applicationData,
                    {
                        program_code: programCode,
                    }
                );

                const env = createDocumentAccessEnv();

                const upstreamResponse =
                    createDocumentAccessResponse(document);

                const fetchMock =
                    mockUpstreamResponse(upstreamResponse);

                const result =
                    await requestSupportingDocumentAccess(
                        env,
                        application,
                        document.documentId
                    );

                assert.deepEqual(
                    result,
                    upstreamResponse.data
                );

                assert.equal(
                    fetchMock.mock.callCount(),
                    1
                );
            });
        }
    });
});
