from app.models import UserRole

USERS = "/api/v1/users"


def test_admin_lists_users_with_pagination(client, admin, make_user, auth_headers):
    for _ in range(3):
        make_user()
    body = client.get(USERS, params={"page_size": 2}, headers=auth_headers(admin)).json()
    assert body["total"] == 4
    assert len(body["items"]) == 2
    assert body["pages"] == 2


def test_non_admin_cannot_list_users(client, reviewer, auth_headers):
    response = client.get(USERS, headers=auth_headers(reviewer))
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden"


def test_admin_promotes_user(client, admin, evaluator, auth_headers):
    response = client.patch(
        f"{USERS}/{evaluator.id}", json={"role": "reviewer"}, headers=auth_headers(admin)
    )
    assert response.status_code == 200
    assert response.json()["role"] == UserRole.REVIEWER


def test_admin_cannot_demote_or_deactivate_self(client, admin, auth_headers):
    for body in ({"role": "evaluator"}, {"is_active": False}):
        response = client.patch(f"{USERS}/{admin.id}", json=body, headers=auth_headers(admin))
        assert response.status_code == 403


def test_update_unknown_user_is_404(client, admin, auth_headers):
    response = client.patch(
        f"{USERS}/00000000-0000-0000-0000-000000000000",
        json={"full_name": "X"},
        headers=auth_headers(admin),
    )
    assert response.status_code == 404


def test_reviewers_can_read_the_active_user_directory(
    client, db, reviewer, make_user, auth_headers
):
    inactive = make_user()
    inactive.is_active = False
    db.commit()
    active = make_user()
    body = client.get(f"{USERS}/directory", headers=auth_headers(reviewer)).json()
    ids = {u["id"] for u in body}
    assert str(active.id) in ids and str(inactive.id) not in ids
    assert set(body[0]) == {"id", "full_name", "email", "role"}


def test_evaluators_cannot_read_the_directory(client, evaluator, auth_headers):
    assert client.get(f"{USERS}/directory", headers=auth_headers(evaluator)).status_code == 403
