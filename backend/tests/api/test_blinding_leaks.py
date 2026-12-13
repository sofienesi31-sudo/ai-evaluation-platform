"""In a blind project an evaluator must never learn which model wrote which response.

The test drives every endpoint an evaluator can call, before and after submitting, and
searches each JSON body for model names, canonical A/B fields and task metadata.
"""

import pytest

from tests.conftest import submission, task_payload

API = "/api/v1"
MODELS = ("secret-model-zeta", "secret-model-omega")
# "preference" may appear in the evaluator's own left/right terms; a_better/b_better may not.
CANONICAL_KEYS = {
    "slot",
    "preference",
    "overall_score_a",
    "overall_score_b",
    "model_left",
    "model_right",
    "model_name",
    "presented_order",
}
TASKS = 12  # enough that both presented orders occur (P(all the same) = 2 * 0.5**12)


def _walk(value, path=""):
    if isinstance(value, dict):
        for key, child in value.items():
            yield f"{path}.{key}", key, child
            yield from _walk(child, f"{path}.{key}")
    elif isinstance(value, list):
        for i, child in enumerate(value):
            yield from _walk(child, f"{path}[{i}]")


def assert_blind(response, where: str):
    assert response.status_code in (200, 201), f"{where}: {response.text}"
    text = response.text
    for model in MODELS:
        assert model not in text, f"{where} reveals {model}"
    assert "intended_preference" not in text, f"{where} reveals task metadata"
    for path, key, value in _walk(response.json()):
        if key == "preference" and value in ("a_better", "b_better"):
            raise AssertionError(f"{where} exposes the canonical choice at {path}")
        if key in CANONICAL_KEYS and key != "preference":
            assert value is None, f"{where} exposes {path}={value!r}"


@pytest.fixture
def blind_tasks(client, project, reviewer, auth_headers, evaluator):
    staff = auth_headers(reviewer)
    ids = []
    for i in range(TASKS):
        payload = task_payload(
            project["id"],
            external_id=f"blind-{i}",
            extra={"intended_preference": "a_better"},
            responses=[
                {"slot": "A", "model_name": MODELS[0], "content": f"answer A {i}"},
                {"slot": "B", "model_name": MODELS[1], "content": f"answer B {i}"},
            ],
        )
        task = client.post(f"{API}/tasks", json=payload, headers=staff)
        assert task.status_code == 201
        assigned = client.post(
            f"{API}/tasks/{task.json()['id']}/assignments",
            json={"evaluator_ids": [str(evaluator.id)]},
            headers=staff,
        )
        ids.append(assigned.json()["created"][0]["id"])
    return ids


def test_evaluators_never_see_identities_in_a_blind_project(
    client, project, evaluator, auth_headers, blind_tasks
):
    assert project["blind_mode"] and not project["reveal_identity_after_submit"]
    headers = auth_headers(evaluator)
    get = lambda path, **kw: client.get(f"{API}{path}", headers=headers, **kw)  # noqa: E731

    assert_blind(get("/assignments/me"), "queue")
    assert_blind(get(f"/projects/{project['id']}"), "project")
    assert_blind(get(f"/projects/{project['id']}/criteria"), "criteria")

    left_contents = set()
    for assignment_id in blind_tasks:
        workspace = get(f"/workspace/{assignment_id}")
        assert_blind(workspace, "workspace")
        left_contents.add(workspace.json()["left"]["content"][7])  # "A" or "B"
        submitted = client.post(
            f"{API}/evaluations", json=submission(assignment_id), headers=headers
        )
        assert_blind(submitted, "submission")
        assert_blind(get(f"/evaluations/{submitted.json()['id']}"), "evaluation detail")
        assert_blind(get(f"/workspace/{assignment_id}"), "workspace after submit")

    assert left_contents == {"A", "B"}, "both presented orders should have occurred"
    assert_blind(get("/evaluations", params={"page_size": 100}), "history")
    # Filtering history by canonical fields would let an evaluator recover the mapping.
    assert get("/evaluations", params={"preference": "a_better"}).status_code == 403


def test_identities_appear_after_submission_when_the_project_reveals_them(
    client, project, admin, evaluator, auth_headers, blind_tasks
):
    """Positive control: the same checks would catch the names if they were sent."""
    client.patch(
        f"{API}/projects/{project['id']}",
        json={"reveal_identity_after_submit": True},
        headers=auth_headers(admin),
    )
    headers = auth_headers(evaluator)
    assignment_id = blind_tasks[0]
    assert_blind(client.get(f"{API}/workspace/{assignment_id}", headers=headers), "before")
    submitted = client.post(f"{API}/evaluations", json=submission(assignment_id), headers=headers)
    assert {submitted.json()["model_left"], submitted.json()["model_right"]} == set(MODELS)
