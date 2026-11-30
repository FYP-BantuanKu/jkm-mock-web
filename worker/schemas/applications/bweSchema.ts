import { z } from "zod";
import {
  commonApplicationDataSchema,
  householdSchema,
  livingArrangementSchema,
  nullableBoolean,
  nullableMoney,
  nullableText,
} from "./commonSchema";

export const bweInstitutionTypeSchema = z.enum([
  "jkm_institution",
  "day_care_centre",
  "residential_care_centre",
  "other",
]);

export const bweProgramDataSchema = z.strictObject({
  hasChildren: z.boolean(),
  livesWithFamilyOrCaregiver: nullableBoolean,
  dependsOnFamilyOrCaregiver: nullableBoolean,
  familyOrCaregiverMonthlyIncome: nullableMoney,
  familyOrCaregiverHouseholdSize: z.number().int().positive().nullable(),
  isInInstitution: z.boolean(),
  institutionType: bweInstitutionTypeSchema.nullable(),
  careCentreReceivesRationGrant: nullableBoolean,
  careCentreProvidesFreeServices: nullableBoolean,
  incomeDeclarationDetails: nullableText(3000),
  specialConsiderationRequested: z.boolean(),
  specialConsiderationReason: nullableText(3000),
});

export const bweApplicationDataSchema = commonApplicationDataSchema
    .extend({
      household: householdSchema,
      livingArrangement: livingArrangementSchema,
      programSpecificData: bweProgramDataSchema,
    })
    .superRefine((data, ctx) => {
      const bwe = data.programSpecificData;
      const livingArrangement = data.livingArrangement;

      // Add programme-specific validation issues
      const addProgramIssue = (
          field: keyof typeof bwe,
          message: string
      ) => {
        ctx.addIssue({
          code: "custom",
          path: ["programSpecificData", field],
          message,
        });
      };

      // Add living arrangement validation issues
      const addLivingArrangementIssue = (
          field: keyof typeof livingArrangement,
          message: string
      ) => {
        ctx.addIssue({
          code: "custom",
          path: ["livingArrangement", field],
          message,
        });
      };

      // Family and caregiver support validation
      if (!bwe.hasChildren) {
        if (bwe.livesWithFamilyOrCaregiver === null) {
          addProgramIssue(
              "livesWithFamilyOrCaregiver",
              "Family or caregiver living arrangement declaration is required"
          );
        }

        if (bwe.dependsOnFamilyOrCaregiver === null) {
          addProgramIssue(
              "dependsOnFamilyOrCaregiver",
              "Family or caregiver dependency declaration is required"
          );
        }
      } else {
        if (bwe.livesWithFamilyOrCaregiver !== null) {
          addProgramIssue(
              "livesWithFamilyOrCaregiver",
              "Family or caregiver living arrangement declaration is not applicable"
          );
        }

        if (bwe.dependsOnFamilyOrCaregiver !== null) {
          addProgramIssue(
              "dependsOnFamilyOrCaregiver",
              "Family or caregiver dependency declaration is not applicable"
          );
        }
      }

      const hasFamilyOrCaregiverSupport =
          bwe.livesWithFamilyOrCaregiver === true ||
          bwe.dependsOnFamilyOrCaregiver === true;

      const requiresSupportingHouseholdInformation =
          !bwe.hasChildren &&
          hasFamilyOrCaregiverSupport;

      // Supporting household financial validation
      if (requiresSupportingHouseholdInformation) {
        if (bwe.familyOrCaregiverMonthlyIncome === null) {
          addProgramIssue(
              "familyOrCaregiverMonthlyIncome",
              "Family or caregiver monthly income is required"
          );
        }

        if (bwe.familyOrCaregiverHouseholdSize === null) {
          addProgramIssue(
              "familyOrCaregiverHouseholdSize",
              "Family or caregiver household size is required"
          );
        }
      } else {
        if (bwe.familyOrCaregiverMonthlyIncome !== null) {
          addProgramIssue(
              "familyOrCaregiverMonthlyIncome",
              "Family or caregiver monthly income is not applicable"
          );
        }

        if (bwe.familyOrCaregiverHouseholdSize !== null) {
          addProgramIssue(
              "familyOrCaregiverHouseholdSize",
              "Family or caregiver household size is not applicable"
          );
        }
      }

      // Institutional residence validation
      if (bwe.isInInstitution) {
        if (bwe.institutionType === null) {
          addProgramIssue(
              "institutionType",
              "Institution type is required"
          );
        }
      } else if (bwe.institutionType !== null) {
        addProgramIssue(
            "institutionType",
            "Institution type is not applicable"
        );
      }

      const isCareCentre =
          bwe.institutionType === "day_care_centre" ||
          bwe.institutionType === "residential_care_centre";

      const requiresCareCentreInformation =
          bwe.isInInstitution &&
          isCareCentre;

      // Care centre declaration validation
      if (requiresCareCentreInformation) {
        if (bwe.careCentreReceivesRationGrant === null) {
          addProgramIssue(
              "careCentreReceivesRationGrant",
              "Care centre ration grant declaration is required"
          );
        }

        if (bwe.careCentreProvidesFreeServices === null) {
          addProgramIssue(
              "careCentreProvidesFreeServices",
              "Care centre free services declaration is required"
          );
        }
      } else {
        if (bwe.careCentreReceivesRationGrant !== null) {
          addProgramIssue(
              "careCentreReceivesRationGrant",
              "Care centre ration grant declaration is not applicable"
          );
        }

        if (bwe.careCentreProvidesFreeServices !== null) {
          addProgramIssue(
              "careCentreProvidesFreeServices",
              "Care centre free services declaration is not applicable"
          );
        }
      }

      // Special consideration validation
      if (bwe.specialConsiderationRequested) {
        if (!bwe.specialConsiderationReason?.trim()) {
          addProgramIssue(
              "specialConsiderationReason",
              "A reason is required when special consideration is requested"
          );
        }
      } else if (bwe.specialConsiderationReason !== null) {
        addProgramIssue(
            "specialConsiderationReason",
            "Special consideration reason is not applicable"
        );
      }

      // Institutional residence consistency validation
      if (
          livingArrangement.isInInstitution !==
          bwe.isInInstitution
      ) {
        addLivingArrangementIssue(
            "isInInstitution",
            "Institutional residence must match the programme-specific declaration"
        );
      }

      if (
          livingArrangement.institutionType !==
          bwe.institutionType
      ) {
        addLivingArrangementIssue(
            "institutionType",
            "Institution type must match the programme-specific declaration"
        );
      }

      if (
          livingArrangement.receivesRationGrant !==
          bwe.careCentreReceivesRationGrant
      ) {
        addLivingArrangementIssue(
            "receivesRationGrant",
            "Ration grant status must match the programme-specific declaration"
        );
      }

      if (
          livingArrangement.receivesFreeServices !==
          bwe.careCentreProvidesFreeServices
      ) {
        addLivingArrangementIssue(
            "receivesFreeServices",
            "Free services status must match the programme-specific declaration"
        );
      }

      if (
          !bwe.isInInstitution &&
          livingArrangement.institutionName !== null
      ) {
        addLivingArrangementIssue(
            "institutionName",
            "Institution name is not applicable"
        );
      }

      // Family and caregiver consistency validation
      const expectedLivesWithFamily =
          bwe.livesWithFamilyOrCaregiver === false
              ? false
              : null;

      const expectedDependsOnFamily =
          bwe.dependsOnFamilyOrCaregiver === false
              ? false
              : null;

      const expectedDependsOnCaregiver =
          bwe.dependsOnFamilyOrCaregiver === false
              ? false
              : null;

      if (
          livingArrangement.livesWithFamily !==
          expectedLivesWithFamily
      ) {
        addLivingArrangementIssue(
            "livesWithFamily",
            "Family living arrangement is inconsistent with the programme-specific declaration"
        );
      }

      if (
          livingArrangement.dependsOnFamily !==
          expectedDependsOnFamily
      ) {
        addLivingArrangementIssue(
            "dependsOnFamily",
            "Family dependency is inconsistent with the programme-specific declaration"
        );
      }

      if (
          livingArrangement.dependsOnCaregiver !==
          expectedDependsOnCaregiver
      ) {
        addLivingArrangementIssue(
            "dependsOnCaregiver",
            "Caregiver dependency is inconsistent with the programme-specific declaration"
        );
      }
    });

export type BweProgramSpecificData = z.infer<typeof bweProgramDataSchema>;
export type BweApplicationData = z.infer<typeof bweApplicationDataSchema>;
