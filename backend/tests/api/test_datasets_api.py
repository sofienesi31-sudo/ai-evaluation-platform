import json
import uuid

import pytest

from app.models import EvaluationTask
from tests.conftest import submission

API = "/api/v1"


def record(task_id="t1", **overrides) -> dict:
    base = {
        "task_id": task_id,
        "prompt": "What is the capital of France?",
        "response_a": "Paris.",
        "response_b": "Lyon.",
        "model_a": "m-one",
        "model_b": "m-two",
        "category": "Factuality",
        "language": "en",
        "reference_answer": "Paris",
        "metadata": {"synthetic": True, "note": "x"},
    }
    base.update(overrides)
    return base


def jsonl(*records) -> bytes:
    return "\n".join(json.dumps(r, ensure_ascii=False) for r in records).encode()


@pytest.fixture
def staff(reviewer, auth_headers):
    return auth_headers(reviewer)


def upload(client, headers, project_id, content, *, filename="data.jsonl", **form):
    data = {"project_id": project_id, "name": "Batch 1", **form}
    return client.post(
        f"{API}/datasets/import",
        data=data,
        files={"file": (filename, content, "application/octet-stream")},
        headers=headers,
    )


def test_import_creates_dataset_and_tasks(client, staff, project, db):
    content = jsonl(record("t1"), record("t2", language="ar", prompt="ما هي عاصمة فرنسا؟"))
    response = upload(client, staff, project["id"], content, is_synthetic="true")
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["dry_run"] is False and body["record_count"] == 2
    assert body["languages"] == {"en": 1, "ar": 1}
    dataset = body["dataset"]
    assert dataset["task_count"] == 2 and dataset["is_synthetic"] is True
    assert dataset["source_format"] == "jsonl" and dataset["source_filename"] == "data.jsonl"

    tasks = db.query(EvaluationTask).filter_by(dataset_id=uuid.UUID(dataset["id"])).all()
    assert {t.external_id for t in tasks} == {"t1", "t2"}
    task = next(t for t in tasks if t.external_id == "t1")
    assert task.category == "factuality" and task.extra == {"synthetic": True, "note": "x"}
    assert {r.slot.value: r.model_name for r in task.responses} == {"A": "m-one", "B": "m-two"}

    listed = client.get(f"{API}/tasks", params={"project_id": project["id"]}, headers=staff)
    assert listed.json()["total"] == 2


def test_json_array_upload(client, staff, project):
    content = json.dumps([record("a"), record("b")]).encode()
    response = upload(client, staff, project["id"], content, filename="tasks.json")
    assert response.status_code == 201
    assert response.json()["dataset"]["source_format"] == "json"


def test_dry_run_validates_without_saving(client, staff, project):
    response = upload(client, staff, project["id"], jsonl(record()), dry_run="true")
    assert response.status_code == 200
    assert response.json()["dry_run"] is True and response.json()["dataset"] is None
    assert client.get(f"{API}/datasets", headers=staff).json() == []


def test_invalid_records_import_nothing_and_list_every_problem(client, staff, project):
    content = jsonl(record("t1"), record("t2", response_b=""), record("t1")) + b"\n{oops"
    response = upload(client, staff, project["id"], content)
    assert response.status_code == 422
    error = response.json()["error"]
    assert "nothing was imported" in error["message"]
    assert [d["location"] for d in error["details"]] == ["line 2", "line 3", "line 4"]
    assert client.get(f"{API}/datasets", headers=staff).json() == []
    assert client.get(f"{API}/tasks", headers=staff).json()["total"] == 0


@pytest.mark.parametrize(
    ("filename", "content", "message"),
    [
        ("data.csv", b"a,b", ".json or .jsonl"),
        ("data.json", b"{oops", "Invalid JSON"),
        ("data.jsonl", b"", "no tasks"),
    ],
)
def test_unusable_files_are_rejected(client, staff, project, filename, content, message):
    response = upload(client, staff, project["id"], content, filename=filename)
    assert response.status_code == 422
    assert message in response.json()["error"]["message"]


