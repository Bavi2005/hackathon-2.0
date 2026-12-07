"""End-to-end tests for the employee review workflow.

The FastAPI app is exercised through TestClient against a temporary database so
the real db.json is untouched. Override explanations only spawn when no auditor
comment is supplied; a comment is always sent here, so no AI call is made.
"""
import pytest
from fastapi.testclient import TestClient

import api


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db = api.SimpleDB(db_file=str(tmp_path / "test_db.json"))
    monkeypatch.setattr(api, "db", db)
    with TestClient(api.app) as c:
        yield c


def _submit(client, payload, domain="loan"):
    res = client.post("/applications", params={"decision_type": domain}, json=payload)
    assert res.status_code == 200, res.text
    return res.json()


def test_valid_application_enters_pending_human_queue(client):
    app = _submit(client, {"monthly_income": 3000, "credit_score": 650, "loan_amount": 1000})

    assert app["status"] == "pending_human"
    assert app["ai_result"]["decision"]["status"] in ("APPROVED", "REJECTED")
    assert app["ai_result"]["data_quality"]["status"] == "complete"
    assert app["ai_result"]["key_metrics"]["decision_stability"] is not None

    pending = client.get("/applications", params={"status": "pending"}).json()
    assert [a["id"] for a in pending] == [app["id"]]


def test_human_approval_is_recorded_and_moves_to_history(client):
    app = _submit(client, {"monthly_income": 3000, "credit_score": 650, "loan_amount": 1000})

    res = client.post(
        f"/applications/{app['id']}/review",
        params={"decision": "approved", "comment": "Verified payslips and income documents."},
    )
    assert res.status_code == 200
    reviewed = res.json()
    assert reviewed["status"] == "approved"
    assert reviewed["final_decision"] == "approved"
    assert reviewed["reviewer_comment"] == "Verified payslips and income documents."
    assert reviewed["reviewed_at"]

    pending = client.get("/applications", params={"status": "pending"}).json()
    history = client.get("/applications", params={"status": "history"}).json()
    completed = client.get("/applications", params={"status": "completed"}).json()
    assert app["id"] not in [a["id"] for a in pending]
    assert app["id"] in [a["id"] for a in history]
    assert app["id"] in [a["id"] for a in completed]


def test_human_rejection_overriding_ai_is_flagged(client):
    # This application is auto-approved by the rules, so rejecting it is an override.
    app = _submit(client, {"monthly_income": 8000, "credit_score": 750, "loan_amount": 5000})
    assert app["ai_result"]["decision"]["status"] == "APPROVED"

    reviewed = client.post(
        f"/applications/{app['id']}/review",
        params={"decision": "rejected", "comment": "Income could not be independently verified."},
    ).json()
    assert reviewed["status"] == "rejected"
    assert reviewed["is_override"] is True


def test_review_rejects_unknown_decision(client):
    app = _submit(client, {"monthly_income": 3000, "credit_score": 650, "loan_amount": 1000})
    res = client.post(f"/applications/{app['id']}/review", params={"decision": "maybe"})
    assert res.status_code in (400, 422)  # FastAPI validation rejects the pattern


def test_review_unknown_application_returns_404(client):
    res = client.post("/applications/APP-0000/review", params={"decision": "approved"})
    assert res.status_code == 404


def test_incomplete_application_is_not_auto_decided(client):
    app = _submit(client, {"monthly_income": 5000, "loan_amount": 10000})  # no credit score

    assert app["status"] == "pending_human"
    result = app["ai_result"]
    assert result["decision"]["status"] == "INSUFFICIENT_DATA"
    assert result["decision"]["score"] is None
    assert result["decision"]["requires_human_review"] is True
    assert result["key_metrics"]["decision_stability"] is None
    assert "credit_score" in result["data_quality"]["missing_fields"]
    assert result["data_quality"]["fields"]["credit_score"]["value"] is None

    # A human can still resolve it after obtaining the missing information.
    reviewed = client.post(
        f"/applications/{app['id']}/review",
        params={"decision": "approved", "comment": "Credit score obtained from bureau directly."},
    ).json()
    assert reviewed["status"] == "approved"


def test_audit_log_surfaces_stability_and_data_quality(client):
    app = _submit(client, {"monthly_income": 3000, "credit_score": 650, "loan_amount": 1000})
    client.post(
        f"/applications/{app['id']}/review",
        params={"decision": "approved", "comment": "Reviewed and approved."},
    )

    res = client.get("/audit-log")
    assert res.status_code == 200
    entries = res.json()
    entry = next(e for e in entries if e["application_id"] == app["id"])
    assert entry["data_quality"]["status"] == "complete"
    assert entry["decision_stability"] == app["ai_result"]["key_metrics"]["decision_stability"]
    # No confidence score is emitted (it was never a calibrated probability).
    assert entry["ai_confidence"] is None
    assert entry["final_status"] == "approved"


def test_non_object_payload_is_rejected(client):
    res = client.post("/applications", params={"decision_type": "loan"}, json=[1, 2, 3])
    assert res.status_code in (400, 422)
