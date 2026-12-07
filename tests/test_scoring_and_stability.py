"""Decision-boundary tests: the required scores, plus the approval rules and
decision-stability metric that the frontend presents.

All inputs that are not loan fields are constructed so the insurance rule engine
produces the exact target score (start 50; age 30 => +0; claim_amount alone
produces no score change; claims 0 => +25).
"""
import math

import pytest

from xai_agent import (
    APPROVAL_THRESHOLD,
    STABILITY_FULL_MARGIN,
    fast_decision,
    calculate_decision_stability,
    describe_decision_stability,
)


# Inputs whose rule-engine score is exactly the target value. Scores 55 and 60
# are produced by the job rules (which do not default the loan inputs); 65, 75
# and 90 by the insurance rules (start 50, age band, claims history).
APPLICANTS_AT_SCORE = {
    55: ("job", {"years_experience": 1, "education": "bachelor", "skills_match": 50}),   # 50 - 5 + 10
    60: ("job", {"years_experience": 2, "education": "high school", "skills_match": 50}),  # 50 + 10
    65: ("insurance", {"age": 65, "claims": 0}),        # 50 - 10 + 25
    75: ("insurance", {"age": 30, "claims": 0}),        # 50 + 0 + 25
    90: ("insurance", {"age": 24, "claims": 0}),        # 50 + 15 + 25
}


def _at(score: int):
    domain, applicant = APPLICANTS_AT_SCORE[score]
    return domain, applicant


# Scores at and around the approval boundary ---------------------------------

@pytest.mark.parametrize("score", [55, 60, 65, 75, 90])
def test_target_scores(score):
    domain, applicant = _at(score)
    result = fast_decision(domain, applicant)
    assert result["decision"]["score"] == score
    assert result["decision"]["approval_threshold"] == APPROVAL_THRESHOLD
    expected_status = "APPROVED" if score >= APPROVAL_THRESHOLD else "REJECTED"
    assert result["decision"]["status"] == expected_status


def test_score_exactly_at_threshold_is_approved():
    # 55 is the approvals boundary and the comparison is inclusive.
    domain, applicant = _at(55)
    assert fast_decision(domain, applicant)["decision"]["status"] == "APPROVED"

    # Below the threshold is rejected (50 + 0 - 10 + 5 = 45).
    below = fast_decision("insurance", {"age": 61, "claims": 1})
    assert below["decision"]["score"] == 45
    assert below["decision"]["status"] == "REJECTED"


@pytest.mark.parametrize("score,expected", [
    (55, 0.0),     # exactly on the threshold
    (60, 25.0),    # 5 points over
    (65, 50.0),    # 10 points over
    (75, 100.0),   # 20 points = full margin
    (90, 100.0),   # clamped at 100
])
def test_decision_stability_for_scores(score, expected):
    domain, applicant = _at(score)
    result = fast_decision(domain, applicant)
    assert result["key_metrics"]["decision_stability"] == expected
    assert result["decision_stability_explanation"]


def test_stability_is_separation_not_probability():
    for score in (55, 60, 65, 75, 90):
        domain, applicant = _at(score)
        result = fast_decision(domain, applicant)
        # The deprecated score/100 value must never be exposed.
        assert result["key_metrics"]["approval_probability"] is None
        assert result["decision"]["confidence"] is None
        assert result["reliability_metadata"]["is_statistically_calibrated"] is False


def test_threshold_is_inclusive():
    domain, applicant = _at(55)
    assert fast_decision(domain, applicant)["decision"]["status"] == "APPROVED"


def test_calculate_stability_edges():
    assert calculate_decision_stability(55, 55, 20) == 0.0
    assert calculate_decision_stability(35, 55, 20) == 100.0
    assert calculate_decision_stability(0, 55, 20) == 100.0
    with pytest.raises(ValueError):
        calculate_decision_stability(math.inf)
    with pytest.raises(ValueError):
        calculate_decision_stability(60, 55, 0)


def test_describe_stability_never_claims_probability():
    text = describe_decision_stability(0, 55, 55).lower()
    assert "probability" in text and "not the probability" in text
    assert "confidence" not in text


# Valid, complete loan application -------------------------------------------

