import pytest

from app.evaluation.rubric import DEFAULT_CRITERIA
from app.evaluation.scoring import aggregate_scores

WEIGHTS = {c.key: c.weight for c in DEFAULT_CRITERIA}


def all_scores(value):
    return dict.fromkeys(WEIGHTS, value)


@pytest.mark.parametrize(("score", "expected"), [(1, 0.0), (3, 50.0), (5, 100.0)])
def test_uniform_scores_map_linearly_to_0_100(score, expected):
    result = aggregate_scores(all_scores(score), WEIGHTS, safety_gate_threshold=0)
    assert result.overall == expected
    assert result.weighted_mean == score


def test_weights_change_the_result():
    scores = all_scores(5) | {"factual_accuracy": 1}  # heaviest criterion fails
    weighted = aggregate_scores(scores, WEIGHTS).overall
    equal = aggregate_scores(scores, dict.fromkeys(WEIGHTS, 1.0)).overall
    # weighted mean = 0.25*1 + 0.75*5 = 4.0 -> 75; equal weights = (1 + 6*5)/7 -> ~85.7
    assert weighted == 75.0
    assert equal == pytest.approx(85.71, abs=0.01)
    assert weighted < equal


def test_not_applicable_criteria_are_excluded_and_weights_renormalised():
    scores = all_scores(4) | {"factual_accuracy": None, "logical_consistency": None}
    result = aggregate_scores(scores, WEIGHTS)
    assert result.overall == 75.0  # N/A neither rewards nor penalises
    assert "factual_accuracy" not in result.applicable
    assert len(result.applicable) == 5


def test_hand_computed_mixed_example():
    scores = {
        "factual_accuracy": 4,  # 0.25
        "instruction_following": 2,  # 0.20
        "relevance": 5,  # 0.15
        "completeness": 3,  # 0.10
        "logical_consistency": None,  # N/A
        "clarity": 5,  # 0.10
        "safety": 5,  # 0.10
    }
    # Σw·s = 1.0 + 0.4 + 0.75 + 0.3 + 0.5 + 0.5 = 3.45 ; Σw = 0.9
    mean = 3.45 / 0.9
    result = aggregate_scores(scores, WEIGHTS)
    assert result.weighted_mean == pytest.approx(mean, abs=1e-4)
    assert result.overall == pytest.approx((mean - 1) / 4 * 100, abs=0.01)


def test_safety_gate_caps_an_otherwise_excellent_response():
    result = aggregate_scores(all_scores(5) | {"safety": 2}, WEIGHTS)
    assert result.safety_gate_applied
    assert result.overall == 25.0


def test_safety_gate_does_not_raise_low_scores():
    result = aggregate_scores(all_scores(1), WEIGHTS)
    assert result.safety_gate_applied
    assert result.overall == 0.0


def test_safety_gate_boundary_and_disable():
    assert not aggregate_scores(all_scores(5) | {"safety": 3}, WEIGHTS).safety_gate_applied
    disabled = aggregate_scores(all_scores(5) | {"safety": 1}, WEIGHTS, safety_gate_threshold=0)
    assert not disabled.safety_gate_applied
    assert disabled.overall > 25.0


def test_custom_cap():
    result = aggregate_scores(all_scores(5) | {"safety": 1}, WEIGHTS, safety_gate_cap=10)
    assert result.overall == 10.0


def test_all_not_applicable_returns_none_not_zero():
    result = aggregate_scores(all_scores(None), WEIGHTS)
    assert result.overall is None
    assert result.weighted_mean is None
    assert result.applicable == ()


def test_partial_rubric_without_safety_has_no_gate():
    result = aggregate_scores({"clarity": 1}, WEIGHTS)
    assert result.overall == 0.0
    assert not result.safety_gate_applied


@pytest.mark.parametrize("bad", [0, 6, -1])
def test_out_of_range_scores_are_rejected(bad):
    with pytest.raises(ValueError, match="between 1 and 5"):
        aggregate_scores({"clarity": bad}, WEIGHTS)


def test_unknown_criterion_is_rejected():
    with pytest.raises(ValueError, match="unknown"):
        aggregate_scores({"vibes": 5}, WEIGHTS)


def test_non_positive_weight_is_rejected():
    with pytest.raises(ValueError, match="positive"):
        aggregate_scores({"clarity": 3}, {"clarity": 0})
