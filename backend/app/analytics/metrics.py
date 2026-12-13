"""Pure analytics computations over submitted evaluations.

Everything here works on plain rows loaded by `app.services.analytics`, so each metric can be
unit-tested against hand-computed values. Every aggregate reports the number of observations
it is based on, and nothing is extrapolated: a metric with no data is `None`, not 0.
"""

import math
import statistics
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date

from app.models.enums import Preference

PREFERENCE_ORDER = [p.value for p in Preference]


@dataclass(frozen=True)
class EvalRow:
    evaluation_id: str
    task_id: str
    evaluator_id: str
    evaluator_name: str
    preference: str  # canonical (a_better / b_better / ...)
    confidence: int  # 1..5
    duration_seconds: float | None
    overall_a: float | None
    overall_b: float | None
    model_a: str
    model_b: str
    category: str
    language: str
    submitted_on: date
    status: str = "submitted"
    qc_rules: tuple[str, ...] = ()


@dataclass(frozen=True)
class ScoreRow:
    criterion_key: str
    criterion_name: str
    position: int
    model: str
    score: int | None  # None when not applicable


def _mean(values: Iterable[float | None]) -> float | None:
    present = [v for v in values if v is not None]
    return round(statistics.fmean(present), 2) if present else None


def _median(values: Iterable[float | None]) -> float | None:
    present = [v for v in values if v is not None]
    return round(statistics.median(present), 1) if present else None


def wilson_interval(successes: int, n: int, z: float = 1.96) -> tuple[float, float] | None:
    """95% Wilson score interval for a proportion; better behaved than ±1.96·SE for small n."""
    if n == 0:
        return None
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (round(max(0.0, centre - half), 4), round(min(1.0, centre + half), 4))


def overview(rows: list[EvalRow]) -> dict:
    return {
        "evaluations": len(rows),
        "tasks": len({r.task_id for r in rows}),
        "evaluators": len({r.evaluator_id for r in rows}),
        "median_duration_seconds": _median(r.duration_seconds for r in rows),
        "mean_confidence": _mean(r.confidence for r in rows),
        "mean_overall_score": _mean([s for r in rows for s in (r.overall_a, r.overall_b)]),
    }


def preference_distribution(rows: list[EvalRow]) -> list[dict]:
    counts = Counter(r.preference for r in rows)
    total = len(rows)
    return [
        {
            "preference": p,
            "count": counts.get(p, 0),
            "share": round(counts.get(p, 0) / total, 4) if total else None,
        }
        for p in PREFERENCE_ORDER
    ]


def confidence_distribution(rows: list[EvalRow]) -> list[dict]:
    counts = Counter(r.confidence for r in rows)
    return [{"confidence": level, "count": counts.get(level, 0)} for level in range(1, 6)]


