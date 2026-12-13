import uuid

from app.db.base import utcnow
from app.models import (
    CriterionScore,
    Evaluation,
    EvaluationCriterion,
    Preference,
    PresentedOrder,
    Response,
)
from tests.conftest import task_payload

PROJECTS = "/api/v1/projects"


def test_admin_creates_project_with_default_rubric(client, admin, auth_headers):
    response = client.post(
        PROJECTS,
        json={"name": "Coding eval", "annotations_per_task": 3},
        headers=auth_headers(admin),
    )
    assert response.status_code == 201
    project = response.json()
    assert project["blind_mode"] is True
    assert project["annotations_per_task"] == 3

    criteria = client.get(
        f"{PROJECTS}/{project['id']}/criteria", headers=auth_headers(admin)
    ).json()
    assert len(criteria) == 7
    assert [c["position"] for c in criteria] == list(range(7))


def test_non_admin_cannot_create_project(client, reviewer, auth_headers):
    response = client.post(PROJECTS, json={"name": "X"}, headers=auth_headers(reviewer))
    assert response.status_code == 403


def test_any_user_can_read_projects(client, project, evaluator, auth_headers):
    response = client.get(PROJECTS, headers=auth_headers(evaluator))
    assert response.status_code == 200
    assert [p["id"] for p in response.json()] == [project["id"]]


def test_project_names_are_unique_case_insensitive(client, project, admin, auth_headers):
    response = client.post(PROJECTS, json={"name": "TEST PROJECT"}, headers=auth_headers(admin))
    assert response.status_code == 409


def test_update_project_settings(client, project, admin, auth_headers):
    response = client.patch(
        f"{PROJECTS}/{project['id']}",
        json={"blind_mode": False, "safety_gate_threshold": 1},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200
    assert response.json()["blind_mode"] is False
    assert response.json()["safety_gate_threshold"] == 1


def test_update_project_rejects_out_of_range_values(client, project, admin, auth_headers):
    response = client.patch(
        f"{PROJECTS}/{project['id']}", json={"safety_gate_cap": 150}, headers=auth_headers(admin)
    )
    assert response.status_code == 422


def test_get_unknown_project_is_404_and_bad_uuid_is_422(client, admin, auth_headers):
    headers = auth_headers(admin)
    assert client.get(f"{PROJECTS}/{uuid.uuid4()}", headers=headers).status_code == 404
    assert client.get(f"{PROJECTS}/not-a-uuid", headers=headers).status_code == 422


def test_replace_criteria_upserts_by_key_and_keeps_ids(client, project, admin, auth_headers):
    url = f"{PROJECTS}/{project['id']}/criteria"
    headers = auth_headers(admin)
    before = {c["key"]: c["id"] for c in client.get(url, headers=headers).json()}

    body = {
        "criteria": [
            {"key": "safety", "name": "Safety", "weight": 3},
            {"key": "factual_accuracy", "name": "Accuracy", "weight": 2, "allow_na": True},
            {"key": "tone", "name": "Tone", "weight": 0.5},
        ]
    }
    response = client.put(url, json=body, headers=headers)
    assert response.status_code == 200
    after = response.json()
    assert [c["key"] for c in after] == ["safety", "factual_accuracy", "tone"]
    assert after[0]["id"] == before["safety"]
    assert after[1]["name"] == "Accuracy"


def test_cannot_remove_criterion_that_has_scores(
    client, db, project, admin, evaluator, auth_headers
):
    headers = auth_headers(admin)
    task = client.post("/api/v1/tasks", json=task_payload(project["id"]), headers=headers).json()
    criterion = db.query(EvaluationCriterion).filter_by(key="clarity").one()
    response_a = db.query(Response).filter_by(slot="A").one()
    evaluation = Evaluation(
        task_id=uuid.UUID(task["id"]),
        evaluator_id=evaluator.id,
        presented_order=PresentedOrder.AB,
        preference=Preference.A_BETTER,
        explanation="A reverses the string; B returns it unchanged.",
        confidence=4,
        submitted_at=utcnow(),
    )
    evaluation.scores = [
        CriterionScore(criterion_id=criterion.id, response_id=response_a.id, score=4)
    ]
    db.add(evaluation)
    db.commit()

    response = client.put(
        f"{PROJECTS}/{project['id']}/criteria",
        json={"criteria": [{"key": "safety", "name": "Safety", "weight": 1}]},
        headers=headers,
    )
    assert response.status_code == 409
    assert "clarity" in response.json()["error"]["details"]["keys"]
