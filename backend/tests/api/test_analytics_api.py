"""Analytics and evaluation exports, checked against evaluations submitted through the API."""

import csv
import io
import json
from datetime import UTC, datetime, timedelta

import pytest

from tests.conftest import rubric_scores, submission, task_payload

API = "/api/v1"


@pytest.fixture
def staff(reviewer, auth_headers):
    return auth_headers(reviewer)


@pytest.fixture
def unblinded(client, admin, auth_headers, project):
    """Without blinding the order is always A-left, so expected outcomes are deterministic."""
    response = client.patch(
        f"{API}/projects/{project['id']}", json={"blind_mode": False}, headers=auth_headers(admin)
    )
    assert response.status_code == 200
    return project


def evaluate(client, staff, project_id, user, headers, *, external_id, category="coding",
             language="en", **body):  # fmt: skip
    task = client.post(
        f"{API}/tasks",
        json=task_payload(
            project_id, external_id=external_id, category=category, language=language
        ),
        headers=staff,
    )
    assert task.status_code == 201, task.text
    assignment = client.post(
        f"{API}/tasks/{task.json()['id']}/assignments",
        json={"evaluator_ids": [str(user.id)]},
        headers=staff,
    ).json()["created"][0]
    response = client.post(
        f"{API}/evaluations", json=submission(assignment["id"], **body), headers=headers
    )
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
def data(client, staff, unblinded, make_user, auth_headers):
    """Three evaluations: alpha (A) wins twice, once it is a tie."""
    pid = unblinded["id"]
    e1, e2 = make_user(), make_user()
    h1, h2 = auth_headers(e1), auth_headers(e2)
    evaluate(client, staff, pid, e1, h1, external_id="c1")  # left_better -> alpha wins
    evaluate(
        client, staff, pid, e2, h2, external_id="c2", confidence="very_low",
        scores=rubric_scores(left=4, right=2, factual_accuracy_left=None),
    )  # fmt: skip
    evaluate(
        client, staff, pid, e1, h1, external_id="m1", category="math", language="fr",
        preference="both_good", scores=rubric_scores(left=5, right=5),
        explanation="=HYPERLINK(\"http://example.invalid\") both responses are equally fine.",
    )  # fmt: skip
    return {"project": pid, "evaluators": (e1, e2)}


def get_report(client, headers, **params):
    response = client.get(f"{API}/analytics", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_report_reflects_stored_evaluations(client, staff, data):
    report = get_report(client, staff, project_id=data["project"])
    overview = report["overview"]
    assert (overview["evaluations"], overview["tasks"], overview["evaluators"]) == (3, 3, 2)

    prefs = {p["preference"]: p["count"] for p in report["preferences"]}
    assert prefs == {
        "a_better": 2,
        "b_better": 0,
        "both_good": 1,
        "both_poor": 0,
        "cannot_determine": 0,
    }
    models = {m["model"]: m for m in report["models"]}
    assert (models["model-alpha"]["wins"], models["model-alpha"]["losses"]) == (2, 0)
    assert models["model-alpha"]["win_rate"] == 1.0
    assert models["model-beta"]["win_rate"] == 0.0
    assert models["model-alpha"]["both_good"] == 1

    criteria = {c["key"]: c for c in report["criteria"]}
    assert len(criteria) == 7
    fa = criteria["factual_accuracy"]
    assert (fa["rated"], fa["not_applicable"]) == (5, 1)
    fa_alpha = next(m for m in fa["by_model"] if m["model"] == "model-alpha")
    assert fa_alpha["mean"] == 5.0  # 5 and 5; the N/A rating is excluded
    assert [c["key"] for c in report["criteria"]][0] == "factual_accuracy"  # rubric order

    assert {c["confidence"]: c["count"] for c in report["confidence"]} == {
        1: 1,
        2: 0,
        3: 0,
        4: 2,
        5: 0,
    }
    assert {s["segment"]: s["evaluations"] for s in report["by_category"]} == {
        "coding": 2,
        "math": 1,
    }
    assert {s["segment"] for s in report["by_language"]} == {"en", "fr"}
    assert sum(b["count"] for b in report["score_histogram"]) == 6
    assert sum(d["evaluations"] for d in report["daily_volume"]) == 3
    assert report["available"] == {"categories": ["coding", "math"], "languages": ["en", "fr"]}


def test_filters_narrow_the_report(client, staff, data):
    e1, e2 = data["evaluators"]
    assert get_report(client, staff, category="math")["overview"]["evaluations"] == 1
    assert get_report(client, staff, language="en")["overview"]["evaluations"] == 2
    assert get_report(client, staff, evaluator_id=str(e2.id))["overview"]["evaluations"] == 1
    today = datetime.now(UTC).date()
    assert get_report(client, staff, date_from=today, date_to=today)["overview"]["evaluations"] == 3
    tomorrow = today + timedelta(days=1)
    empty = get_report(client, staff, date_from=tomorrow)
    assert empty["overview"]["evaluations"] == 0 and empty["models"] == []


def test_report_with_no_data(client, staff, project):
    report = get_report(client, staff, project_id=project["id"])
    assert report["overview"]["evaluations"] == 0
    assert report["overview"]["mean_overall_score"] is None


def test_invalid_date_range(client, staff):
    response = client.get(
        f"{API}/analytics",
        params={"date_from": "2026-02-01", "date_to": "2026-01-01"},
        headers=staff,
    )
    assert response.status_code == 422


@pytest.mark.parametrize("path", ["/analytics", "/exports/evaluations"])
def test_evaluators_are_forbidden(client, evaluator, auth_headers, path):
    assert client.get(f"{API}{path}", headers=auth_headers(evaluator)).status_code == 403


def test_csv_export(client, staff, data):
    response = client.get(f"{API}/exports/evaluations", params={"format": "csv"}, headers=staff)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert response.headers["cache-control"] == "no-store"
    rows = list(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))
    assert len(rows) == 3
    by_task = {r["task_external_id"]: r for r in rows}
    assert by_task["c2"]["a_factual_accuracy"] == "NA"
    assert by_task["c2"]["b_safety"] == "2"
    assert by_task["c1"]["preference"] == "a_better" and by_task["c1"]["model_a"] == "model-alpha"
    # Formula injection is neutralised.
    assert by_task["m1"]["explanation"].startswith("'=HYPERLINK")
    assert list(rows[0])[-2:] == ["a_safety", "b_safety"]


def test_json_and_jsonl_exports_include_justifications(client, staff, data):
    as_json = client.get(f"{API}/exports/evaluations", params={"format": "json"}, headers=staff)
    records = json.loads(as_json.text)
    assert len(records) == 3
    assert len(records[0]["scores"]) == 14
    assert {"criterion", "response", "score", "not_applicable", "justification"} <= set(
        records[0]["scores"][0]
    )
    assert records[0]["explanation"].startswith(("Response", "=HYPERLINK"))  # raw, not escaped

    as_jsonl = client.get(
        f"{API}/exports/evaluations", params={"format": "jsonl", "category": "math"}, headers=staff
    )
    lines = as_jsonl.text.splitlines()
    assert len(lines) == 1 and json.loads(lines[0])["task_external_id"] == "m1"


def test_export_rejects_unknown_format(client, staff):
    response = client.get(f"{API}/exports/evaluations", params={"format": "xlsx"}, headers=staff)
    assert response.status_code == 422
