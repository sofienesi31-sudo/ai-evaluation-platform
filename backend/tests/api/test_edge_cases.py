"""Edge cases across the API: limits, Unicode, empty data and the error envelope."""

import csv
import io
import json

import pytest

from tests.conftest import submission, task_payload

API = "/api/v1"

LIST_ENDPOINTS = ["/tasks", "/evaluations", "/users", "/disagreements"]


@pytest.fixture
def staff(admin, auth_headers):
    return auth_headers(admin)


@pytest.mark.parametrize("path", LIST_ENDPOINTS)
@pytest.mark.parametrize("params", [{"page": 0}, {"page_size": 0}, {"page_size": 101}])
def test_list_endpoints_bound_pagination(client, staff, path, params):
    response = client.get(f"{API}{path}", params=params, headers=staff)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


@pytest.mark.parametrize("path", LIST_ENDPOINTS)
def test_a_page_past_the_end_is_empty_not_an_error(client, staff, path):
    response = client.get(f"{API}{path}", params={"page": 999}, headers=staff)
    assert response.status_code == 200
    assert response.json()["items"] == []


def test_oversized_text_is_refused(client, staff, project):
    payload = task_payload(project["id"], prompt="x" * 100_001)
    response = client.post(f"{API}/tasks", json=payload, headers=staff)
    assert response.status_code == 422
    assert any("prompt" in d["loc"] for d in response.json()["error"]["details"])


def test_unicode_survives_import_storage_and_every_export(
    client, staff, project, evaluator, auth_headers
):
    arabic = "ما هي عاصمة فرنسا؟"
    record = {
        "task_id": "u-1",
        "prompt": arabic,
        "response_a": "باريس 🇫🇷",
        "response_b": "Lyon",
        "language": "ar",
        "category": "factuality",
    }
    files = {
        "file": ("u.jsonl", json.dumps(record, ensure_ascii=False).encode(), "application/x-ndjson")
    }
    form = {"project_id": project["id"], "name": "Unicode"}
    imported = client.post(f"{API}/datasets/import", files=files, data=form, headers=staff)
    assert imported.status_code == 201, imported.text
    dataset_id = imported.json()["dataset"]["id"]

    task = client.get(f"{API}/tasks", params={"q": "u-1"}, headers=staff).json()["items"][0]
    assert client.get(f"{API}/tasks/{task['id']}", headers=staff).json()["prompt"] == arabic
    assignment = client.post(
        f"{API}/tasks/{task['id']}/assignments",
        json={"evaluator_ids": [str(evaluator.id)]},
        headers=staff,
    )
    body = submission(
        assignment.json()["created"][0]["id"],
        explanation="الإجابة الأولى صحيحة والثانية خاطئة تماماً.",
    )
    assert (
        client.post(f"{API}/evaluations", json=body, headers=auth_headers(evaluator)).status_code
        == 201
    )

    jsonl = client.get(
        f"{API}/exports/datasets/{dataset_id}", params={"format": "jsonl"}, headers=staff
    )
    assert json.loads(jsonl.text.splitlines()[0])["response_a"] == "باريس 🇫🇷"
    exported = client.get(f"{API}/exports/evaluations", params={"format": "csv"}, headers=staff)
    rows = list(csv.DictReader(io.StringIO(exported.content.decode("utf-8-sig"))))
    assert rows[0]["explanation"] == body["explanation"]


def test_reports_on_an_empty_database_use_nulls_not_zeros(client, staff):
    report = client.get(f"{API}/analytics", headers=staff).json()
    assert report["overview"]["evaluations"] == 0
    assert report["overview"]["mean_overall_score"] is None
    assert report["quality"]["flagged_share"] is None
    agreement = client.get(f"{API}/analytics/agreement", headers=staff).json()
    assert agreement["raw_agreement"] == {"value": None, "tasks": 0}
    assert agreement["fleiss"]["value"] is None and agreement["pairs"] == []
    export = client.get(f"{API}/exports/evaluations", params={"format": "json"}, headers=staff)
    assert export.status_code == 200 and export.json() == []


@pytest.mark.parametrize(
    ("method", "path", "status", "code"),
    [
        ("GET", "/api/v1/nope", 404, "not_found"),
        ("DELETE", "/api/v1/analytics", 405, "method_not_allowed"),
        ("GET", "/api/v1/tasks/not-a-uuid", 422, "validation_error"),
    ],
)
def test_errors_use_one_envelope(client, staff, method, path, status, code):
    response = client.request(method, path, headers=staff)
    assert response.status_code == status
    error = response.json()["error"]
    assert error["code"] == code and error["message"]


def test_malformed_json_body_is_a_validation_error(client, staff):
    response = client.post(
        f"{API}/tasks", content=b"{not json", headers={**staff, "Content-Type": "application/json"}
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
