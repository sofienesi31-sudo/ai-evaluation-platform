"""Inter-annotator agreement over overall preferences (and criterion scores).

Labels are the canonical preferences (a_better, b_better, both_good, both_poor,
cannot_determine), treated as five nominal categories. Known limitations, also shown in the
UI: kappa depends on label prevalence (the "kappa paradox": high raw agreement can give a
low kappa when one label dominates), it is unstable on small samples, and "cannot
determine" is treated as an ordinary category.
"""

from collections import Counter, defaultdict
from dataclasses import dataclass
from itertools import combinations

from app.models.enums import Preference

CATEGORIES = [p.value for p in Preference]
MIN_SHARED_TASKS = 5


@dataclass(frozen=True)
class Rating:
    task_id: str
    evaluator_id: str
    evaluator_name: str
    preference: str


@dataclass(frozen=True)
class CriterionRating:
    task_id: str
    evaluator_id: str
    criterion_key: str
    criterion_name: str
    position: int
    slot: str  # canonical response, A or B
    score: int | None


def interpret_kappa(kappa: float | None) -> str | None:
    """Landis & Koch (1977) bands: a convention for reading kappa, not a quality threshold."""
    if kappa is None:
        return None
    if kappa < 0:
        return "poor"
    for upper, label in ((0.2, "slight"), (0.4, "fair"), (0.6, "moderate"), (0.8, "substantial")):
        if kappa <= upper:
            return label
    return "almost perfect"


def cohen_kappa(labels_1: list[str], labels_2: list[str]) -> float | None:
    """Cohen's kappa for two raters over the same items. None when chance agreement is 1."""
    if len(labels_1) != len(labels_2):
        raise ValueError("both raters must label the same items")
    n = len(labels_1)
    if n == 0:
        return None
    observed = sum(a == b for a, b in zip(labels_1, labels_2, strict=True)) / n
    c1, c2 = Counter(labels_1), Counter(labels_2)
    expected = sum(c1[k] * c2[k] for k in set(c1) | set(c2)) / (n * n)
    if expected == 1:
        return None  # both raters used one identical label throughout: kappa is undefined
    return (observed - expected) / (1 - expected)


def fleiss_kappa(counts: list[list[int]]) -> float | None:
    """Fleiss' kappa from an items × categories matrix of rating counts.

    Every row must sum to the same number of raters n ≥ 2.
    """
    if not counts:
        return None
    n = sum(counts[0])
    if n < 2 or any(sum(row) != n for row in counts):
        raise ValueError("every item needs the same number (≥ 2) of ratings")
    items = len(counts)
    p_items = [(sum(c * c for c in row) - n) / (n * (n - 1)) for row in counts]
    p_bar = sum(p_items) / items
    totals = [sum(row[j] for row in counts) for j in range(len(counts[0]))]
    p_e = sum((t / (items * n)) ** 2 for t in totals)
    if p_e == 1:
        return None
    return (p_bar - p_e) / (1 - p_e)


def _round(value: float | None, digits: int = 4) -> float | None:
    return None if value is None else round(value, digits)


def _by_task(ratings: list[Rating]) -> dict[str, list[Rating]]:
    tasks: dict[str, list[Rating]] = defaultdict(list)
    for r in ratings:
        tasks[r.task_id].append(r)
    return tasks


def raw_agreement(ratings: list[Rating]) -> dict:
    """Mean over tasks of the share of rater pairs that chose the same preference."""
    per_task = []
    for items in _by_task(ratings).values():
        if len(items) < 2:
            continue
        pairs = list(combinations(items, 2))
        per_task.append(sum(a.preference == b.preference for a, b in pairs) / len(pairs))
    return {
        "value": _round(sum(per_task) / len(per_task)) if per_task else None,
        "tasks": len(per_task),
    }


def fleiss(ratings: list[Rating]) -> dict:
    """Fleiss' kappa over the tasks that have the most common rater count (n ≥ 2)."""
    tasks = [items for items in _by_task(ratings).values() if len(items) >= 2]
    if not tasks:
        return {
            "value": None,
            "interpretation": None,
            "raters_per_task": None,
            "tasks_included": 0,
            "tasks_excluded": 0,
        }
    sizes = Counter(len(items) for items in tasks)
    # Most common size; ties go to the larger rater count.
    n = max(sizes, key=lambda size: (sizes[size], size))
    included = [items for items in tasks if len(items) == n]
    matrix = [[sum(r.preference == c for r in items) for c in CATEGORIES] for items in included]
    value = fleiss_kappa(matrix)
    return {
        "value": _round(value),
        "interpretation": interpret_kappa(value),
        "raters_per_task": n,
        "tasks_included": len(included),
        "tasks_excluded": len(tasks) - len(included),
    }


