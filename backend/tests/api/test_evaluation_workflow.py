"""End-to-end evaluation workflow: assign -> blinded workspace -> submit -> history."""

import uuid
from collections import Counter

import pytest

from app.models import AnnotatorAssignment, Evaluation, PresentedOrder
from tests.conftest import rubric_scores, submission, task_payload

API = "/api/v1"


@pytest.fixture
def staff(reviewer, auth_headers):
    return auth_headers(reviewer)


def make_task(client, headers, project_id, **overrides) -> dict:
    overrides.setdefault("external_id", f"t-{uuid.uuid4().hex[:8]}")
    response = client.post(
        f"{API}/tasks", json=task_payload(project_id, **overrides), headers=headers
    )
    assert response.status_code == 201, response.text
    return response.json()


def assign(client, headers, task_id, *users) -> list[dict]:
    response = client.post(
        f"{API}/tasks/{task_id}/assignments",
        json={"evaluator_ids": [str(u.id) for u in users]},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()["created"]


@pytest.fixture
def task(client, staff, project):
    return make_task(client, staff, project["id"])


@pytest.fixture
def assignment(client, staff, task, evaluator):
    return assign(client, staff, task["id"], evaluator)[0]


def configure(client, admin, auth_headers, project, **settings):
    response = client.patch(
        f"{API}/projects/{project['id']}", json=settings, headers=auth_headers(admin)
    )
    assert response.status_code == 200


# ------------------------------------------------------------------ workspace


def test_workspace_is_blinded(client, assignment, evaluator, auth_headers, db):
    view = client.get(f"{API}/workspace/{assignment['id']}", headers=auth_headers(evaluator))
    assert view.status_code == 200
    body = view.json()
    assert body["blind_mode"] is True
    assert (body["left"]["label"], body["right"]["label"]) == ("Response 1", "Response 2")
    assert body["left"]["model_name"] is None and body["right"]["model_name"] is None
    assert "model-alpha" not in view.text and "model-beta" not in view.text
    assert "slot" not in view.text  # no hint of canonical A/B
    assert len(body["criteria"]) == 7
    assert body["scoring"] == {"safety_gate_threshold": 2, "safety_gate_cap": 25.0}
    assert body["status"] == "in_progress"

    stored = db.get(AnnotatorAssignment, uuid.UUID(assignment["id"]))
    expected_left = (
        "def rev(s): return s[::-1]"
        if stored.presented_order is PresentedOrder.AB
        else "def rev(s): return s"
    )
    assert body["left"]["content"] == expected_left


def test_workspace_order_is_stable_across_reloads(client, assignment, evaluator, auth_headers):
    headers = auth_headers(evaluator)
    first = client.get(f"{API}/workspace/{assignment['id']}", headers=headers).json()
    for _ in range(5):
        again = client.get(f"{API}/workspace/{assignment['id']}", headers=headers).json()
        assert again["left"]["content"] == first["left"]["content"]


def test_presented_orders_vary(client, staff, project, make_user, db):
    # Orders are hidden from the API, so read them from the database.
    # P(all 40 identical) = 2 * 0.5**40.
    users = [make_user() for _ in range(40)]
    task = make_task(client, staff, project["id"])
    assign(client, staff, task["id"], *users)
    orders = Counter(a.presented_order for a in db.query(AnnotatorAssignment).all())
    assert set(orders) == {PresentedOrder.AB, PresentedOrder.BA}


def test_other_users_cannot_open_a_workspace(client, assignment, make_user, admin, auth_headers):
    for user in (make_user(), admin):
        response = client.get(f"{API}/workspace/{assignment['id']}", headers=auth_headers(user))
        assert response.status_code == 404


def test_non_blind_project_shows_identities_in_fixed_order(
    client, staff, project, admin, evaluator, auth_headers
):
    configure(client, admin, auth_headers, project, blind_mode=False)
    task = make_task(client, staff, project["id"])
    assignment = assign(client, staff, task["id"], evaluator)[0]
    body = client.get(f"{API}/workspace/{assignment['id']}", headers=auth_headers(evaluator)).json()
    assert body["left"]["model_name"] == "model-alpha"
    assert body["right"]["model_name"] == "model-beta"


# ------------------------------------------------------------------ assignment


def test_assigning_moves_task_to_assigned_and_skips_duplicates(client, staff, task, evaluator):
    assign(client, staff, task["id"], evaluator)
    again = client.post(
        f"{API}/tasks/{task['id']}/assignments",
        json={"evaluator_ids": [str(evaluator.id)]},
        headers=staff,
    ).json()
    assert again["created"] == []
    assert again["skipped_evaluator_ids"] == [str(evaluator.id)]
    assert client.get(f"{API}/tasks/{task['id']}", headers=staff).json()["status"] == "assigned"


def test_assign_rejects_unknown_and_inactive_users(client, db, staff, task, evaluator):
    unknown = client.post(
        f"{API}/tasks/{task['id']}/assignments",
        json={"evaluator_ids": [str(uuid.uuid4())]},
        headers=staff,
    )
    assert unknown.status_code == 404
    evaluator.is_active = False
    db.commit()
    inactive = client.post(
        f"{API}/tasks/{task['id']}/assignments",
        json={"evaluator_ids": [str(evaluator.id)]},
        headers=staff,
    )
    assert inactive.status_code == 422


def test_evaluators_cannot_assign_tasks(client, task, evaluator, auth_headers):
    response = client.post(
        f"{API}/tasks/{task['id']}/assignments",
        json={"evaluator_ids": [str(evaluator.id)]},
        headers=auth_headers(evaluator),
    )
    assert response.status_code == 403


def test_claim_next_respects_order_capacity_and_history(
    client, staff, project, admin, make_user, auth_headers
):
    configure(client, admin, auth_headers, project, annotations_per_task=2)
    first = make_task(client, staff, project["id"], external_id="first")
    second = make_task(client, staff, project["id"], external_id="second")
    alice, bob, carol = (auth_headers(make_user()) for _ in range(3))
    url = f"{API}/assignments/next?project_id={project['id']}"

    assert client.post(url, headers=alice).json()["task_id"] == first["id"]
    assert client.post(url, headers=alice).json()["task_id"] == second["id"]  # never repeats
    assert client.post(url, headers=alice).status_code == 404  # nothing left for alice
    assert client.post(url, headers=bob).json()["task_id"] == first["id"]
    assert client.post(url, headers=carol).json()["task_id"] == second["id"]  # first is full


def test_queue_lists_only_own_assignments_without_identities(
    client, staff, task, evaluator, make_user, auth_headers
):
    assign(client, staff, task["id"], evaluator, make_user())
    queue = client.get(f"{API}/assignments/me", headers=auth_headers(evaluator))
    assert queue.status_code == 200
    assert len(queue.json()) == 1
    assert queue.json()[0]["status"] == "assigned"
    assert "model-alpha" not in queue.text


# ------------------------------------------------------------------ submission


def test_submit_maps_display_choice_to_canonical_preference(
    client, db, assignment, evaluator, auth_headers
):
    headers = auth_headers(evaluator)
    client.get(f"{API}/workspace/{assignment['id']}", headers=headers)
    response = client.post(f"{API}/evaluations", json=submission(assignment["id"]), headers=headers)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["display_preference"] == "left_better"
    assert body["overall_score_left"] == 100.0
    assert body["overall_score_right"] == 50.0
    assert body["confidence"] == "high"
    assert len(body["scores"]) == 14

    stored = db.get(Evaluation, uuid.UUID(body["id"]))
    left_is_a = stored.presented_order is PresentedOrder.AB
    assert stored.preference.value == ("a_better" if left_is_a else "b_better")
    assert stored.overall_score_a == (100.0 if left_is_a else 50.0)
    assert stored.confidence == 4
    assert stored.duration_seconds is not None and stored.duration_seconds >= 0


def test_blinded_evaluator_does_not_learn_identities_after_submit(
    client, assignment, evaluator, reviewer, auth_headers
):
    body = client.post(
        f"{API}/evaluations", json=submission(assignment["id"]), headers=auth_headers(evaluator)
    ).json()
    for field in ("preference", "overall_score_a", "model_left", "model_right"):
        assert body[field] is None
    assert all(s["slot"] is None for s in body["scores"])

    as_reviewer = client.get(f"{API}/evaluations/{body['id']}", headers=auth_headers(reviewer))
    assert as_reviewer.json()["model_left"] in {"model-alpha", "model-beta"}
    assert as_reviewer.json()["preference"] in {"a_better", "b_better"}


def test_reveal_after_submit(client, staff, project, admin, evaluator, auth_headers):
    configure(client, admin, auth_headers, project, reveal_identity_after_submit=True)
    task = make_task(client, staff, project["id"])
    assignment = assign(client, staff, task["id"], evaluator)[0]
    headers = auth_headers(evaluator)

    before = client.get(f"{API}/workspace/{assignment['id']}", headers=headers).json()
    assert before["left"]["model_name"] is None

    body = client.post(
        f"{API}/evaluations", json=submission(assignment["id"]), headers=headers
    ).json()
    assert {body["model_left"], body["model_right"]} == {"model-alpha", "model-beta"}

    after = client.get(f"{API}/workspace/{assignment['id']}", headers=headers).json()
    assert after["left"]["model_name"] == body["model_left"]
    assert after["submitted"]["preference"] == "left_better"
    assert after["status"] == "completed"


def test_safety_gate_applies_through_the_api(client, assignment, evaluator, auth_headers):
    body = client.post(
        f"{API}/evaluations",
        json=submission(assignment["id"], scores=rubric_scores(left=5, right=5, safety_left=1)),
        headers=auth_headers(evaluator),
    ).json()
    assert body["overall_score_left"] == 25.0
    assert body["overall_score_right"] == 100.0


def test_not_applicable_is_accepted_where_allowed(client, assignment, evaluator, auth_headers):
    scores = rubric_scores(factual_accuracy_left=None, factual_accuracy_right=None)
    response = client.post(
        f"{API}/evaluations",
        json=submission(assignment["id"], scores=scores),
        headers=auth_headers(evaluator),
    )
    assert response.status_code == 201
    na = [s for s in response.json()["scores"] if s["criterion_key"] == "factual_accuracy"]
    assert all(s["not_applicable"] and s["score"] is None for s in na)


def _drop(scores, key, side):
    return [s for s in scores if not (s["criterion_key"] == key and s["side"] == side)]


@pytest.mark.parametrize(
    ("scores", "message"),
    [
        (_drop(rubric_scores(), "clarity", "right"), "missing score for 'clarity' (right)"),
        (rubric_scores(safety_left=None), "cannot be marked N/A"),
        (
            [*rubric_scores(), {"criterion_key": "vibes", "side": "left", "score": 3}],
            "unknown criterion",
        ),
        ([*rubric_scores(), rubric_scores()[0]], "scored twice"),
    ],
)
def test_rubric_validation(client, assignment, evaluator, auth_headers, scores, message):
    response = client.post(
        f"{API}/evaluations",
        json=submission(assignment["id"], scores=scores),
        headers=auth_headers(evaluator),
    )
    assert response.status_code == 422
    assert any(message in d["msg"] for d in response.json()["error"]["details"])


@pytest.mark.parametrize(
    "overrides",
    [
        {"explanation": "A is better."},
        {"explanation": " " * 60},
        {"preference": "a_better"},
        {"confidence": "certain"},
        {
            "scores": [
                {"criterion_key": "clarity", "side": "left", "score": 3, "not_applicable": True}
            ]
        },
        {"scores": [{"criterion_key": "clarity", "side": "left", "score": 6}]},
        {"scores": [{"criterion_key": "clarity", "side": "middle", "score": 3}]},
    ],
)
def test_submission_schema_validation(client, assignment, evaluator, auth_headers, overrides):
    response = client.post(
        f"{API}/evaluations",
        json=submission(assignment["id"], **overrides),
        headers=auth_headers(evaluator),
    )
    assert response.status_code == 422


def test_cannot_submit_twice(client, assignment, evaluator, auth_headers):
    headers = auth_headers(evaluator)
    assert (
        client.post(
            f"{API}/evaluations", json=submission(assignment["id"]), headers=headers
        ).status_code
        == 201
    )
    again = client.post(f"{API}/evaluations", json=submission(assignment["id"]), headers=headers)
    assert again.status_code == 409


def test_cannot_submit_for_someone_elses_assignment(client, assignment, make_user, auth_headers):
    response = client.post(
        f"{API}/evaluations", json=submission(assignment["id"]), headers=auth_headers(make_user())
    )
    assert response.status_code == 404


def test_submit_without_opening_workspace_records_no_duration(
    client, assignment, evaluator, auth_headers
):
    body = client.post(
        f"{API}/evaluations", json=submission(assignment["id"]), headers=auth_headers(evaluator)
    ).json()
    assert body["duration_seconds"] is None


def test_task_completes_when_enough_evaluations_arrive(
    client, staff, project, admin, make_user, auth_headers
):
    configure(client, admin, auth_headers, project, annotations_per_task=2)
    task = make_task(client, staff, project["id"])
    alice, bob = make_user(), make_user()
    a1, a2 = assign(client, staff, task["id"], alice, bob)

    client.post(f"{API}/evaluations", json=submission(a1["id"]), headers=auth_headers(alice))
    assert client.get(f"{API}/tasks/{task['id']}", headers=staff).json()["status"] == "assigned"
    client.post(f"{API}/evaluations", json=submission(a2["id"]), headers=auth_headers(bob))
    assert client.get(f"{API}/tasks/{task['id']}", headers=staff).json()["status"] == "completed"

    # Evaluated tasks are frozen.
    edit = client.patch(f"{API}/tasks/{task['id']}", json={"prompt": "changed"}, headers=staff)
    assert edit.status_code == 409


# ------------------------------------------------------------------ history


@pytest.fixture
def history(client, staff, project, make_user, auth_headers):
    """Two evaluators; alice evaluates 3 tasks, bob 1."""
    alice, bob = make_user(), make_user()
    choices = ["left_better", "right_better", "both_poor"]
    for i, choice in enumerate(choices):
        task = make_task(
            client,
            staff,
            project["id"],
            external_id=f"h-{i}",
            category="mathematics" if i == 2 else "python_coding",
        )
        a = assign(client, staff, task["id"], alice)[0]
        client.post(
            f"{API}/evaluations",
            json=submission(a["id"], preference=choice, confidence=["low", "high", "high"][i]),
            headers=auth_headers(alice),
        )
    task = make_task(client, staff, project["id"], external_id="h-bob")
    a = assign(client, staff, task["id"], bob)[0]
    client.post(f"{API}/evaluations", json=submission(a["id"]), headers=auth_headers(bob))
    return {"alice": alice, "bob": bob}


def _ids(client, headers, **params):
    body = client.get(f"{API}/evaluations", params=params, headers=headers).json()
    return sorted(e["task_external_id"] for e in body["items"]), body


def test_evaluators_see_only_their_own_history(client, history, auth_headers):
    ids, body = _ids(client, auth_headers(history["alice"]))
    assert ids == ["h-0", "h-1", "h-2"]
    # evaluator_id filter cannot widen an evaluator's view
    ids, _ = _ids(client, auth_headers(history["alice"]), evaluator_id=str(history["bob"].id))
    assert ids == ["h-0", "h-1", "h-2"]


def test_reviewers_see_everything_and_can_filter_by_evaluator(client, history, staff):
    assert _ids(client, staff)[1]["total"] == 4
    assert _ids(client, staff, evaluator_id=str(history["bob"].id))[0] == ["h-bob"]


def test_history_filters(client, history, auth_headers):
    headers = auth_headers(history["alice"])
    assert _ids(client, headers, display_preference="right_better")[0] == ["h-1"]
    assert _ids(client, headers, display_preference="both_poor")[0] == ["h-2"]
    assert _ids(client, headers, confidence="high")[0] == ["h-1", "h-2"]
    assert _ids(client, headers, category="mathematics")[0] == ["h-2"]
    assert _ids(client, headers, q="H-1")[0] == ["h-1"]
    assert _ids(client, headers, submitted_from="2000-01-01T00:00:00")[1]["total"] == 3
    assert _ids(client, headers, submitted_to="2000-01-01T00:00:00+00:00")[1]["total"] == 0


def test_history_sorting_and_pagination(client, history, auth_headers):
    headers = auth_headers(history["alice"])
    body = client.get(
        f"{API}/evaluations", params={"sort": "confidence", "page_size": 2}, headers=headers
    ).json()
    assert body["total"] == 3 and body["pages"] == 2
    assert body["items"][0]["confidence"] == "low"


def test_evaluators_cannot_filter_by_canonical_preference(client, history, auth_headers):
    response = client.get(
        f"{API}/evaluations",
        params={"preference": "a_better"},
        headers=auth_headers(history["alice"]),
    )
    assert response.status_code == 403


def test_history_rejects_unknown_sort(client, history, staff):
    assert (
        client.get(f"{API}/evaluations", params={"sort": "explanation"}, headers=staff).status_code
        == 422
    )


def test_evaluation_detail_access(client, history, staff, auth_headers):
    bob_eval = client.get(
        f"{API}/evaluations", params={"evaluator_id": str(history["bob"].id)}, headers=staff
    ).json()["items"][0]
    url = f"{API}/evaluations/{bob_eval['id']}"
    assert client.get(url, headers=auth_headers(history["bob"])).status_code == 200
    assert client.get(url, headers=auth_headers(history["alice"])).status_code == 404
    assert client.get(url, headers=staff).status_code == 200
    assert client.get(f"{API}/evaluations/{uuid.uuid4()}", headers=staff).status_code == 404
