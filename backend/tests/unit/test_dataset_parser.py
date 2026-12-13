import json
from pathlib import Path

import pytest

from app.importers.parser import (
    MAX_REPORTED_ERRORS,
    DatasetFileError,
    ImportFormat,
    detect_format,
    parse_dataset,
    summarise,
)

SAMPLE_DIR = Path(__file__).resolve().parents[3] / "sample_data"


def record(**overrides) -> dict:
    base = {
        "task_id": "t1",
        "prompt": "What is 2 + 2?",
        "response_a": "4",
        "response_b": "5",
        "category": "Math",
        "language": "en",
    }
    base.update(overrides)
    return base


def jsonl(*records) -> bytes:
    return "\n".join(json.dumps(r, ensure_ascii=False) for r in records).encode()


def test_parses_jsonl_and_normalises_fields():
    result = parse_dataset(jsonl(record(), record(task_id="t2", category="Python Coding")), "jsonl")
    assert result.ok
    assert [r.task_id for r in result.records] == ["t1", "t2"]
    assert result.records[0].category == "math"
    assert result.records[1].category == "python_coding"
    assert result.records[0].model_a == "unspecified"


def test_blank_lines_are_ignored_and_bom_is_tolerated():
    raw = "\ufeff".encode() + jsonl(record()) + b"\n\n" + jsonl(record(task_id="t2")) + b"\n"
    assert len(parse_dataset(raw, ImportFormat.JSONL).records) == 2


@pytest.mark.parametrize("wrap", [lambda rs: rs, lambda rs: {"tasks": rs}])
def test_parses_json_array_or_tasks_object(wrap):
    raw = json.dumps(wrap([record(), record(task_id="t2")])).encode()
    assert len(parse_dataset(raw, ImportFormat.JSON).records) == 2


def test_errors_report_line_numbers_and_keep_going():
    raw = b"\n".join(
        [
            jsonl(record()),
            b"{not json",
            jsonl(record(task_id="t3", language="english!")),
            jsonl(record(task_id="t4", surprise=1)),
            jsonl(record()),  # duplicate of line 1
            b"[1, 2]",
        ]
    )
    result = parse_dataset(raw, ImportFormat.JSONL)
    assert not result.ok
    locations = {e.location: e.message for e in result.errors}
    assert set(locations) == {"line 2", "line 3", "line 4", "line 5", "line 6"}
    assert locations["line 2"].startswith("invalid JSON")
    assert locations["line 3"].startswith("language:")
    assert "surprise" in locations["line 4"]
    assert "duplicate task_id 't1'" in locations["line 5"]
    assert "JSON object" in locations["line 6"]


def test_missing_required_fields_are_named():
    bad = record()
    del bad["response_b"]
    result = parse_dataset(jsonl(bad), ImportFormat.JSONL)
    assert "response_b: Field required" in result.errors[0].message


def test_error_list_is_capped():
    raw = b"\n".join(b"{bad" for _ in range(MAX_REPORTED_ERRORS + 5))
    result = parse_dataset(raw, ImportFormat.JSONL)
    assert len(result.errors) == MAX_REPORTED_ERRORS and result.errors_truncated


@pytest.mark.parametrize(
    ("raw", "fmt", "message"),
    [
        (b"", ImportFormat.JSONL, "no tasks"),
        (b"[]", ImportFormat.JSON, "no tasks"),
        (b'{"a": 1}', ImportFormat.JSON, "array of tasks"),
        (b"{oops", ImportFormat.JSON, "Invalid JSON"),
        (b"\xff\xfe\x00", ImportFormat.JSONL, "not valid UTF-8"),
    ],
)
def test_unusable_files_raise(raw, fmt, message):
    with pytest.raises(DatasetFileError, match=message):
        parse_dataset(raw, fmt)


@pytest.mark.parametrize(
    ("name", "expected"),
    [("a.jsonl", "jsonl"), ("A.NDJSON", "jsonl"), ("data.json", "json")],
)
def test_detect_format(name, expected):
    assert detect_format(name) == expected


@pytest.mark.parametrize("name", ["data.csv", "data.json.exe", None])
def test_detect_format_rejects_other_files(name):
    with pytest.raises(DatasetFileError):
        detect_format(name)


# ------------------------------------------------------------- sample datasets


def load_samples():
    records = []
    for path in sorted(SAMPLE_DIR.glob("*.jsonl")):
        result = parse_dataset(path.read_bytes(), ImportFormat.JSONL)
        assert result.ok, (path.name, result.errors)
        records += result.records
    return records


def test_sample_datasets_meet_the_spec():
    records = load_samples()
    summary = summarise(records)
    assert summary["record_count"] >= 50
    assert summary["categories"] == {
        "coding": 15,
        "factuality": 10,
        "instruction_following": 10,
        "multilingual": 10,
        "math": 5,
    }
    assert set(summary["languages"]) == {"en", "ar", "fr"}
    assert len({r.task_id for r in records}) == len(records)


def test_samples_are_labelled_synthetic_with_documented_flaws():
    records = load_samples()
    assert all(r.metadata["synthetic"] is True for r in records)
    assert all(r.model_a.startswith("synthetic-model-") for r in records)
    flawed = [
        r
        for r in records
        if r.metadata["documented_flaws"]["response_a"]
        or r.metadata["documented_flaws"]["response_b"]
    ]
    assert len(flawed) >= 40
    intended = {r.metadata["intended_preference"] for r in records}
    assert intended == {"a_better", "b_better", "both_good", "both_poor"}
    # Factuality tasks come with a reference answer to check against.
    assert all(r.reference_answer for r in records if r.category == "factuality")
