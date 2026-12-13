import uuid

import pytest

from tests.conftest import task_payload

TASKS = "/api/v1/tasks"


@pytest.fixture
def headers(reviewer, auth_headers):
    return auth_headers(reviewer)


def _create(client, headers, project_id, **overrides):
    response = client.post(TASKS, json=task_payload(project_id, **overrides), headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_create_and_get_task(client, project, headers):
    created = _create(client, headers, project["id"])
    assert created["status"] == "pending"
    assert {r["slot"] for r in created["responses"]} == {"A", "B"}

    fetched = client.get(f"{TASKS}/{created['id']}", headers=headers).json()
    assert fetched["prompt"] == created["prompt"]
    assert fetched["responses"][0]["model_name"] == "model-alpha"


def test_evaluator_cannot_see_full_tasks_with_model_identity(
    client, project, headers, evaluator, auth_headers
):
    task = _create(client, headers, project["id"])
    evaluator_headers = auth_headers(evaluator)
    assert client.get(TASKS, headers=evaluator_headers).status_code == 403
    assert client.get(f"{TASKS}/{task['id']}", headers=evaluator_headers).status_code == 403


def test_unauthenticated_requests_are_rejected(client):
    assert client.get(TASKS).status_code == 401


def test_create_task_for_unknown_project_is_404(client, headers):
    response = client.post(TASKS, json=task_payload(str(uuid.uuid4())), headers=headers)
    assert response.status_code == 404


def test_create_task_validation_errors_report_location(client, project, headers):
    body = task_payload(project["id"], language="English", responses=[])
    response = client.post(TASKS, json=body, headers=headers)
    assert response.status_code == 422
    locations = {tuple(d["loc"][-1:]) for d in response.json()["error"]["details"]}
    assert ("language",) in locations
    assert ("responses",) in locations


def test_list_tasks_filters_search_sort_and_paginate(client, project, headers):
    _create(client, headers, project["id"], external_id="py-1", category="python_coding")
    _create(
        client,
        headers,
        project["id"],
        external_id="ar-1",
        category="multilingual",
        language="ar",
        prompt="ما هي عاصمة فرنسا؟",
    )
    _create(
        client,
        headers,
        project["id"],
        external_id="fr-1",
        category="multilingual",
        language="fr",
        prompt="Quelle est la capitale de la France ?",
    )

    def ids(**params):
        body = client.get(TASKS, params=params, headers=headers).json()
        return [t["external_id"] for t in body["items"]], body

    assert ids(category="multilingual", sort="external_id")[0] == ["ar-1", "fr-1"]
    assert ids(language="ar")[0] == ["ar-1"]
    assert ids(q="capitale")[0] == ["fr-1"]
    assert ids(q="PY-")[0] == ["py-1"]
    assert ids(sort="-external_id")[0] == ["py-1", "fr-1", "ar-1"]

    page_2, body = ids(sort="external_id", page=2, page_size=2)
    assert page_2 == ["py-1"]
    assert (body["total"], body["pages"], body["page"]) == (3, 2, 2)


def test_search_treats_wildcards_literally(client, project, headers):
    _create(client, headers, project["id"], external_id="t1", prompt="100% sure")
    _create(client, headers, project["id"], external_id="t2", prompt="plain prompt")
    body = client.get(TASKS, params={"q": "%"}, headers=headers).json()
    assert [t["external_id"] for t in body["items"]] == ["t1"]


@pytest.mark.parametrize(
    "params", [{"sort": "prompt"}, {"page": 0}, {"page_size": 101}, {"status": "done"}]
)
def test_list_tasks_rejects_invalid_query(client, headers, params):
    assert client.get(TASKS, params=params, headers=headers).status_code == 422


def test_update_task(client, project, headers):
    task = _create(client, headers, project["id"])
    response = client.patch(
        f"{TASKS}/{task['id']}",
        json={"category": "Code Review", "reference_answer": "s[::-1]"},
        headers=headers,
    )
    assert response.status_code == 200
    assert response.json()["category"] == "code_review"
    assert response.json()["reference_answer"] == "s[::-1]"


def test_delete_task(client, project, headers):
    task = _create(client, headers, project["id"])
    assert client.delete(f"{TASKS}/{task['id']}", headers=headers).status_code == 204
    assert client.get(f"{TASKS}/{task['id']}", headers=headers).status_code == 404


def test_timestamps_are_explicit_utc(client, project, headers):
    task = _create(client, headers, project["id"])
    assert task["created_at"].endswith(("+00:00", "Z"))
