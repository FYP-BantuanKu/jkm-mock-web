import { randomUUID } from "node:crypto";
import { createBaApplicationData } from "./ba.mjs";

export const TEST_DOCUMENT_ACCESS_URL =
    "https://bantuanku.example.test/functions/v1/get-supporting-document-access";

export const TEST_DOCUMENT_ACCESS_SECRET =
    "jkm-test-document-access-secret";

// Create a stored JKM application record
export function createStoredJkmApplication(
    applicationData = createBaApplicationData(),
    overrides = {}
) {
    const timestamp = new Date().toISOString();

    return {
        id: randomUUID(),
        program_id: randomUUID(),
        program_code: "BA",
        external_reference: randomUUID(),
        source_system: "bantuanku",
        reference_no: `JKM-TEST-${randomUUID()}`,
        applicant_name: applicationData.applicant.fullName,
        applicant_identification_no:
            applicationData.applicant.identificationNo,
        application_data: JSON.stringify(applicationData),
        status: "submitted",
        submitted_at: timestamp,
        updated_at: timestamp,
        ...overrides,
    };
}

// Create isolated document access configuration
export function createDocumentAccessEnv(overrides = {}) {
    return {
        DOCUMENT_ACCESS_URL: TEST_DOCUMENT_ACCESS_URL,
        DOCUMENT_ACCESS_SECRET: TEST_DOCUMENT_ACCESS_SECRET,
        ...overrides,
    };
}

// Create a synthetic signed storage URL
export function createSignedDocumentUrl(
    documentId = randomUUID()
) {
    const origin = new URL(
        TEST_DOCUMENT_ACCESS_URL
    ).origin;

    const userId = randomUUID();

    const url = new URL(
        `/storage/v1/object/sign/user-documents/` +
        `${userId}/identity_document/${documentId}.pdf`,
        origin
    );

    url.searchParams.set(
        "token",
        "synthetic-test-token"
    );

    return url.toString();
}

// Create a successful document access result
export function createDocumentAccessResult(
    document,
    overrides = {}
) {
    return {
        documentId: document.documentId,
        originalFilename: document.originalFilename,
        mimeType: document.mimeType,
        signedUrl: createSignedDocumentUrl(
            document.documentId
        ),
        expiresIn: 300,
        ...overrides,
    };
}

// Create a successful BantuanKu response
export function createDocumentAccessResponse(
    document,
    overrides = {}
) {
    return {
        success: true,
        data: createDocumentAccessResult(
            document,
            overrides
        ),
    };
}
