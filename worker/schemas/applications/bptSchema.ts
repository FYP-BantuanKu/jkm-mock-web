import { z } from "zod";
import {
  commonApplicationDataSchema,
  caregiverSchema,
  healthSchema,
  nullableBoolean,
  nullableDate,
  nullableText,
} from "./commonSchema";

export const bptApplicationPathwaySchema = z.enum([
    "caregiver",
    "non_bedridden_patient",
    "bedridden_patient_without_eligible_caregiver",
]);

export const bptPatientSchema = z.strictObject({
  fullName: z.string().trim().min(1).max(150),
  identificationNo: nullableText(30),
  citizenship: nullableText(50),
  residenceCountry: z
      .enum(["Malaysia", "Other"])
      .nullable()
      .optional(),
  relationshipToApplicant: nullableText(50),
  isOku: nullableBoolean,
  okuRegistered: nullableBoolean,
  hasChronicIllness: nullableBoolean,
  chronicIllnessDetails: nullableText(2000),
  isBedridden: nullableBoolean,
  requiresContinuousTreatment: nullableBoolean,
  treatmentStartDate: nullableDate,
  hasCaregiver: nullableBoolean.optional(),
});

export const bptCaregiverSchema = caregiverSchema.extend({
  fullName: z.string().trim().min(1).max(150).nullable(),
  identificationNo: nullableText(30),
});

export const bptMedicalConfirmationSchema = z.strictObject({
  medicalConfirmationAvailable: nullableBoolean,
  medicalConfirmationDate: nullableDate.optional(),
  medicalInstitution: nullableText(150),
  medicalOfficerName: nullableText(150),
  diagnosisDetails: nullableText(3000),
  treatmentDetails: nullableText(3000),
  specialistDetails: nullableText(2000),
});

export const bptProgramDataSchema = z.strictObject({
  applicationPathway: bptApplicationPathwaySchema,
  patient: bptPatientSchema,
  caregiver: bptCaregiverSchema.nullable(),
  medicalConfirmation: bptMedicalConfirmationSchema,
  reasonForSelfApplication: z
      .enum(["no_caregiver", "non_malaysian_caregiver"])
      .nullable(),
  additionalRemarks: nullableText(3000),
});