def test_upload_size_limit(client, app, staff, project):
    app.state.settings.max_upload_bytes = 200
    response = upload(client, staff, project["id"], jsonl(record(), record("t2")))
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


def test_duplicate_dataset_name_in_project_conflicts(client, staff, project):
    assert upload(client, staff, project["id"], jsonl(record())).status_code == 201
    response = upload(client, staff, project["id"], jsonl(record()), name="batch 1")
    assert response.status_code == 409


def test_unknown_project_is_404(client, staff):
    assert upload(client, staff, str(uuid.uuid4()), jsonl(record())).status_code == 404


def test_evaluators_cannot_import_or_list(client, evaluator, auth_headers, project):
    headers = auth_headers(evaluator)
    assert upload(client, headers, project["id"], jsonl(record())).status_code == 403
    assert client.get(f"{API}/datasets", headers=headers).status_code == 403


def test_list_reports_progress(client, staff, project, evaluator, auth_headers):
    dataset = upload(client, staff, project["id"], jsonl(record("t1"), record("t2"))).json()
    task_id = client.get(f"{API}/tasks", headers=staff).json()["items"][0]["id"]
    assignment = client.post(
        f"{API}/tasks/{task_id}/assignments",
        json={"evaluator_ids": [str(evaluator.id)]},
        headers=staff,
    ).json()["created"][0]
    submitted = client.post(
        f"{API}/evaluations", json=submission(assignment["id"]), headers=auth_headers(evaluator)
    )
    assert submitted.status_code == 201, submitted.text

    [listed] = client.get(
        f"{API}/datasets", params={"project_id": project["id"]}, headers=staff
    ).json()
    assert listed["id"] == dataset["dataset"]["id"]
    assert (listed["task_count"], listed["evaluated_task_count"], listed["evaluation_count"]) == (
        2,
        1,
        1,
    )
    assert listed["imported_by_name"]

    # Evaluated datasets are protected from deletion.
    assert client.delete(f"{API}/datasets/{listed['id']}", headers=staff).status_code == 409


def test_delete_removes_tasks(client, staff, project):
    dataset_id = upload(client, staff, project["id"], jsonl(record())).json()["dataset"]["id"]
    assert client.delete(f"{API}/datasets/{dataset_id}", headers=staff).status_code == 204
    assert client.get(f"{API}/tasks", headers=staff).json()["total"] == 0
    assert client.delete(f"{API}/datasets/{dataset_id}", headers=staff).status_code == 404


@pytest.mark.parametrize("fmt", ["jsonl", "json"])
def test_dataset_export_round_trips(client, staff, project, fmt):
    original = [record("t1", reference_sources=["Atlas"]), record("t2", language="fr")]
    dataset_id = upload(client, staff, project["id"], jsonl(*original)).json()["dataset"]["id"]

    exported = client.get(
        f"{API}/exports/datasets/{dataset_id}", params={"format": fmt}, headers=staff
    )
    assert exported.status_code == 200
    assert "attachment" in exported.headers["content-disposition"]
    assert f'.{fmt}"' in exported.headers["content-disposition"]

    reimported = upload(
        client, staff, project["id"], exported.content, filename=f"x.{fmt}", name="Copy"
    )
    assert reimported.status_code == 201, reimported.text
    records = (
        json.loads(exported.text)
        if fmt == "json"
        else [json.loads(line) for line in exported.text.splitlines()]
    )
    assert {r["task_id"] for r in records} == {"t1", "t2"}
    assert records[0]["metadata"] == {"synthetic": True, "note": "x"}
    assert records[0]["category"] == "factuality"


def test_dataset_export_rejects_csv(client, staff, project):
    dataset_id = upload(client, staff, project["id"], jsonl(record())).json()["dataset"]["id"]
    response = client.get(
        f"{API}/exports/datasets/{dataset_id}", params={"format": "csv"}, headers=staff
    )
    assert response.status_code == 422
