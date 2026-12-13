"""Quality-control flags, flag review, disagreements, adjudication and agreement."""

import pytest

from tests.conftest import rubric_scores, submission, task_payload

API = "/api/v1"


@pytest.fixture
def staff(reviewer, auth_headers):
    return auth_headers(reviewer)


@pytest.fixture
def unblinded(client, admin, auth_headers, project):
    """Without blinding the order is always A-left, so canonical outcomes are deterministic."""
    response = client.patch(
        f"{API}/projects/{project['id']}",
        json={"blind_mode": False, "annotations_per_task": 2},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200
    return project


@pytest.fixture
def raters(make_user, auth_headers):
    users = [make_user(full_name=f"Rater {i}") for i in (1, 2)]
    return [(u, auth_headers(u)) for u in users]


def rate_task(client, staff, project_id, raters, bodies, external_id="t1") -> str:
    """Create one task, assign it to every rater, and submit one body per rater."""
    task = client.post(
        f"{API}/tasks", json=task_payload(project_id, external_id=external_id), headers=staff
    )
    assert task.status_code == 201, task.text
    task_id = task.json()["id"]
    created = client.post(
        f"{API}/tasks/{task_id}/assignments",
        json={"evaluator_ids": [str(u.id) for u, _ in raters]},
        headers=staff,
    ).json()["created"]
    by_user = {a["evaluator_id"]: a["id"] for a in created}
    for (user, headers), body in zip(raters, bodies, strict=True):
        response = client.post(
            f"{API}/evaluations", json=submission(by_user[str(user.id)], **body), headers=headers
        )
        assert response.status_code == 201, response.text
    return task_id


def explanation(i: int) -> dict:
    return {"explanation": f"Task {i}: Response 1 handles the edge case that Response 2 misses."}


# ------------------------------------------------------------------------------- QC flags


def test_inconsistent_submission_is_flagged_not_rejected(client, staff, unblinded, raters):
    user, headers = raters[0]
    task = client.post(
        f"{API}/tasks", json=task_payload(unblinded["id"], external_id="q1"), headers=staff
    ).json()
    [assignment] = client.post(
        f"{API}/tasks/{task['id']}/assignments",
        json={"evaluator_ids": [str(user.id)]},
        headers=staff,
    ).json()["created"]
    # Prefers the left response while scoring it far below the right one.
    body = submission(assignment["id"], scores=rubric_scores(left=2, right=5))
    for item in body["scores"]:
        if item["side"] == "left":
            item["justification"] = "Misses the requirement."
    response = client.post(f"{API}/evaluations", json=body, headers=headers)
    assert response.status_code == 201
    evaluation = response.json()
    assert evaluation["status"] == "flagged"
    [flag] = evaluation["qc_flags"]
    assert flag["rule"] == "inconsistent"
    assert flag["message"].startswith("Response 1 was preferred, but its rubric score is")


def test_project_config_can_switch_rules_off(client, admin, staff, auth_headers, unblinded, raters):
    response = client.patch(
        f"{API}/projects/{unblinded['id']}",
        json={"qc_config": {"inconsistent": False}},
        headers=auth_headers(admin),
    )
    assert response.status_code == 200
    assert response.json()["qc_config"]["inconsistent"] is False
    assert response.json()["qc_config"]["too_fast_seconds"] == 20  # defaults filled in
    rate_task(
        client, staff, unblinded["id"], raters[:1], [{"scores": rubric_scores(left=3, right=5)}]
    )
    [evaluation] = client.get(f"{API}/evaluations", headers=staff).json()["items"]
    assert evaluation["status"] == "submitted" and evaluation["qc_flags"] == []


def test_invalid_qc_config_is_rejected(client, admin, auth_headers, project):
    response = client.patch(
        f"{API}/projects/{project['id']}",
        json={"qc_config": {"too_fast_seconds": -1}},
        headers=auth_headers(admin),
    )
    assert response.status_code == 422
    response = client.patch(
        f"{API}/projects/{project['id']}",
        json={"qc_config": {"unknown_rule": True}},
        headers=auth_headers(admin),
    )
    assert response.status_code == 422


def test_repeated_explanations_are_flagged(client, staff, unblinded, raters):
    for i in range(4):
        rate_task(client, staff, unblinded["id"], raters[:1], [{}], external_id=f"r{i}")
    items = client.get(f"{API}/evaluations", params={"sort": "submitted_at"}, headers=staff).json()
    statuses = [e["status"] for e in sorted(items["items"], key=lambda e: e["submitted_at"])]
    assert statuses == ["submitted", "submitted", "submitted", "flagged"]


def test_reviewer_marks_a_flagged_evaluation_reviewed(client, staff, unblinded, raters, reviewer):
    rate_task(
        client, staff, unblinded["id"], raters[:1], [{"scores": rubric_scores(left=3, right=5)}]
    )
    [evaluation] = client.get(f"{API}/evaluations", headers=staff).json()["items"]
    assert evaluation["status"] == "flagged"

    # Evaluators cannot review, not even their own work.
    _, evaluator_headers = raters[0]
    url = f"{API}/evaluations/{evaluation['id']}/review"
    assert client.post(url, json={}, headers=evaluator_headers).status_code == 403

    response = client.post(url, json={"note": "  Scores were swapped by mistake.  "}, headers=staff)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "reviewed"
    assert body["qc_flags"] == evaluation["qc_flags"]  # kept for the audit trail
    assert body["reviewed_by_name"] == reviewer.full_name
    assert body["review_note"] == "Scores were swapped by mistake."

    report = client.get(f"{API}/analytics", headers=staff).json()["quality"]
    assert (report["flagged"], report["awaiting_review"], report["reviewed"]) == (1, 0, 1)
    assert report["by_rule"] == [{"rule": "inconsistent", "count": 1}]


def test_reviewers_cannot_review_their_own_evaluation(client, staff, unblinded, reviewer):
    rate_task(client, staff, unblinded["id"], [(reviewer, staff)], [{}])
    [evaluation] = client.get(f"{API}/evaluations", headers=staff).json()["items"]
    response = client.post(f"{API}/evaluations/{evaluation['id']}/review", json={}, headers=staff)
    assert response.status_code == 403


# -------------------------------------------------------------------------- disagreements


def test_disagreements_are_detected_and_ranked(client, staff, unblinded, raters):
    pid = unblinded["id"]
    rate_task(client, staff, pid, raters, [explanation(1), explanation(2)], "agree")
    rate_task(
        client,
        staff,
        pid,
        raters,
        [
            explanation(3),
            {
                **explanation(4),
                "preference": "right_better",
                "scores": rubric_scores(left=3, right=5),
            },
        ],
        "conflict",
    )
    rate_task(
        client,
        staff,
        pid,
        raters,
        [
            explanation(5),
            {**explanation(6), "preference": "both_good", "scores": rubric_scores(left=5, right=4)},
        ],
        "split",
    )
    rate_task(
        client,
        staff,
        pid,
        raters,
        [
            explanation(7),
            {**explanation(8), "scores": rubric_scores(safety_right=5)},
        ],
        "spread",  # safety on the right: 3 vs 5 is a 2-point spread, below the threshold
    )
    rate_task(
        client,
        staff,
        pid,
        raters,
        [{**explanation(9), "scores": rubric_scores(clarity_left=1)}, explanation(10)],
        "wide",
    )

    page = client.get(f"{API}/disagreements", params={"project_id": pid}, headers=staff).json()
    order = [(i["task_external_id"], i["reasons"]) for i in page["items"]]
    assert order == [
        ("conflict", ["conflict"]),
        ("split", ["split"]),
        ("wide", ["score_spread"]),
    ]
    assert page["counts"] == {"open": 3, "resolved": 0, "tasks_with_multiple_evaluations": 5}
    conflict = page["items"][0]
    assert conflict["preferences"] == {"a_better": 1, "b_better": 1}
    wide = page["items"][2]["widest_spread"]
    assert (wide["criterion_key"], wide["slot"], wide["low"], wide["high"]) == (
        "clarity",
        "A",
        1,
        5,
    )


def test_evaluators_cannot_see_disagreements(client, auth_headers, evaluator):
    response = client.get(f"{API}/disagreements", headers=auth_headers(evaluator))
    assert response.status_code == 403


def test_adjudication_resolves_a_disagreement(client, staff, unblinded, raters, reviewer):
    pid = unblinded["id"]
    task_id = rate_task(
        client,
        staff,
        pid,
        raters,
        [
            explanation(1),
            {
                **explanation(2),
                "preference": "right_better",
                "scores": rubric_scores(left=3, right=5),
            },
        ],
    )

    detail = client.get(f"{API}/disagreements/{task_id}", headers=staff).json()
    assert len(detail["evaluations"]) == 2 and detail["adjudication"] is None
    assert {e["evaluator_name"] for e in detail["evaluations"]} == {"Rater 1", "Rater 2"}
    assert [r["slot"] for r in detail["responses"]] == ["A", "B"]

    url = f"{API}/tasks/{task_id}/adjudication"
    too_short = client.put(
        url, json={"final_preference": "a_better", "rationale": "A."}, headers=staff
    )
    assert too_short.status_code == 422
    _, evaluator_headers = raters[0]
    body = {
        "final_preference": "a_better",
        "rationale": "Response A is correct on the edge case; B's output is wrong.",
    }
    assert client.put(url, json=body, headers=evaluator_headers).status_code == 403

    response = client.put(url, json=body, headers=staff)
    assert response.status_code == 200, response.text
    assert response.json()["adjudicator_name"] == reviewer.full_name

    assert client.get(f"{API}/tasks/{task_id}", headers=staff).json()["status"] == "reviewed"
    page = client.get(f"{API}/disagreements", headers=staff).json()
    assert page["items"] == [] and page["counts"]["resolved"] == 1
    resolved = client.get(f"{API}/disagreements", params={"status": "resolved"}, headers=staff)
    assert resolved.json()["items"][0]["adjudication"]["final_preference"] == "a_better"

    # A later decision replaces the earlier one.
    revised = client.put(url, json={**body, "final_preference": "both_good"}, headers=staff)
    assert revised.json()["final_preference"] == "both_good"

    agreement = client.get(f"{API}/analytics/agreement", headers=staff).json()
    rates = {a["name"]: a["match_rate"] for a in agreement["adjudication"]}
    assert rates == {"Rater 1": 0.0, "Rater 2": 0.0}


def test_reviewer_who_evaluated_cannot_adjudicate(client, staff, unblinded, raters, reviewer):
    bodies = [explanation(1), {**explanation(2), "preference": "both_poor"}]
    task_id = rate_task(client, staff, unblinded["id"], [raters[0], (reviewer, staff)], bodies)
    body = {"final_preference": "a_better", "rationale": "A handles every edge case correctly."}
    response = client.put(f"{API}/tasks/{task_id}/adjudication", json=body, headers=staff)
    assert response.status_code == 403


def test_unevaluated_task_cannot_be_adjudicated(client, staff, project):
    task = client.post(f"{API}/tasks", json=task_payload(project["id"]), headers=staff).json()
    body = {"final_preference": "a_better", "rationale": "Nothing to compare against yet."}
    response = client.put(f"{API}/tasks/{task['id']}/adjudication", json=body, headers=staff)
    assert response.status_code == 422
    assert client.get(f"{API}/disagreements/{task['id']}x", headers=staff).status_code == 422


# ------------------------------------------------------------------------------ agreement


def test_agreement_report(client, staff, unblinded, raters):
    pid = unblinded["id"]
    prefs = [
        ("left_better", "left_better"),
        ("left_better", "right_better"),
        ("both_good", "both_good"),
        ("right_better", "right_better"),
        ("left_better", "left_better"),
        ("both_poor", "both_poor"),
    ]
    for i, (p1, p2) in enumerate(prefs):
        bodies = [
            {**explanation(2 * i), "preference": p1},
            {**explanation(2 * i + 1), "preference": p2},
        ]
        rate_task(client, staff, pid, raters, bodies, external_id=f"k{i}")

    report = client.get(f"{API}/analytics/agreement", params={"project_id": pid}, headers=staff)
    assert report.status_code == 200, report.text
    body = report.json()
    assert body["tasks_with_multiple_ratings"] == 6
    assert body["raw_agreement"] == {"value": pytest.approx(5 / 6, abs=1e-4), "tasks": 6}
    assert body["fleiss"]["raters_per_task"] == 2 and body["fleiss"]["tasks_included"] == 6
    [pair] = body["pairs"]
    assert pair["status"] == "ok" and pair["shared_tasks"] == 6
    # a_better x3 vs x2, b_better x1 vs x2, both_good 1/1, both_poor 1/1 -> po 5/6, pe 10/36
    assert pair["kappa"] == pytest.approx((5 / 6 - 10 / 36) / (1 - 10 / 36), abs=1e-4)
    assert pair["interpretation"] == "substantial"
    criteria = {c["key"]: c for c in body["criteria"]}
    assert criteria["clarity"]["mean_abs_difference"] == 0.0

    filtered = client.get(f"{API}/analytics/agreement", params={"language": "fr"}, headers=staff)
    assert filtered.json()["tasks_with_multiple_ratings"] == 0
    assert filtered.json()["fleiss"]["value"] is None