def score_histogram(rows: list[EvalRow], width: int = 10) -> list[dict]:
    """Overall 0–100 scores of every rated response, in bins [0,10), …, [90,100]."""
    bins = [0] * (100 // width)
    for r in rows:
        for score in (r.overall_a, r.overall_b):
            if score is not None:
                bins[min(int(score // width), len(bins) - 1)] += 1
    return [
        {"start": i * width, "end": (i + 1) * width, "count": count} for i, count in enumerate(bins)
    ]


def model_comparison(rows: list[EvalRow]) -> list[dict]:
    """Per-model pairwise outcomes.

    A model *wins* when the evaluator preferred its response. `win_rate` is wins over decisive
    comparisons (wins + losses); ties ("both good" / "both poor") and "cannot determine" are
    reported separately rather than counted as half wins.
    """
    stats: dict[str, dict] = defaultdict(
        lambda: {
            "comparisons": 0,
            "wins": 0,
            "losses": 0,
            "both_good": 0,
            "both_poor": 0,
            "cannot_determine": 0,
            "scores": [],
        }
    )
    for r in rows:
        if r.model_a == r.model_b:
            continue  # a model compared with itself says nothing about relative quality
        for model, score, wins_with in (
            (r.model_a, r.overall_a, Preference.A_BETTER),
            (r.model_b, r.overall_b, Preference.B_BETTER),
        ):
            s = stats[model]
            s["comparisons"] += 1
            s["scores"].append(score)
            if r.preference in (Preference.A_BETTER, Preference.B_BETTER):
                s["wins" if r.preference == wins_with else "losses"] += 1
            else:
                s[r.preference] += 1

    result = []
    for model, s in stats.items():
        decisive = s["wins"] + s["losses"]
        scores = s.pop("scores")
        result.append(
            {
                "model": model,
                **s,
                "win_rate": round(s["wins"] / decisive, 4) if decisive else None,
                "win_rate_ci95": wilson_interval(s["wins"], decisive),
                "mean_overall_score": _mean(scores),
            }
        )
    return sorted(result, key=lambda m: (-(m["win_rate"] or -1), m["model"]))


def criterion_breakdown(scores: list[ScoreRow]) -> list[dict]:
    """Mean 1–5 score per criterion, overall and per model; N/A ratings are counted, not scored."""
    by_criterion: dict[str, list[ScoreRow]] = defaultdict(list)
    for s in scores:
        by_criterion[s.criterion_key].append(s)

    result = []
    for key, items in by_criterion.items():
        per_model: dict[str, list[int]] = defaultdict(list)
        for s in items:
            if s.score is not None:
                per_model[s.model].append(s.score)
        rated = [s.score for s in items if s.score is not None]
        result.append(
            {
                "key": key,
                "name": items[0].criterion_name,
                "position": items[0].position,
                "mean": _mean(rated),
                "rated": len(rated),
                "not_applicable": len(items) - len(rated),
                "by_model": [
                    {"model": m, "mean": _mean(v), "rated": len(v)}
                    for m, v in sorted(per_model.items())
                ],
            }
        )
    return sorted(result, key=lambda c: (c["position"], c["key"]))


def segment_breakdown(rows: list[EvalRow], key: Callable[[EvalRow], str]) -> list[dict]:
    """Volume and quality per segment (category, language, …), plus mean score per model."""
    groups: dict[str, list[EvalRow]] = defaultdict(list)
    for r in rows:
        groups[key(r)].append(r)

    result = []
    for segment, items in groups.items():
        per_model: dict[str, list[float | None]] = defaultdict(list)
        for r in items:
            per_model[r.model_a].append(r.overall_a)
            per_model[r.model_b].append(r.overall_b)
        undetermined = sum(r.preference == Preference.CANNOT_DETERMINE for r in items)
        result.append(
            {
                "segment": segment,
                "evaluations": len(items),
                "tasks": len({r.task_id for r in items}),
                "mean_overall_score": _mean([s for r in items for s in (r.overall_a, r.overall_b)]),
                "mean_confidence": _mean(r.confidence for r in items),
                "cannot_determine_share": round(undetermined / len(items), 4),
                "by_model": [
                    {"model": m, "mean_overall_score": _mean(v), "responses": len(v)}
                    for m, v in sorted(per_model.items())
                ],
            }
        )
    return sorted(result, key=lambda s: (-s["evaluations"], s["segment"]))


def evaluator_activity(rows: list[EvalRow]) -> list[dict]:
    groups: dict[str, list[EvalRow]] = defaultdict(list)
    for r in rows:
        groups[r.evaluator_id].append(r)
    result = []
    for evaluator_id, items in groups.items():
        prefs = Counter(r.preference for r in items)
        result.append(
            {
                "evaluator_id": evaluator_id,
                "name": items[0].evaluator_name,
                "evaluations": len(items),
                "median_duration_seconds": _median(r.duration_seconds for r in items),
                "mean_confidence": _mean(r.confidence for r in items),
                "preferences": {p: prefs.get(p, 0) for p in PREFERENCE_ORDER},
            }
        )
    return sorted(result, key=lambda e: (-e["evaluations"], e["name"]))


def daily_volume(rows: list[EvalRow]) -> list[dict]:
    counts = Counter(r.submitted_on for r in rows)
    return [{"date": day.isoformat(), "evaluations": n} for day, n in sorted(counts.items())]


def quality_summary(rows: list[EvalRow]) -> dict:
    """Flag counts. A flag asks for a second look; it is not a verdict on the evaluation."""
    flagged = [r for r in rows if r.qc_rules]
    by_rule = Counter(rule for r in rows for rule in set(r.qc_rules))
    return {
        "flagged": len(flagged),
        "awaiting_review": sum(r.status == "flagged" for r in rows),
        "reviewed": sum(r.status == "reviewed" for r in rows),
        "flagged_share": round(len(flagged) / len(rows), 4) if rows else None,
        "by_rule": [{"rule": rule, "count": n} for rule, n in sorted(by_rule.items())],
    }


def build_report(rows: list[EvalRow], scores: list[ScoreRow]) -> dict:
    return {
        "overview": overview(rows),
        "preferences": preference_distribution(rows),
        "confidence": confidence_distribution(rows),
        "score_histogram": score_histogram(rows),
        "models": model_comparison(rows),
        "criteria": criterion_breakdown(scores),
        "by_category": segment_breakdown(rows, lambda r: r.category),
        "by_language": segment_breakdown(rows, lambda r: r.language),
        "evaluators": evaluator_activity(rows),
        "daily_volume": daily_volume(rows),
        "quality": quality_summary(rows),
    }