def pairwise_cohen(ratings: list[Rating], min_shared: int = MIN_SHARED_TASKS) -> list[dict]:
    names: dict[str, str] = {}
    labels: dict[str, dict[str, str]] = defaultdict(dict)
    for r in ratings:
        names[r.evaluator_id] = r.evaluator_name
        labels[r.evaluator_id][r.task_id] = r.preference

    result = []
    for a, b in combinations(sorted(labels, key=lambda e: (names[e], e)), 2):
        shared = sorted(set(labels[a]) & set(labels[b]))
        if not shared:
            continue
        la = [labels[a][t] for t in shared]
        lb = [labels[b][t] for t in shared]
        enough = len(shared) >= min_shared
        kappa = cohen_kappa(la, lb) if enough else None
        if not enough:
            status = "insufficient_data"
        elif kappa is None:
            status = "undefined"  # both evaluators used one identical label throughout
        else:
            status = "ok"
        result.append(
            {
                "evaluator_a": {"id": a, "name": names[a]},
                "evaluator_b": {"id": b, "name": names[b]},
                "shared_tasks": len(shared),
                "raw_agreement": _round(
                    sum(x == y for x, y in zip(la, lb, strict=True)) / len(shared)
                ),
                "kappa": _round(kappa),
                "interpretation": interpret_kappa(kappa),
                "status": status,
            }
        )
    return result


def criterion_agreement(scores: list[CriterionRating]) -> list[dict]:
    """Per criterion: mean absolute difference between raters' scores of the same response,
    and the share of rater pairs within one point. N/A ratings are left out of the pairs."""
    groups: dict[tuple[str, str, str], list[CriterionRating]] = defaultdict(list)
    meta: dict[str, tuple[str, int]] = {}
    for s in scores:
        meta[s.criterion_key] = (s.criterion_name, s.position)
        if s.score is not None:
            groups[(s.criterion_key, s.task_id, s.slot)].append(s)

    diffs: dict[str, list[int]] = defaultdict(list)
    for (key, _, _), items in groups.items():
        for x, y in combinations(items, 2):
            diffs[key].append(abs(x.score - y.score))  # type: ignore[operator]

    result = []
    for key, (name, position) in meta.items():
        d = diffs.get(key, [])
        result.append(
            {
                "key": key,
                "name": name,
                "position": position,
                "pairs": len(d),
                "mean_abs_difference": _round(sum(d) / len(d), 2) if d else None,
                "within_one_point": _round(sum(v <= 1 for v in d) / len(d)) if d else None,
            }
        )
    return sorted(result, key=lambda c: (c["position"], c["key"]))


def adjudication_agreement(ratings: list[Rating], final: dict[str, str]) -> list[dict]:
    """How often each evaluator's preference matched the adjudicated decision."""
    stats: dict[str, dict] = {}
    for r in ratings:
        if r.task_id not in final:
            continue
        s = stats.setdefault(
            r.evaluator_id,
            {"evaluator_id": r.evaluator_id, "name": r.evaluator_name, "tasks": 0, "matches": 0},
        )
        s["tasks"] += 1
        s["matches"] += r.preference == final[r.task_id]
    for s in stats.values():
        s["match_rate"] = _round(s["matches"] / s["tasks"])
    return sorted(stats.values(), key=lambda s: (-s["tasks"], s["name"]))


def agreement_report(
    ratings: list[Rating], scores: list[CriterionRating], final: dict[str, str]
) -> dict:
    multi = {t for t, items in _by_task(ratings).items() if len(items) >= 2}
    return {
        "tasks_with_multiple_ratings": len(multi),
        "raw_agreement": raw_agreement(ratings),
        "fleiss": fleiss(ratings),
        "pairs": pairwise_cohen(ratings),
        "criteria": criterion_agreement([s for s in scores if s.task_id in multi]),
        "adjudication": adjudication_agreement(ratings, final),
        "min_shared_tasks": MIN_SHARED_TASKS,
    }
