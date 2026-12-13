from datetime import datetime

from pydantic import BaseModel


class Overview(BaseModel):
    evaluations: int
    tasks: int
    evaluators: int
    median_duration_seconds: float | None
    mean_confidence: float | None
    mean_overall_score: float | None


class PreferenceCount(BaseModel):
    preference: str
    count: int
    share: float | None


class ConfidenceCount(BaseModel):
    confidence: int
    count: int


class HistogramBin(BaseModel):
    start: int
    end: int
    count: int


class ModelStats(BaseModel):
    model: str
    comparisons: int
    wins: int
    losses: int
    both_good: int
    both_poor: int
    cannot_determine: int
    win_rate: float | None
    win_rate_ci95: tuple[float, float] | None
    mean_overall_score: float | None


class ModelCriterionMean(BaseModel):
    model: str
    mean: float | None
    rated: int


class CriterionStats(BaseModel):
    key: str
    name: str
    position: int
    mean: float | None
    rated: int
    not_applicable: int
    by_model: list[ModelCriterionMean]


class ModelSegmentScore(BaseModel):
    model: str
    mean_overall_score: float | None
    responses: int


class SegmentStats(BaseModel):
    segment: str
    evaluations: int
    tasks: int
    mean_overall_score: float | None
    mean_confidence: float | None
    cannot_determine_share: float
    by_model: list[ModelSegmentScore]


class EvaluatorStats(BaseModel):
    evaluator_id: str
    name: str
    evaluations: int
    median_duration_seconds: float | None
    mean_confidence: float | None
    preferences: dict[str, int]


class DailyCount(BaseModel):
    date: str
    evaluations: int


class RuleCount(BaseModel):
    rule: str
    count: int


class QualitySummary(BaseModel):
    flagged: int
    awaiting_review: int
    reviewed: int
    flagged_share: float | None
    by_rule: list[RuleCount]


class AvailableFilters(BaseModel):
    categories: list[str]
    languages: list[str]


class AnalyticsReport(BaseModel):
    overview: Overview
    preferences: list[PreferenceCount]
    confidence: list[ConfidenceCount]
    score_histogram: list[HistogramBin]
    models: list[ModelStats]
    criteria: list[CriterionStats]
    by_category: list[SegmentStats]
    by_language: list[SegmentStats]
    evaluators: list[EvaluatorStats]
    daily_volume: list[DailyCount]
    quality: QualitySummary
    available: AvailableFilters
    generated_at: datetime
