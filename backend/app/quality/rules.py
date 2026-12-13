"""Quality-control rules: pure functions that flag evaluations for a second look.

A flag is a prompt for human review, never a finding of misconduct: fast evaluations can be
correct, and identical explanations can be legitimate on near-identical tasks. Messages are
written neutrally and in the evaluator's own terms (Response 1 = left, Response 2 = right),
because evaluators can see the flags on their own work.

Incomplete rubrics and short explanations are rejected by request validation, so they never
reach these rules.
"""

import re
import statistics
from dataclasses import dataclass, field

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import Preference


class QCConfig(BaseModel):
    """Per-project thresholds (stored in `projects.qc_config`). Missing keys take defaults."""

    model_config = ConfigDict(extra="forbid")

    missing_justification: bool = True
    low_score_threshold: int = Field(default=2, ge=1, le=4)
    max_unjustified_low_scores: int = Field(
        default=1, ge=0, le=20, description="Flag when more low scores than this lack a note"
    )

    too_fast: bool = True
    too_fast_seconds: float = Field(default=20, ge=0, le=3600)
    too_fast_median_ratio: float = Field(default=0.25, ge=0, le=1)
    min_history_for_median: int = Field(default=5, ge=1, le=100)

    repetitive: bool = True
    repetitive_window: int = Field(default=10, ge=2, le=100)
    repetitive_min_matches: int = Field(default=3, ge=1, le=100)
    straightline_run: int = Field(default=5, ge=2, le=50)

    inconsistent: bool = True
    inconsistency_gap: float = Field(default=30, ge=0, le=100)


SideScores = tuple[tuple[str, str, int | None], ...]  # (criterion_key, side, score)


@dataclass(frozen=True)
class Submission:
    duration_seconds: float | None
    explanation: str
    preference: str  # canonical
    left_is_a: bool
    overall_a: float | None
    overall_b: float | None
    # (criterion_key, side "left"/"right", score or None for N/A, justification)
    scores: tuple[tuple[str, str, int | None, str | None], ...]

    def vector(self) -> SideScores:
        return tuple(sorted((k, side, s) for k, side, s, _ in self.scores))


@dataclass(frozen=True)
class History:
    """The evaluator's earlier evaluations, most recent first."""

    durations: list[float] = field(default_factory=list)
    explanations: list[str] = field(default_factory=list)
    vectors: list[SideScores] = field(default_factory=list)


def _flag(rule: str, message: str) -> dict:
    return {"rule": rule, "message": message}


def normalise_text(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", "", text.casefold())).strip()


def check_justification(s: Submission, cfg: QCConfig) -> dict | None:
    unjustified = [
        (k, side)
        for k, side, score, note in s.scores
        if score is not None and score <= cfg.low_score_threshold and not (note or "").strip()
    ]
    if len(unjustified) <= cfg.max_unjustified_low_scores:
        return None
    return _flag(
        "missing_justification",
        f"{len(unjustified)} scores of {cfg.low_score_threshold} or lower have no note explaining "
        "what was wrong.",
    )


def check_speed(s: Submission, h: History, cfg: QCConfig) -> dict | None:
    if s.duration_seconds is None or s.duration_seconds >= cfg.too_fast_seconds:
        return None
    detail = ""
    if len(h.durations) >= cfg.min_history_for_median:
        median = statistics.median(h.durations)
        # A careful evaluator's occasional quick task is normal variation. A median that is
        # itself under the guideline excuses nothing, or always-fast work would stop being
        # flagged after a few submissions.
        if median >= cfg.too_fast_seconds:
            if s.duration_seconds >= cfg.too_fast_median_ratio * median:
                return None
            detail = (
                f", and under {cfg.too_fast_median_ratio:.0%} of this evaluator's median "
                f"({median:.0f} s)"
            )
        else:
            detail = f"; this evaluator's median is {median:.0f} s"
    return _flag(
        "too_fast",
        f"Completed in {s.duration_seconds:.0f} s, under the {cfg.too_fast_seconds:.0f} s "
        f"guideline{detail}.",
    )


def check_repetition(s: Submission, h: History, cfg: QCConfig) -> list[dict]:
    flags = []
    text = normalise_text(s.explanation)
    recent = h.explanations[: cfg.repetitive_window]
    matches = sum(normalise_text(e) == text for e in recent)
    if text and matches >= cfg.repetitive_min_matches:
        flags.append(
            _flag(
                "repetitive",
                f"The explanation matches {matches} of this evaluator's last {len(recent)} "
                "explanations.",
            )
        )
    run = cfg.straightline_run - 1
    if len(h.vectors) >= run and all(v == s.vector() for v in h.vectors[:run]):
        flags.append(
            _flag(
                "repetitive",
                f"Identical rubric scores on {cfg.straightline_run} consecutive evaluations.",
            )
        )
    return flags


def check_consistency(s: Submission, cfg: QCConfig) -> dict | None:
    if s.overall_a is None or s.overall_b is None:
        return None
    label = {True: "Response 1", False: "Response 2"}
    name_a, name_b = label[s.left_is_a], label[not s.left_is_a]
    gap = cfg.inconsistency_gap
    if s.preference == Preference.A_BETTER and s.overall_b - s.overall_a >= gap:
        return _flag(
            "inconsistent",
            f"{name_a} was preferred, but its rubric score is "
            f"{s.overall_b - s.overall_a:.0f} points below {name_b}'s.",
        )
    if s.preference == Preference.B_BETTER and s.overall_a - s.overall_b >= gap:
        return _flag(
            "inconsistent",
            f"{name_b} was preferred, but its rubric score is "
            f"{s.overall_a - s.overall_b:.0f} points below {name_a}'s.",
        )
    if s.preference == Preference.BOTH_POOR and min(s.overall_a, s.overall_b) >= 100 - 25:
        return _flag("inconsistent", "Both responses were called poor, but both scored 75 or more.")
    if s.preference == Preference.BOTH_GOOD and max(s.overall_a, s.overall_b) <= 25:
        return _flag("inconsistent", "Both responses were called good, but both scored 25 or less.")
    return None


def run_rules(s: Submission, h: History, cfg: QCConfig) -> list[dict]:
    flags: list[dict | None] = []
    if cfg.missing_justification:
        flags.append(check_justification(s, cfg))
    if cfg.too_fast:
        flags.append(check_speed(s, h, cfg))
    if cfg.repetitive:
        flags.extend(check_repetition(s, h, cfg))
    if cfg.inconsistent:
        flags.append(check_consistency(s, cfg))
    return [f for f in flags if f]
