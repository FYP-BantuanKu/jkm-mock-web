update jkm_programs
set eligibility_criteria = json_set(
        eligibility_criteria,
        '$.rules[2].conditions',
        json('{
        "all": [
            {
                "field": "applicant.isPatient",
                "operator": "eq",
                "value": true
            },
            {
                "field": "patient.citizenship",
                "operator": "eq",
                "value": "Malaysian"
            },
            {
                "field": "patient.residenceCountry",
                "operator": "eq",
                "value": "Malaysia"
            },
            {
                "field": "patient.isBedridden",
                "operator": "eq",
                "value": true
            },
            {
                "any": [
                    {
                        "field": "patient.isOKU",
                        "operator": "eq",
                        "value": true
                    },
                    {
                        "field": "patient.hasChronicIllness",
                        "operator": "eq",
                        "value": true
                    }
                ]
            },
            {
                "any": [
                    {
                        "field": "patient.hasCaregiver",
                        "operator": "eq",
                        "value": false
                    },
                    {
                        "all": [
                            {
                                "field": "patient.hasCaregiver",
                                "operator": "eq",
                                "value": true
                            },
                            {
                                "field": "caregiver.citizenship",
                                "operator": "neq",
                                "value": "Malaysian"
                            }
                        ]
                    }
                ]
            },
            {
                "field": "household.monthlyIncome",
                "operator": "lte",
                "value": 5000
            }
        ]
    }')
                           ),
    eligibility_version = 2,
    updated_at = current_timestamp
where code = 'BPT'
  and eligibility_version = 1
  and json_extract(
     eligibility_criteria,
    '$.rules[2].ruleCode'
) = 'BPT-003';
