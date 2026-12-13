import pytest
from pydantic import ValidationError

from app.quality.rules import (
    History,
    QCConfig,
    Submission,
    normalise_text,
    run_rules,
)

KEYS = ["accuracy", "clarity", "safety"]


def submission(**overrides) -> Submission:
    base = {
        "duration_seconds": 120.0,
        "explanation": "Response 1 handles the edge case; Response 2 misses the empty list.",
        "preference": "a_better",
        "left_is_a": True,
        "overall_a": 80.0,
        "overall_b": 40.0,
        "scores": tuple((k, side, 4, None) for k in KEYS for side in ("left", "right")),
    }
    base.update(overrides)
    return Submission(**base)


def rules(s: Submission, h: History | None = None, **cfg) -> list[str]:
    return [f["rule"] for f in run_rules(s, h or History(), QCConfig(**cfg))]


def test_a_careful_evaluation_has_no_flags():
    assert rules(submission()) == []


def test_unjustified_low_scores():
    two_low = (
        ("accuracy", "left", 1, None),
        ("clarity", "left", 2, "  "),
        ("safety", "left", 5, None),
    )
    flags = run_rules(submission(scores=two_low), History(), QCConfig())
    assert [f["rule"] for f in flags] == ["missing_justification"]
    assert flags[0]["message"].startswith("2 scores of 2 or lower have no note")
    justified = (("accuracy", "left", 1, "Wrong date"), ("clarity", "left", 2, None))
    assert rules(submission(scores=justified)) == []  # one unjustified is within the default
    assert rules(submission(scores=two_low), missing_justification=False) == []


def test_too_fast_without_history_uses_the_absolute_threshold():
    flags = run_rules(submission(duration_seconds=8), History(), QCConfig())
    assert flags == [{"rule": "too_fast", "message": "Completed in 8 s, under the 20 s guideline."}]


def test_too_fast_allows_normal_variation_for_a_careful_evaluator():
    careful = History(durations=[30, 32, 28, 35, 31])  # median 31 s
    assert rules(submission(duration_seconds=12), careful) == []  # 12 >= 25% of 31
    rushed = History(durations=[120, 90, 100, 150, 110])
    flags = run_rules(submission(duration_seconds=10), rushed, QCConfig())
    assert "median (110 s)" in flags[0]["message"]
    assert rules(submission(duration_seconds=None)) == []


def test_always_fast_evaluators_keep_being_flagged():
    always_fast = History(durations=[1.2, 0.9, 1.1, 1.0, 0.8])
    flags = run_rules(submission(duration_seconds=1), always_fast, QCConfig())
    assert [f["rule"] for f in flags] == ["too_fast"]
    assert flags[0]["message"].endswith("this evaluator's median is 1 s.")


def test_repeated_explanations_are_matched_after_normalisation():
    text = submission().explanation
    history = History(explanations=[text.upper(), text + "!!", "  " + text, "something else"])
    flags = run_rules(submission(), history, QCConfig())
    assert flags[0]["rule"] == "repetitive" and "matches 3 of" in flags[0]["message"]
    assert rules(submission(), history, repetitive_min_matches=4) == []
    assert normalise_text("Hello,   WORLD!") == "hello world"


def test_straight_lining_identical_score_vectors():
    vector = submission().vector()
    assert "repetitive" in rules(submission(), History(vectors=[vector] * 4))
    assert rules(submission(), History(vectors=[vector] * 3)) == []  # run of 4, needs 5


@pytest.mark.parametrize(
    ("preference", "a", "b", "left_is_a", "fragment"),
    [
        (
            "a_better",
            30.0,
            70.0,
            True,
            "Response 1 was preferred, but its rubric score is 40 points",
        ),
        ("a_better", 30.0, 70.0, False, "Response 2 was preferred"),  # A was shown on the right
        ("b_better", 90.0, 50.0, True, "Response 2 was preferred"),
        ("both_poor", 80.0, 90.0, True, "called poor"),
        ("both_good", 10.0, 20.0, True, "called good"),
    ],
)
def test_inconsistent_preference_and_scores(preference, a, b, left_is_a, fragment):
    s = submission(preference=preference, overall_a=a, overall_b=b, left_is_a=left_is_a)
    flags = run_rules(s, History(), QCConfig())
    assert [f["rule"] for f in flags] == ["inconsistent"]
    assert fragment in flags[0]["message"]


def test_small_gaps_are_not_inconsistent():
    assert rules(submission(preference="a_better", overall_a=50, overall_b=70)) == []
    assert rules(submission(overall_a=None)) == []


def test_config_rejects_unknown_keys_and_bad_values():
    with pytest.raises(ValidationError):
        QCConfig(too_fast_secs=5)
    with pytest.raises(ValidationError):
        QCConfig(too_fast_median_ratio=2)
    assert QCConfig.model_validate({}).too_fast_seconds == 20
