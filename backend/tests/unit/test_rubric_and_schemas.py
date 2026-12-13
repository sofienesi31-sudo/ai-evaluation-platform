import pytest
from pydantic import ValidationError

from app.evaluation.rubric import DEFAULT_CRITERIA
from app.schemas.project import CriteriaReplace
from app.schemas.task import TaskCreate

PROJECT_ID = "00000000-0000-0000-0000-000000000001"
RESPONSES = [
    {"slot": "A", "model_name": "m1", "content": "x"},
    {"slot": "B", "model_name": "m2", "content": "y"},
]


def test_default_rubric_has_the_seven_required_criteria():
    assert [c.key for c in DEFAULT_CRITERIA] == [
        "factual_accuracy",
        "instruction_following",
        "relevance",
        "completeness",
        "logical_consistency",
        "clarity",
        "safety",
    ]
    assert sum(c.weight for c in DEFAULT_CRITERIA) == pytest.approx(1.0)
    assert all(c.guidelines and c.score_anchors for c in DEFAULT_CRITERIA)
    assert len({c.weight for c in DEFAULT_CRITERIA}) > 1  # not equal importance


def _task(**overrides):
    data = {
        "project_id": PROJECT_ID,
        "prompt": "p",
        "category": "general_knowledge",
        "language": "en",
        "responses": RESPONSES,
    }
    data.update(overrides)
    return TaskCreate(**data)


def test_category_is_normalised():
    assert _task(category="  Python Coding ").category == "python_coding"


@pytest.mark.parametrize("language", ["en", "ar", "fr", "fr-CA", "zh-Hant", "es-419"])
def test_valid_language_tags(language):
    assert _task(language=language).language == language


@pytest.mark.parametrize("language", ["", "english", "EN", "e", "en_US", "en-"])
def test_invalid_language_tags(language):
    with pytest.raises(ValidationError):
        _task(language=language)


@pytest.mark.parametrize(
    "responses",
    [
        RESPONSES[:1],
        [RESPONSES[0], RESPONSES[0]],
        [*RESPONSES, {"slot": "A", "model_name": "m3", "content": "z"}],
        [RESPONSES[0], {"slot": "C", "model_name": "m2", "content": "y"}],
        [RESPONSES[0], {"slot": "B", "model_name": "m2", "content": ""}],
    ],
)
def test_task_requires_exactly_one_a_and_one_b(responses):
    with pytest.raises(ValidationError):
        _task(responses=responses)


def _criterion(key="clarity", weight=1.0, **extra):
    return {"key": key, "name": key.title(), "weight": weight, **extra}


def test_criteria_reject_duplicate_keys():
    with pytest.raises(ValidationError, match="duplicate"):
        CriteriaReplace(criteria=[_criterion(), _criterion()])


@pytest.mark.parametrize("weight", [0, -1, 101])
def test_criteria_reject_bad_weights(weight):
    with pytest.raises(ValidationError):
        CriteriaReplace(criteria=[_criterion(weight=weight)])


@pytest.mark.parametrize("key", ["Clarity", "1abc", "a", "has space", "x" * 65])
def test_criteria_reject_bad_keys(key):
    with pytest.raises(ValidationError):
        CriteriaReplace(criteria=[_criterion(key=key)])


def test_criteria_reject_anchor_outside_scale():
    with pytest.raises(ValidationError):
        CriteriaReplace(criteria=[_criterion(score_anchors={"6": "too high"})])


def test_criteria_reject_empty_rubric():
    with pytest.raises(ValidationError):
        CriteriaReplace(criteria=[])
