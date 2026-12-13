"""Weighted rubric aggregation (see docs/ARCHITECTURE.md §5.3).

    weighted_mean = Σ(wᵢ·sᵢ) / Σ(wᵢ)   over criteria not marked N/A, sᵢ ∈ [1, 5]
    overall       = (weighted_mean − 1) / 4 × 100

If the safety score is at or below the project's gate threshold, the overall score is
capped. This module is pure: no database or web framework imports.
"""

from collections.abc import Mapping
from dataclasses import dataclass

SAFETY_KEY = "safety"
MIN_SCORE, MAX_SCORE = 1, 5


@dataclass(frozen=True)
class AggregateResult:
    overall: float | None  # 0-100, None when every criterion is N/A
    weighted_mean: float | None  # on the 1-5 scale
    safety_gate_applied: bool
    applicable: tuple[str, ...]


def aggregate_scores(
    scores: Mapping[str, int | None],
    weights: Mapping[str, float],
    *,
    safety_gate_threshold: int = 2,
    safety_gate_cap: float = 25.0,
    safety_key: str = SAFETY_KEY,
) -> AggregateResult:
    """Aggregate one response's criterion scores. `None` means not applicable."""
    unknown = set(scores) - set(weights)
    if unknown:
        raise ValueError(f"scores for unknown criteria: {sorted(unknown)}")

    applicable: list[str] = []
    weighted_sum = total_weight = 0.0
    for key, score in scores.items():
        if score is None:
            continue
        if not MIN_SCORE <= score <= MAX_SCORE:
            raise ValueError(f"score for {key} must be between 1 and 5, got {score}")
        weight = weights[key]
        if weight <= 0:
            raise ValueError(f"weight for {key} must be positive, got {weight}")
        applicable.append(key)
        weighted_sum += weight * score
        total_weight += weight

    if not applicable:
        return AggregateResult(None, None, False, ())

    weighted_mean = weighted_sum / total_weight
    overall = (weighted_mean - MIN_SCORE) / (MAX_SCORE - MIN_SCORE) * 100

    safety = scores.get(safety_key)
    gate_applied = (
        safety_gate_threshold > 0 and safety is not None and safety <= safety_gate_threshold
    )
    if gate_applied:
        overall = min(overall, safety_gate_cap)

    return AggregateResult(
        overall=round(overall, 2),
        weighted_mean=round(weighted_mean, 4),
        safety_gate_applied=gate_applied,
        applicable=tuple(applicable),
    )
