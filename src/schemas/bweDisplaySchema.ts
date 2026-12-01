import { z } from "zod";

import {
  commonApplicationDataSchema,
  householdSchema,
  livingArrangementSchema,
  nullableBoolean,
  nullableMoney,
  nullableText,
} from "../../worker/schemas/applications/commonSchema.ts";

import {
  bweApplicationDataSchema,
} from "../../worker/schemas/applications/bweSchema.ts";

// Historical BWE programme-specific application data
export const legacyBweProgramDataSchema = z.strictObject({
  hasChildren: nullableBoolean,
  dependsOnFamilyOrCaregiver: nullableBoolean,
  familyOrCaregiverMonthlyIncome: nullableMoney,
  incomeDeclarationDetails: nullableText(3000),
  specialConsiderationRequested: z.boolean(),
  specialConsiderationReason: nullableText(3000),
});

// Historical BWE application structure
export const legacyBweApplicationDataSchema =
    commonApplicationDataSchema.extend({
      household: householdSchema,
      livingArrangement: livingArrangementSchema,
      programSpecificData: legacyBweProgramDataSchema,
    });

// Normalize historical records for administrative display only
const normalizedLegacyBweApplicationDataSchema =
    legacyBweApplicationDataSchema.transform((data) => ({
      ...data,

      programSpecificData: {
        hasChildren:
        data.programSpecificData.hasChildren,

        livesWithFamilyOrCaregiver: null,

        dependsOnFamilyOrCaregiver:
        data.programSpecificData.dependsOnFamilyOrCaregiver,

        familyOrCaregiverMonthlyIncome:
        data.programSpecificData.familyOrCaregiverMonthlyIncome,

        familyOrCaregiverHouseholdSize: null,

        isInInstitution: null,

        institutionType: null,

        careCentreReceivesRationGrant: null,

        careCentreProvidesFreeServices: null,

        incomeDeclarationDetails:
        data.programSpecificData.incomeDeclarationDetails,

        specialConsiderationRequested:
        data.programSpecificData.specialConsiderationRequested,

        specialConsiderationReason:
        data.programSpecificData.specialConsiderationReason,
      },
    }));

// Accept current and historical BWE records for display
export const bweDisplayApplicationDataSchema = z.union([
  bweApplicationDataSchema,
  normalizedLegacyBweApplicationDataSchema,
]);

export type BweDisplayApplicationData = z.infer<typeof bweDisplayApplicationDataSchema>;
