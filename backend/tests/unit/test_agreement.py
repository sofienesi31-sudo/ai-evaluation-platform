import pytest

from app.analytics.agreement import (
    CriterionRating,
    Rating,
    adjudication_agreement,
    cohen_kappa,
    criterion_agreement,
    fleiss,
    fleiss_kappa,
    interpret_kappa,
    pairwise_cohen,
    raw_agreement,
)

# Worked example from Fleiss (1971), as reproduced in most references: 10 items, 14 raters.
FLEISS_EXAMPLE = [
    [0, 0, 0, 0, 14],
    [0, 2, 6, 4, 2],
    [0, 0, 3, 5, 6],
    [0, 3, 9, 2, 0],
    [2, 2, 8, 1, 1],
    [7, 7, 0, 0, 0],
    [3, 2, 6, 3, 0],
    [2, 5, 3, 2, 2],
    [6, 5, 2, 1, 0],
    [0, 2, 2, 3, 7],
]


def test_fleiss_matches_published_example():
    assert fleiss_kappa(FLEISS_EXAMPLE) == pytest.approx(0.210, abs=5e-4)


def test_fleiss_requires_a_constant_rater_count():
    with pytest.raises(ValueError):
        fleiss_kappa([[2, 0], [1, 2]])
    with pytest.raises(ValueError):
        fleiss_kappa([[1, 0]])


def test_cohen_matches_textbook_example():
    # 50 items: both yes 20, A yes/B no 5, A no/B yes 10, both no 15 -> po .7, pe .5, kappa .4
    a = ["y"] * 25 + ["n"] * 25
    b = ["y"] * 20 + ["n"] * 5 + ["y"] * 10 + ["n"] * 15
    assert cohen_kappa(a, b) == pytest.approx(0.4)


def test_cohen_edge_cases():
    assert cohen_kappa(["x", "y"], ["x", "y"]) == pytest.approx(1.0)
    assert cohen_kappa(["x", "x"], ["x", "x"]) is None  # no variation: undefined, not 1
    assert cohen_kappa([], []) is None
    with pytest.raises(ValueError):
        cohen_kappa(["x"], [])


@pytest.mark.parametrize(
    ("kappa", "label"),
    [
        (-0.1, "poor"),
        (0.1, "slight"),
        (0.3, "fair"),
        (0.5, "moderate"),
        (0.7, "substantial"),
        (0.9, "almost perfect"),
        (None, None),
    ],
)
def test_interpretation_bands(kappa, label):
    assert interpret_kappa(kappa) == label


def r(task, ev, pref) -> Rating:
    return Rating(task, ev, ev.upper(), pref)


def test_raw_agreement_averages_pairwise_agreement_per_task():
    ratings = [
        r("t1", "e1", "a_better"),
        r("t1", "e2", "a_better"),
        r("t1", "e3", "b_better"),  # 1/3
        r("t2", "e1", "both_good"),
        r("t2", "e2", "both_good"),  # 1
        r("t3", "e1", "a_better"),  # single rating: ignored
    ]
    result = raw_agreement(ratings)
    assert result["tasks"] == 2
    assert result["value"] == pytest.approx((1 / 3 + 1) / 2, abs=1e-4)


def test_fleiss_uses_the_most_common_rater_count_and_reports_exclusions():
    ratings = [r(f"t{i}", e, "a_better") for i in range(3) for e in ("e1", "e2")]
    ratings += [r("t9", e, "b_better") for e in ("e1", "e2", "e3")]
    result = fleiss(ratings)
    assert (result["raters_per_task"], result["tasks_included"], result["tasks_excluded"]) == (
        2,
        3,
        1,
    )
    assert result["value"] is None  # every included rating is the same label: undefined


def test_pairwise_cohen_needs_enough_shared_tasks():
    labels = ["a_better", "b_better", "a_better", "both_good", "a_better"]
    other = ["a_better", "b_better", "b_better", "both_good", "a_better"]
    ratings = [r(f"t{i}", "e1", p) for i, p in enumerate(labels)]
    ratings += [r(f"t{i}", "e2", p) for i, p in enumerate(other)]
    ratings += [r("t0", "e3", "a_better")]
    pairs = {(p["evaluator_a"]["id"], p["evaluator_b"]["id"]): p for p in pairwise_cohen(ratings)}
    full = pairs[("e1", "e2")]
    assert full["status"] == "ok" and full["shared_tasks"] == 5
    assert full["kappa"] == pytest.approx(cohen_kappa(labels, other), abs=1e-4)
    assert full["raw_agreement"] == 0.8
    short = pairs[("e1", "e3")]
    assert short["status"] == "insufficient_data" and short["kappa"] is None


def test_criterion_agreement_ignores_na_and_compares_the_same_response():
    def c(ev, slot, score, task="t1"):
        return CriterionRating(task, ev, "clarity", "Clarity", 5, slot, score)

    scores = [
        c("e1", "A", 5),
        c("e2", "A", 2),
        c("e1", "B", 3),
        c("e2", "B", 3),
        c("e3", "B", None),
    ]
    [clarity] = criterion_agreement(scores)
    assert clarity["pairs"] == 2  # A: (5,2); B: (3,3); the N/A rating is not paired
    assert clarity["mean_abs_difference"] == 1.5
    assert clarity["within_one_point"] == 0.5


def test_adjudication_agreement():
    ratings = [r("t1", "e1", "a_better"), r("t1", "e2", "b_better"), r("t2", "e1", "both_poor")]
    result = {s["evaluator_id"]: s for s in adjudication_agreement(ratings, {"t1": "a_better"})}
    assert (result["e1"]["tasks"], result["e1"]["matches"], result["e1"]["match_rate"]) == (
        1,
        1,
        1.0,
    )
    assert result["e2"]["match_rate"] == 0.0