def test_valid_loan_application_is_complete_and_scored():
    result = fast_decision("loan", {
        "monthly_income": 3000,
        "credit_score": 650,
        "loan_amount": 1000,
    })
    assert result["data_quality"]["status"] == "complete"
    assert result["data_quality"]["valid"] is True
    assert result["data_quality"]["validity_ratio"] == 1.0
    assert result["data_quality"]["missing_fields"] == []
    assert result["data_quality"]["invalid_fields"] == []
    assert result["decision"]["score"] is not None
    assert result["decision"]["status"] in ("APPROVED", "REJECTED")
    assert isinstance(result["key_metrics"]["decision_stability"], float)


# Missing / invalid required fields: no score, no fabricated default ---------

@pytest.mark.parametrize("missing_field", ["monthly_income", "credit_score", "loan_amount"])
def test_missing_required_loan_field_is_routed_for_review(missing_field):
    applicant = {"monthly_income": 5000, "credit_score": 700, "loan_amount": 10000}
    del applicant[missing_field]

    result = fast_decision("loan", applicant)

    assert result["decision"]["status"] == "INSUFFICIENT_DATA"
    assert result["decision"]["score"] is None
    assert result["decision"]["requires_human_review"] is True
    assert result["key_metrics"]["risk_score"] is None
    assert result["key_metrics"]["decision_stability"] is None
    assert missing_field in result["data_quality"]["missing_fields"]
    assert result["data_quality"]["valid"] is False
    # The message says it was not provided, rather than assuming a value.
    assert result["data_quality"]["fields"][missing_field]["value"] is None
    assert not result["data_quality"]["fields"][missing_field]["provided"]


def test_credit_score_zero_is_valid_not_missing():
    result = fast_decision("loan", {
        "monthly_income": 3000,
        "credit_score": 0,
        "loan_amount": 1000,
    })
    assert result["data_quality"]["fields"]["credit_score"]["valid"] is True
    assert result["data_quality"]["fields"]["credit_score"]["value"] == 0.0
    assert "credit_score" not in result["data_quality"]["missing_fields"]
    # A zero score is a legitimate very poor score, so scoring proceeds.
    assert result["decision"]["status"] in ("APPROVED", "REJECTED")
    assert result["decision"]["score"] is not None


def test_negative_loan_amount_is_rejected_before_scoring():
    result = fast_decision("loan", {
        "monthly_income": 3000,
        "credit_score": 650,
        "loan_amount": -5000,
    })
    assert result["decision"]["status"] == "VALIDATION_ERROR"
    assert result["decision"]["score"] is None
    assert "loan_amount" in result["data_quality"]["invalid_fields"]
    assert result["data_quality"]["fields"]["loan_amount"]["issue"] == "out_of_range"


@pytest.mark.parametrize("field,value", [
    ("monthly_income", "not-a-number"),
    ("credit_score", "650abc"),
    ("loan_amount", "lots"),
    ("monthly_income", ""),
    ("loan_amount", None),
])
def test_non_numeric_loan_inputs_are_rejected(field, value):
    applicant = {"monthly_income": 3000, "credit_score": 650, "loan_amount": 1000}
    applicant[field] = value

    result = fast_decision("loan", applicant)

    assert result["decision"]["score"] is None
    assert result["decision"]["status"] in ("INSUFFICIENT_DATA", "VALIDATION_ERROR")
    reported = result["data_quality"]["missing_fields"] + result["data_quality"]["invalid_fields"]
    assert field in reported
    assert result["data_quality"]["fields"][field]["value"] is None


def test_missing_fields_are_never_silently_replaced():
    """A partial application must not be scored using fabricated defaults."""
    result = fast_decision("loan", {"monthly_income": 8000})

    assert result["decision"]["score"] is None
    assert result["decision"]["status"] == "INSUFFICIENT_DATA"
    assert set(result["data_quality"]["missing_fields"]) == {"credit_score", "loan_amount"}
    for field in ("credit_score", "loan_amount"):
        assert result["data_quality"]["fields"][field]["value"] is None
    # No ordinary (approve/reject) recommendation leaks out.
    assert result["decision"]["status"] not in ("APPROVED", "REJECTED")
    # Explanations must not quote invented numbers for the absent fields.
    assert "score of 0" not in result["decision"]["reasoning"].lower()