export const bptApplicationDataSchema = commonApplicationDataSchema
    .extend({
      health: healthSchema,
      caregivers: z.array(
          caregiverSchema.extend({
            identificationNo: nullableText(30),
          })
      ).max(100).optional(),
      programSpecificData: bptProgramDataSchema,
    })
    .superRefine((data, ctx) => {
      const programData = data.programSpecificData;
      const applicant = data.applicant;
      const pathway = programData.applicationPathway;
      const patient = programData.patient;
      const caregiver = programData.caregiver;
      const medicalConfirmation = programData.medicalConfirmation;

      // Validate the identity of the patient for self-applications
      if (
          pathway === "non_bedridden_patient" ||
          pathway === "bedridden_patient_without_eligible_caregiver"
      ) {
        if (patient.fullName !== applicant.fullName) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "fullName"],
            message: "The patient name must match the applicant name for self-applications",
          });
        }

        if (
            patient.identificationNo !== null &&
            patient.identificationNo !== applicant.identificationNo
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "identificationNo"],
            message: "The patient identification number must match the applicant identification number for self-applications",
          });
        }
      }

      // Ensure the patient and caregiver are different individuals
      if (
          caregiver !== null &&
          caregiver.identificationNo !== null &&
          patient.identificationNo !== null &&
          caregiver.identificationNo === patient.identificationNo
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["programSpecificData", "caregiver", "identificationNo"],
          message: "The patient and caregiver must not have the same identification number",
        });
      }

      // Validate caregiver information consistency
      if (patient.hasCaregiver !== undefined) {
        if (
            patient.hasCaregiver === true &&
            caregiver === null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "caregiver"],
            message: "Caregiver information is required when the patient has a caregiver",
          });
        }

        if (
            patient.hasCaregiver !== true &&
            caregiver !== null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "caregiver"],
            message: "Caregiver information is inconsistent with the patient's caregiver declaration",
          });
        }
      }

      // Validate caregiver applications
      if (pathway === "caregiver") {
        if (caregiver === null) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "caregiver"],
            message: "Caregiver information is required for caregiver applications",
          });
        } else {
          if (caregiver.providesIntensiveCare === null) {
            ctx.addIssue({
              code: "custom",
              path: ["programSpecificData", "caregiver", "providesIntensiveCare"],
              message: "The caregiver must declare whether intensive care is provided",
            });
          }

          if (caregiver.fullName !== applicant.fullName) {
            ctx.addIssue({
              code: "custom",
              path: ["programSpecificData", "caregiver", "fullName"],
              message: "The caregiver name must match the applicant name for caregiver applications",
            });
          }

          if (
              caregiver.identificationNo !== null &&
              caregiver.identificationNo !== applicant.identificationNo
          ) {
            ctx.addIssue({
              code: "custom",
              path: ["programSpecificData", "caregiver", "identificationNo"],
              message: "The caregiver identification number must match the applicant identification number",
            });
          }

          if (
              patient.hasCaregiver !== undefined &&
              (
                  caregiver.eligiblePersonsCaredFor === null ||
                  caregiver.eligiblePersonsCaredFor < 1
              )
          ) {
            ctx.addIssue({
              code: "custom",
              path: ["programSpecificData", "caregiver", "eligiblePersonsCaredFor"],
              message: "The number of persons cared for must be at least one",
            });
          }
        }

        if (
            patient.identificationNo !== null &&
            patient.identificationNo === applicant.identificationNo
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "identificationNo"],
            message: "The patient must not have the same identification number as the caregiver applicant",
          });
        }

        if (!patient.relationshipToApplicant?.trim()) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "relationshipToApplicant"],
            message: "The patient relationship to the applicant is required for caregiver applications",
          });
        }

        if (
            patient.hasCaregiver !== undefined &&
            patient.hasCaregiver !== true
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "hasCaregiver"],
            message: "The applicant must be declared as the patient's caregiver",
          });
        }

        if (patient.isBedridden === null) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "isBedridden"],
            message: "The patient's bedridden status must be declared",
          });
        }
      }

      // Validate non-bedridden patient applications
      if (pathway === "non_bedridden_patient") {
        if (patient.isBedridden === null) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "isBedridden"],
            message: "The patient's bedridden status must be declared",
          });
        }

        if (patient.hasChronicIllness === null) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "hasChronicIllness"],
            message: "The patient's chronic illness status must be declared",
          });
        }

        if (patient.requiresContinuousTreatment === null) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "requiresContinuousTreatment"],
            message: "The patient's continuous treatment status must be declared",
          });
        }

        if (
            patient.requiresContinuousTreatment === true &&
            patient.treatmentStartDate === null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "treatmentStartDate"],
            message: "The treatment start date is required when continuous treatment is declared",
          });
        }
      }

      // Validate bedridden patient self-applications
      if (pathway === "bedridden_patient_without_eligible_caregiver") {
        if (patient.isBedridden === null) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "isBedridden"],
            message: "The patient's bedridden status must be declared",
          });
        }

        if (programData.reasonForSelfApplication === null) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "reasonForSelfApplication"],
            message: "A reason for self-application is required",
          });
        }

        if (
            programData.reasonForSelfApplication === "non_malaysian_caregiver" &&
            caregiver === null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "caregiver"],
            message: "Caregiver information is required when the caregiver is not Malaysian",
          });
        }

        if (
            programData.reasonForSelfApplication === "non_malaysian_caregiver" &&
            caregiver !== null &&
            patient.hasCaregiver !== undefined
        ) {
          if (caregiver.citizenship !== "Non-Malaysian") {
            ctx.addIssue({
              code: "custom",
              path: ["programSpecificData", "caregiver", "citizenship"],
              message: "The caregiver must be declared as non-Malaysian",
            });
          }

          if (!caregiver.fullName?.trim()) {
            ctx.addIssue({
              code: "custom",
              path: ["programSpecificData", "caregiver", "fullName"],
              message: "The caregiver name is required",
            });
          }

          if (!caregiver.relationship?.trim()) {
            ctx.addIssue({
              code: "custom",
              path: ["programSpecificData", "caregiver", "relationship"],
              message: "The caregiver relationship is required",
            });
          }
        }

        if (
            programData.reasonForSelfApplication === "no_caregiver" &&
            caregiver !== null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "caregiver"],
            message: "Caregiver information must be null when the patient has no caregiver",
          });
        }

        if (
            programData.reasonForSelfApplication === "no_caregiver" &&
            patient.hasCaregiver !== undefined &&
            patient.hasCaregiver !== false
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "hasCaregiver"],
            message: "The patient must declare that no caregiver is available",
          });
        }

        if (
            programData.reasonForSelfApplication === "non_malaysian_caregiver" &&
            patient.hasCaregiver !== undefined &&
            patient.hasCaregiver !== true
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "patient", "hasCaregiver"],
            message: "The patient must declare that a caregiver is available",
          });
        }
      }

      // The reason for self-application only applies to the
      // bedridden patient without an eligible caregiver pathway
      if (
          pathway !== "bedridden_patient_without_eligible_caregiver" &&
          programData.reasonForSelfApplication !== null
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["programSpecificData", "reasonForSelfApplication"],
          message: "A reason for self-application is not applicable to this application pathway",
        });
      }

      // Validate treatment information consistency
      if (
          patient.hasCaregiver !== undefined &&
          patient.requiresContinuousTreatment !== true &&
          patient.treatmentStartDate !== null
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["programSpecificData", "patient", "treatmentStartDate"],
          message: "The treatment start date is not applicable when continuous treatment is not declared",
        });
      }

      // Validate medical confirmation information
      if (medicalConfirmation.medicalConfirmationDate !== undefined) {
        if (
            medicalConfirmation.medicalConfirmationAvailable === true &&
            medicalConfirmation.medicalConfirmationDate === null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "medicalConfirmation", "medicalConfirmationDate"],
            message: "The medical confirmation date is required when medical confirmation is available",
          });
        }

        if (
            medicalConfirmation.medicalConfirmationAvailable !== true &&
            medicalConfirmation.medicalConfirmationDate !== null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["programSpecificData", "medicalConfirmation", "medicalConfirmationDate"],
            message: "The medical confirmation date is not applicable when medical confirmation is unavailable",
          });
        }
      }
    });

export type BptApplicationPathway = z.infer<typeof bptApplicationPathwaySchema>;
export type BptPatientData = z.infer<typeof bptPatientSchema>;
export type BptCaregiverData = z.infer<typeof bptCaregiverSchema>;
export type BptMedicalConfirmationData = z.infer<typeof bptMedicalConfirmationSchema>;
export type BptProgramSpecificData = z.infer<typeof bptProgramDataSchema>;
export type BptApplicationData = z.infer<typeof bptApplicationDataSchema>;
