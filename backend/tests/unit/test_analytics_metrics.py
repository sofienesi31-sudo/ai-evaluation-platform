from datetime import date

import pytest

from app.analytics.metrics import (
    EvalRow,
    ScoreRow,
    build_report,
    criterion_breakdown,
    model_comparison,
    preference_distribution,
    score_histogram,
    segment_breakdown,
    wilson_interval,
)


def row(pref, a=60.0, b=40.0, *, ma="alpha", mb="beta", cat="coding", lang="en", ev="e1",
        task="t1", conf=4, dur=100.0, day=date(2026, 1, 1)) -> EvalRow:  # fmt: skip
    return EvalRow(
        evaluation_id=f"{task}-{ev}-{pref}",
        task_id=task,
        evaluator_id=ev,
        evaluator_name=ev.upper(),
        preference=pref,
        confidence=conf,
        duration_seconds=dur,
        overall_a=a,
        overall_b=b,
        model_a=ma,
        model_b=mb,
        category=cat,
        language=lang,
        submitted_on=day,
    )


def by_model(rows):
    return {m["model"]: m for m in model_comparison(rows)}


def test_model_comparison_counts_wins_losses_and_ties_separately():
    rows = [
        row("a_better"),  # alpha wins
        row("a_better"),  # alpha wins
        row("b_better"),  # beta wins
        row("both_good"),
        row("cannot_determine"),
        row("b_better", ma="beta", mb="alpha"),  # alpha (as B) wins
    ]
    alpha, beta = by_model(rows)["alpha"], by_model(rows)["beta"]
    assert (alpha["comparisons"], alpha["wins"], alpha["losses"]) == (6, 3, 1)
    assert (beta["wins"], beta["losses"]) == (1, 3)
    assert alpha["both_good"] == beta["both_good"] == 1
    assert alpha["cannot_determine"] == 1
    assert alpha["win_rate"] == 0.75  # 3 / (3 + 1): ties are not half wins
    assert beta["win_rate"] == 0.25
    assert model_comparison(rows)[0]["model"] == "alpha"  # sorted by win rate


def test_model_comparison_with_no_decisive_outcomes_has_no_win_rate():
    alpha = by_model([row("both_poor")])["alpha"]
    assert alpha["win_rate"] is None and alpha["win_rate_ci95"] is None


def test_self_comparisons_are_ignored():
    assert model_comparison([row("a_better", ma="alpha", mb="alpha")]) == []


def test_wilson_interval_matches_reference_values():
    # Reference values from the closed-form Wilson formula, z = 1.96.
    assert wilson_interval(5, 10) == pytest.approx((0.2366, 0.7634), abs=1e-4)
    assert wilson_interval(0, 4) == pytest.approx((0.0, 0.4899), abs=1e-4)
    assert wilson_interval(0, 0) is None


def test_preference_distribution_lists_every_option():
    rows = [row("a_better"), row("a_better"), row("both_poor"), row("b_better")]
    dist = {p["preference"]: p for p in preference_distribution(rows)}
    assert dist["a_better"]["count"] == 2 and dist["a_better"]["share"] == 0.5
    assert dist["cannot_determine"] == {"preference": "cannot_determine", "count": 0, "share": 0.0}
    assert preference_distribution([])[0]["share"] is None


def test_score_histogram_bins_include_100_in_the_last_bin_and_skip_missing():
    bins = score_histogram([row("a_better", a=100.0, b=0.0), row("a_better", a=9.99, b=None)])
    counts = [b["count"] for b in bins]
    assert counts[0] == 2 and counts[-1] == 1 and sum(counts) == 3
    assert (bins[-1]["start"], bins[-1]["end"]) == (90, 100)


def test_criterion_breakdown_counts_na_without_scoring_it():
    scores = [
        ScoreRow("factual_accuracy", "Factual Accuracy", 0, "alpha", 5),
        ScoreRow("factual_accuracy", "Factual Accuracy", 0, "beta", 2),
        ScoreRow("factual_accuracy", "Factual Accuracy", 0, "beta", None),
        ScoreRow("clarity", "Clarity", 5, "alpha", 4),
    ]
    result = criterion_breakdown(scores)
    assert [c["key"] for c in result] == ["factual_accuracy", "clarity"]
    fa = result[0]
    assert (fa["mean"], fa["rated"], fa["not_applicable"]) == (3.5, 2, 1)
    assert {m["model"]: m["mean"] for m in fa["by_model"]} == {"alpha": 5.0, "beta": 2.0}


def test_segment_breakdown_per_category():
    rows = [
        row("a_better", a=80, b=20, cat="math", task="t1"),
        row("cannot_determine", a=50, b=None, cat="math", task="t2"),
        row("b_better", cat="coding"),
    ]
    math = next(s for s in segment_breakdown(rows, lambda r: r.category) if s["segment"] == "math")
    assert math["evaluations"] == 2 and math["tasks"] == 2
    assert math["mean_overall_score"] == 50.0  # mean of 80, 20, 50 (None skipped)
    assert math["cannot_determine_share"] == 0.5
    assert {m["model"]: m["mean_overall_score"] for m in math["by_model"]} == {
        "alpha": 65.0,
        "beta": 20.0,
    }


def test_empty_report_has_no_invented_numbers():
    report = build_report([], [])
    assert report["overview"] == {
        "evaluations": 0,
        "tasks": 0,
        "evaluators": 0,
        "median_duration_seconds": None,
        "mean_confidence": None,
        "mean_overall_score": None,
    }
    assert report["models"] == [] and report["criteria"] == [] and report["daily_volume"] == []


def test_report_overview_and_evaluator_activity():
    rows = [
        row("a_better", ev="e1", dur=60, conf=5, day=date(2026, 1, 2)),
        row("b_better", ev="e1", dur=120, conf=3, task="t2", day=date(2026, 1, 1)),
        row("a_better", ev="e2", dur=30, conf=4, day=date(2026, 1, 2)),
    ]
    report = build_report(rows, [])
    assert report["overview"]["evaluations"] == 3
    assert report["overview"]["tasks"] == 2 and report["overview"]["evaluators"] == 2
    assert report["overview"]["median_duration_seconds"] == 60.0
    assert report["overview"]["mean_confidence"] == 4.0
    e1 = report["evaluators"][0]
    assert (e1["evaluator_id"], e1["evaluations"], e1["median_duration_seconds"]) == ("e1", 2, 90.0)
    assert report["daily_volume"] == [
        {"date": "2026-01-01", "evaluations": 1},
        {"date": "2026-01-02", "evaluations": 2},
    ]
