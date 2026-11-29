update jkm_programs
set eligibility_criteria = '{
  "schemaVersion": 1,
  "programCode": "BWE",
  "source": "BantuanKu V1.0 program specification",
  "scope": "preliminary_guidance_only",
  "thresholdNotes": "Hardcore Poor PGK references: RM1,236 household or RM348 per capita (2026 BantuanKu reference).",
  "rules": [
    {
      "ruleCode": "BWE-001",
      "name": "Standard Eligibility",
      "conditions": {
        "all": [
          {"field": "applicant.citizenship", "operator": "eq", "value": "Malaysian"},
          {"field": "applicant.residenceCountry", "operator": "eq", "value": "Malaysia"},
          {"field": "applicant.ageByBirthYear", "operator": "gte", "value": 60},
          {
            "any": [
              {"field": "household.monthlyIncome", "operator": "lte", "value": 1236},
              {"field": "household.monthlyPerCapitaIncome", "operator": "lte", "value": 348}
            ]
          },
          {"field": "applicant.residesInExcludedInstitution", "operator": "eq", "value": false}
        ]
      },
      "result": "preliminary_match",
      "assessmentNotes": "JKM investigation and means-tested assessment remain required."
    },
    {
      "ruleCode": "BWE-002",
      "name": "Elderly Without Children Special Consideration",
      "conditions": {
        "all": [
          {"field": "applicant.citizenship", "operator": "eq", "value": "Malaysian"},
          {"field": "applicant.residenceCountry", "operator": "eq", "value": "Malaysia"},
          {"field": "applicant.ageByBirthYear", "operator": "gte", "value": 60},
          {"field": "applicant.hasChildren", "operator": "eq", "value": false},
          {
            "any": [
              {"field": "applicant.livesWithFamilyOrCaregiver", "operator": "eq", "value": true},
              {"field": "applicant.dependsOnFamilyOrCaregiver", "operator": "eq", "value": true}
            ]
          },
          {"field": "applicant.familyOrCaregiverIncomeExceedsApplicablePGK", "operator": "eq", "value": true},
          {"field": "applicant.residesInExcludedInstitution", "operator": "eq", "value": false}
        ]
      },
      "result": "further_assessment_required",
      "assessmentNotes": "Special consideration by JKM; PGK assessment must be verified."
    },
    {
      "ruleCode": "BWE-003",
      "name": "No Preliminary Match",
      "conditions": {
        "not": {
          "any": [
            {"ruleMatched": "BWE-001"},
            {"ruleMatched": "BWE-002"}
          ]
        }
      },
      "result": "no_preliminary_match"
    }
  ]
}',
    eligibility_version = 2,
    updated_at = current_timestamp
where code = 'BWE';
