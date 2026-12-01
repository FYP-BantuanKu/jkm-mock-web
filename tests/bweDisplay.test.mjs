import assert from "node:assert/strict";
import {
    describe,
    it,
    before,
    after,
} from "node:test";

import { createServer } from "vite";

import {
    createBweApplicationData,
    createBweSpecialConsiderationApplicationData,
} from "./fixtures/bwe.mjs";

let vite;
let displaySchema;
let submissionSchema;
let parseApplicationData;

const newBweFields = [
    "livesWithFamilyOrCaregiver",
    "familyOrCaregiverHouseholdSize",
    "isInInstitution",
    "institutionType",
    "careCentreReceivesRationGrant",
    "careCentreProvidesFreeServices",
];

function createLegacyBweApplicationData(
    data = createBweApplicationData()
) {
    const legacyData = structuredClone(data);

    for (const field of newBweFields) {
        delete legacyData.programSpecificData[field];
    }

    return legacyData;
}

function createStoredApplication(data) {
    return {
        program_code: "BWE",
        application_data: JSON.stringify(data),
    };
}

describe("BWE Administrative Display Compatibility", () => {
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

        const displayModule = await vite.ssrLoadModule(
            "/src/schemas/bweDisplaySchema.ts"
        );

        const submissionModule = await vite.ssrLoadModule(
            "/worker/schemas/applications/bweSchema.ts"
        );

        const applicationModule = await vite.ssrLoadModule(
            "/src/types/applications.ts"
        );

        displaySchema =
            displayModule.bweDisplayApplicationDataSchema;

        submissionSchema =
            submissionModule.bweApplicationDataSchema;

        parseApplicationData =
            applicationModule.parseApplicationData;
    });

    after(async () => {
        if (vite) {
            await vite.close();
        }
    });

    it("should accept current standard BWE applications", () => {
        const data = createBweApplicationData();

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        assert.deepEqual(
            result.data,
            data
        );
    });

    it("should accept current special consideration applications", () => {
        const data =
            createBweSpecialConsiderationApplicationData();

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        assert.deepEqual(
            result.data,
            data
        );
    });

    it("should accept historical six-field BWE applications", () => {
        const data = createLegacyBweApplicationData();

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        assert.equal(
            Object.keys(result.data.programSpecificData).length,
            12
        );
    });

    it("should normalize newly introduced historical fields to null", () => {
        const data = createLegacyBweApplicationData();

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        for (const field of newBweFields) {
            assert.equal(
                result.data.programSpecificData[field],
                null
            );
        }
    });

    it("should preserve all original historical programme values", () => {
        const data = createLegacyBweApplicationData(
            createBweSpecialConsiderationApplicationData()
        );

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        for (const [field, value] of Object.entries(
            data.programSpecificData
        )) {
            assert.equal(
                result.data.programSpecificData[field],
                value
            );
        }
    });

    it("should preserve historical false declarations", () => {
        const data = createLegacyBweApplicationData();

        data.programSpecificData.hasChildren = false;

        data.programSpecificData
            .dependsOnFamilyOrCaregiver = false;

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        assert.equal(
            result.data.programSpecificData.hasChildren,
            false
        );

        assert.equal(
            result.data.programSpecificData
                .dependsOnFamilyOrCaregiver,
            false
        );

        assert.equal(
            result.data.programSpecificData
                .specialConsiderationRequested,
            false
        );
    });

    it("should preserve historical zero income", () => {
        const data = createLegacyBweApplicationData();

        data.programSpecificData
            .familyOrCaregiverMonthlyIncome = 0;

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        assert.equal(
            result.data.programSpecificData
                .familyOrCaregiverMonthlyIncome,
            0
        );
    });

    it("should preserve unknown historical declarations", () => {
        const data = createLegacyBweApplicationData();

        data.programSpecificData.hasChildren = null;

        data.programSpecificData
            .dependsOnFamilyOrCaregiver = null;

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        assert.equal(
            result.data.programSpecificData.hasChildren,
            null
        );

        assert.equal(
            result.data.programSpecificData
                .dependsOnFamilyOrCaregiver,
            null
        );
    });

    it("should preserve shared historical application information", () => {
        const data = createLegacyBweApplicationData();

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        const {
            programSpecificData: originalProgrammeData,
            ...originalCommonData
        } = data;

        const {
            programSpecificData: normalizedProgrammeData,
            ...normalizedCommonData
        } = result.data;

        assert.deepEqual(
            normalizedCommonData,
            originalCommonData
        );

        assert.ok(originalProgrammeData);
        assert.ok(normalizedProgrammeData);
    });

    it("should not infer missing declarations from historical residence data", () => {
        const data = createLegacyBweApplicationData();

        data.livingArrangement.isInInstitution = true;

        data.livingArrangement.institutionType =
            "jkm_institution";

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, true);

        assert.equal(
            result.data.livingArrangement.isInInstitution,
            true
        );

        assert.equal(
            result.data.programSpecificData.isInInstitution,
            null
        );

        assert.equal(
            result.data.programSpecificData.institutionType,
            null
        );
    });

    it("should not mutate the original historical application", () => {
        const data = createLegacyBweApplicationData();

        const original = structuredClone(data);

        displaySchema.safeParse(data);

        assert.deepEqual(data, original);
    });

    it("should reject malformed historical application data", () => {
        const data = createLegacyBweApplicationData();

        data.programSpecificData.hasChildren = "yes";

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, false);
    });

    it("should reject negative historical supporting household income", () => {
        const data = createLegacyBweApplicationData();

        data.programSpecificData
            .familyOrCaregiverMonthlyIncome = -100;

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, false);
    });

    it("should reject historical data missing an original required field", () => {
        const data = createLegacyBweApplicationData();

        delete data.programSpecificData
            .specialConsiderationRequested;

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, false);
    });

    it("should reject incomplete current BWE application structures", () => {
        const data = createBweApplicationData();

        delete data.programSpecificData.isInInstitution;

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, false);
    });

    it("should reject invalid current declarations instead of falling back to legacy validation", () => {
        const data = createBweApplicationData();

        data.programSpecificData.hasChildren = null;

        const result = displaySchema.safeParse(data);

        assert.equal(result.success, false);
    });

    it("should retain strict validation for new BWE submissions", () => {
        const data = createLegacyBweApplicationData();

        const displayResult =
            displaySchema.safeParse(data);

        const submissionResult =
            submissionSchema.safeParse(data);

        assert.equal(displayResult.success, true);
        assert.equal(submissionResult.success, false);
    });

    it("should parse current stored BWE applications", () => {
        const data = createBweApplicationData();

        const result = parseApplicationData(
            createStoredApplication(data)
        );

        assert.ok(result);
        assert.equal(result.programCode, "BWE");

        assert.deepEqual(
            result.data,
            data
        );
    });

    it("should parse historical stored BWE applications", () => {
        const data = createLegacyBweApplicationData();

        const result = parseApplicationData(
            createStoredApplication(data)
        );

        assert.ok(result);
        assert.equal(result.programCode, "BWE");

        for (const field of newBweFields) {
            assert.equal(
                result.data.programSpecificData[field],
                null
            );
        }
    });

    it("should reject malformed stored application JSON", () => {
        const result = parseApplicationData({
            program_code: "BWE",
            application_data: "{invalid-json",
        });

        assert.equal(result, null);
    });
});
